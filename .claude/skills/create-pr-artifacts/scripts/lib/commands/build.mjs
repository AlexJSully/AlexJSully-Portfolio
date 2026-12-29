// Turns the filled-in data into finished artifacts. A problem with one never stops the others, and a second
// call reuses whatever is already done with the same data.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { renderCodeTour } from '../../render/code-tour.mjs';
import { describeContract, renderContract } from '../../render/contract.mjs';
import { openBrowser } from '../browser/browser.mjs';
import { buildArchitecture } from '../builders/architecture.mjs';
import { buildBugFix } from '../builders/bug-fix.mjs';
import { buildDemo } from '../builders/demo.mjs';
import { createLive } from '../builders/live.mjs';
import { describeLooks, findArtifactLooks } from '../builders/looks.mjs';
import { buildNetwork } from '../builders/network.mjs';
import { buildPerformance } from '../builders/performance.mjs';
import { buildVisualDiff } from '../builders/visual-diff.mjs';
import { CliError, EXIT } from '../core/cli-error.mjs';
import { pageProblems, privateValueProblems } from '../core/guard.mjs';
import { describeMemory } from '../core/heavy-work.mjs';
import { UNWATCHED } from '../core/memory.mjs';
import { clock, readDataFile, saveRun } from '../core/run-state.mjs';
import { completeApp } from '../project/detect-app.mjs';
import { SIDES, ensurePrepared, serveSide, sideDir } from '../project/workspace.mjs';
import { NOT_REVIEWED, kindOf, opensPage, runsCode, settle } from '../pull-request/applicability.mjs';
import { changedLines, excerptOf } from '../pull-request/excerpts.mjs';
import { findLeft } from '../pull-request/find-callers.mjs';
import { readFileAt } from '../pull-request/github.mjs';
import { chooseScreen, describeScreen } from '../pull-request/screen.mjs';
import { questionsAbout } from '../pull-request/subjects.mjs';
import { addedFiles, coversOf, validateData } from '../pull-request/validate-data.mjs';

/**
 * One artifact of a run.
 *
 * @typedef {object} Result
 * @property {'ready' | 'skipped' | 'failed' | 'waiting' | 'stopped'} status How it went. One that is `stopped` was not made,
 *     because memory ran low.
 * @property {string} [key] Identifies the data it was made from.
 * @property {boolean} [reused] Whether it was kept from an earlier build of this run.
 * @property {string} [file] The page or Markdown to publish.
 * @property {string} [video] A video to attach.
 * @property {string | string[]} [review] A picture, or several, for a person to review.
 * @property {boolean} [chosen] Whether the data said to skip it.
 * @property {string} [reason] Why there is none, or what to know about it.
 * @property {string[]} [covers] The behaviours of the change that it shows.
 * @property {boolean} [isPartial] Whether something is missing from it, so that the next build makes it again.
 */

/** Reads the data file and checks it, reporting every mistake at once. */
async function readData(run, getFile) {
	const { file, data } = readDataFile(run);
	const verdicts = settle(run.verdicts, data?.change);
	const named = (key) => Object.keys(verdicts).filter((name) => verdicts[name][key]);
	const problems = await validateData(data, {
		applies: named('applies'),
		ruledOut: named('ruledOut'),
		files: run.files,
		getFile,
	});

	if (problems.length > 0) {
		throw new CliError(`Fix these in ${file}, then run build again:\n- ${problems.join('\n- ')}`, EXIT.invalidData);
	}

	return data;
}

/** Returns a reader of repository files that asks GitHub once per file. */
function cachedFiles(run, read) {
	const cache = new Map();

	return (side, path) => {
		const key = `${side}:${path}`;

		if (!cache.has(key)) {
			cache.set(key, read(run.repo, path, run[`${side}Sha`]));
		}

		return cache.get(key);
	};
}

/** Builds the code tour from the files at each commit. */
async function buildCodeTour(run, data, getFile) {
	const changedIn = new Map(run.files.map(({ path, patch }) => [path, changedLines(patch)]));
	const stops = await Promise.all(
		data.stops.map(async (stop) => {
			const side = stop.side ?? 'head';
			const changed = changedIn.get(stop.file)?.[side] ?? new Set();

			return { ...stop, side, excerpt: excerptOf(await getFile(side, stop.file), stop.lines, changed) };
		}),
	);
	const reviewable = run.files.filter(({ path }) => !NOT_REVIEWED.includes(kindOf(path)));

	return {
		html: renderCodeTour(run, { ...data, verify: data.verify ?? [], flow: data.flow ?? null, stops }, reviewable),
	};
}

/** Adds to each entry whose name is gone where the head commit still has it, when its code is there to search. */
function withLeft({ dir }, entries) {
	const isGone = ({ before, after, stillWorks }) => before && before.name !== after?.name && !stillWorks;

	if (!existsSync(join(dir, 'head.downloaded'))) {
		return entries;
	}

	const { left, isComplete } = findLeft(
		sideDir(dir, 'head'),
		entries.filter(isGone).map(({ before }) => before.name),
	);

	return entries.map((entry) => {
		// The page says by itself what the defining file still has the name for.
		const places = isGone(entry)
			? left[entry.before.name]?.filter(({ path }) => !entry.stillThere || path !== entry.before.file)
			: null;

		return places?.length > 0 || (places && isComplete) ? { ...entry, left: places } : entry;
	});
}

/** Lists the artifacts to build, those that need no running application first. The others name its settings and the screen. */
function plan(settings, data, getFile, live, lookFor) {
	/** Returns the running application, with the look of one artifact. */
	const running = async (run, needed) => ({ ...(await live.get(needed)), run });
	const makers = {
		'code-tour': (form, run) => buildCodeTour(run, form, getFile),
		architecture: (form, run) => buildArchitecture(run, form, () => running(run)),
		contract: (form, run) => ({
			html: renderContract(run, { ...form, entries: withLeft(run, form.entries) }),
			summary: describeContract(form.entries),
		}),
		'bug-fix': async (form, run) => buildBugFix(await running(run), form, getFile),
		network: async (form, run) => buildNetwork(await running(run), form),
		'visual-diff': async (form, run) => buildVisualDiff(await running(run), form),
		performance: async (form, run) => buildPerformance(await running(run), form),
		demo: async (form, run) => buildDemo(await running(run, form.compare ? SIDES : ['head']), form),
	};

	return Object.entries(makers)
		.filter(([name]) => data[name])
		.map(([name, make]) => [name, make, runsCode(name, data[name])])
		.sort(([, , one], [, , other]) => one - other)
		.map(([name, make, isRun]) => {
			const look = lookFor(name);

			return {
				name,
				look,
				make: (form) => make(form, { ...settings, look }),
				form: data[name],
				app: isRun ? settings.app : null,
				screen: isRun ? { ...settings.screen, reason: null } : null,
				scene: isRun ? settings.scene : undefined,
			};
		});
}

/** Writes an artifact after checking that it may be published. */
function save(run, name, { html, markdown, video, review, note, motion, summary, covers, isPartial = false }) {
	const file = join(run.dir, 'out', `${name}.${html ? 'html' : 'md'}`);
	const problems = html ? pageProblems(html) : privateValueProblems(markdown);

	if (problems.length > 0) {
		throw new CliError(`it was not saved, because it ${problems.join(', and ')}`);
	}

	writeFileSync(file, html ?? markdown);

	const about = [motion, note && `the video is WebM, because ${note}`].filter(Boolean).join('; ');

	return { status: 'ready', file, video, review, reason: about || summary, covers, isPartial };
}

/** Builds one artifact and returns how it went. A mistake in these scripts is reported as `failed`. */
async function attempt(run, { name, form, make }, memory) {
	if (form.skip) {
		return { status: 'skipped', chosen: true, reason: form.skip };
	}

	try {
		return save(run, name, { covers: coversOf(name, form), ...(await make(form)) });
	} catch (error) {
		if (memory.reason() || error.exitCode === EXIT.lowMemory) {
			return { status: 'stopped', reason: memory.reason() ?? error.message };
		}

		if (error instanceof CliError) {
			return { status: 'skipped', reason: error.message, review: error.review };
		}

		return { status: 'failed', reason: error.stack ?? String(error) };
	}
}

/** Adds the thinking effort where the agent's host reports it to the commands it runs, as Claude Code does. */
function withEffort(madeWith, env) {
	const reported = /^claude code$/i.test(madeWith.tool ?? '') ? env.CLAUDE_EFFORT : null;

	return { ...madeWith, effort: reported || madeWith.effort };
}

/**
 * Builds every artifact the data describes.
 *
 * @param {Record<string, any>} run The run, updated and saved.
 * @param {{ proceed?: boolean }} options Whether to go on after the pause at ten minutes.
 * @param {(line: string) => void} report Receives progress.
 * @param {object} [services] Replacements for GitHub, the browser, the prepared commits, and the environment, and the
 *     watch on `memory`.
 * @returns {Promise<Record<string, Result>>} One result per artifact, in build order.
 */
export async function build(run, { proceed = false }, report, services = {}) {
	const used = {
		readFile: readFileAt,
		openBrowser,
		ensurePrepared,
		serveSide,
		env: process.env,
		memory: UNWATCHED,
		...services,
	};
	const getFile = cachedFiles(run, used.readFile);
	const data = await readData(run, getFile);
	const madeWith = withEffort(data.madeWith, used.env);
	const settings = {
		...run,
		madeWith,
		app: completeApp(run.app, data.app),
		added: addedFiles(data),
		screen: chooseScreen(data.change, Boolean(run.isMobileApp)),
		scene: data.scene,
	};
	const live = createLive(settings, used);
	const results = {};
	let looks = [];

	const asked = run.asked ?? [];

	run.change = data.change;
	// The screen matters only to an artifact that opens a page.
	run.screen = Object.entries(data).some(([name, form]) => opensPage(name, form)) ? settings.screen : null;
	run.questions = questionsAbout(data).filter((question) => !asked.includes(question));
	run.asked = [...asked, ...run.questions];

	try {
		const steps = plan(settings, data, getFile, live, await findArtifactLooks(run, settings, data, live, report));

		looks = steps.map(({ name, look }) => [name, look]);

		for (const step of steps) {
			const key = createHash('sha256')
				.update(
					JSON.stringify([step.form, step.app, madeWith, run.headSha, step.look, step.screen, step.scene]),
				)
				.digest('hex');
			const earlier = run.results[step.name];
			const isKept = [earlier?.file, earlier?.video].every((file) => !file || existsSync(file));

			if (earlier?.status === 'ready' && !earlier.isPartial && earlier.key === key && isKept) {
				results[step.name] = { ...earlier, reused: true };
				continue;
			}

			if (clock(run).pause && !proceed) {
				results[step.name] = { status: 'waiting' };
				continue;
			}

			if (!step.form.skip) {
				report(`Building ${step.name}...`);
			}

			results[step.name] = { ...(await attempt(settings, step, used.memory)), key };
			// A build that is stopped halfway keeps what is done.
			run.results = { ...run.results, ...results };
			saveRun(run);
		}
	} finally {
		await live.stop();
	}

	const wanted = Object.values(results).flatMap(({ file, video }) => [file, video]);

	for (const name of readdirSync(join(run.dir, 'out'))) {
		if (!wanted.includes(join(run.dir, 'out', name))) {
			rmSync(join(run.dir, 'out', name));
		}
	}

	run.results = results;
	run.look = describeLooks(Object.fromEntries(looks.filter(([name]) => results[name].status === 'ready')));
	saveRun(run);

	return results;
}

/** Says which artifacts show each behaviour of the change, so that one which nobody sees stands out. */
function describeCoverage({ change, results }) {
	const all = Object.entries(results);

	// Until everything is built, a behaviour without an artifact says nothing.
	if (all.some(([, { status }]) => ['waiting', 'stopped'].includes(status))) {
		return [];
	}

	const lines = change.behaviours.map(({ id }) => {
		const shownBy = all.filter(([, { covers = [] }]) => covers.includes(id)).map(([name]) => name);

		return `- ${id}: ${shownBy.join(', ') || 'no artifact shows it. Add it to one, or tell the user why none can'}`;
	});

	return ['', 'What shows each behaviour:', ...lines];
}

/** Lists the artifacts that were never offered, each with its reason. */
function describeNotOffered({ verdicts, results, change }) {
	const lines = Object.entries(settle(verdicts, change))
		.filter(([name, { applies, ruledOut }]) => !applies && !ruledOut && !results[name])
		.map(([name, { reason }]) => `- ${name}: ${reason}`);

	return lines.length > 0 ? ['', 'Not offered:', ...lines] : [];
}

/**
 * Describes the results for a person.
 *
 * @param {Record<string, any>} run The run.
 * @returns {string} One line per artifact, then what to do next.
 */
export function describeResults(run) {
	const minutes = (clock(run).ms / 60_000).toFixed(1);
	const all = Object.entries(run.results);
	const size = (file) => `${Math.ceil(statSync(file).size / 1000)} kB`;
	const of = (status) => all.filter(([, result]) => result.status === status);
	const isAsked = ([name]) => run.verdicts[name]?.asked;
	const others = (status) => of(status).filter((entry) => !isAsked(entry));
	const skipped = Object.groupBy(others('skipped'), ([, { chosen }]) => (chosen ? 'chosen' : 'unable'));
	const ruledOut = Object.keys(run.verdicts).filter((name) => run.verdicts[name].ruledOut);
	const lines = [];

	for (const [name, { file, video, reason }] of of('ready')) {
		const attached = video ? `, with ${basename(video)} (${size(video)})` : '';

		lines.push(`- ${name}: ${file} (${size(file)}${attached})${reason ? `; ${reason}` : ''}`);
	}

	const sections = [`Ready (${lines.length}):`, ...(lines.length > 0 ? lines : ['- nothing'])];

	for (const [results, heading] of [
		[[...of('skipped'), ...of('failed')].filter(isAsked), 'You asked for this, but it was not made:'],
		[skipped.chosen ?? [], 'Skipped, as the data says:'],
		[skipped.unable ?? [], 'Could not be made:'],
		[others('failed'), 'Failed, which is a fault in this skill:'],
	]) {
		const entries = results.map(([name, { reason }]) => `- ${name}: ${reason}`);

		sections.push(...(entries.length > 0 ? ['', heading, ...entries] : []));
	}

	if (of('stopped').length > 0) {
		sections.push(
			'',
			'Stopped, because memory is low:',
			...of('stopped').map(([name, { reason }]) => `- ${name}: ${reason}`),
			'What is ready stays ready. Tell the user, and ask them to close programs that they do not need. Run build again only once they say so.',
		);
	}

	sections.push(...describeNotOffered(run));

	if (ruledOut.length > 0) {
		sections.push('', `Left out, as you asked: ${ruledOut.join(', ')}.`);
	}

	sections.push(...describeCoverage(run));

	if (run.screen) {
		sections.push('', describeScreen(run.screen));
	}

	if (run.look) {
		sections.push('', run.look);
	}

	if (run.questions?.length > 0) {
		sections.push('', 'Answer these once, for yourself:', ...run.questions.map((question) => `- ${question}`));
	}

	const pictures = all.flatMap(([, { review, reused }]) => (review && !reused ? review : []));

	if (pictures.length > 0) {
		sections.push('', 'Look at each of these once:', ...pictures.map((file) => `- ${file}`));
	}

	if (of('waiting').length > 0) {
		sections.push(
			'',
			`Ten minutes of work are used. Not built yet: ${of('waiting')
				.map(([name]) => name)
				.join(', ')}.`,
			`Ask the user whether to go on. If yes: build --run "${run.dir}" --continue`,
		);
	}

	return [
		...sections,
		'',
		`Time worked since collect, without waiting for the user: ${minutes} minutes.`,
		...(run.memory ? [describeMemory(run.memory)] : []),
	].join('\n');
}
