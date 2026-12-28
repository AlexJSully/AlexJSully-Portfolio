// Turns the filled-in data into finished artifacts. A problem with one never stops the others, and a second
// call reuses whatever is already done with the same data.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { renderArchitecture } from '../../render/architecture.mjs';
import { renderCodeTour } from '../../render/code-tour.mjs';
import { openBrowser } from '../browser/browser.mjs';
import { buildDemo } from '../builders/demo.mjs';
import { createLive } from '../builders/live.mjs';
import { buildPerformance } from '../builders/performance.mjs';
import { buildVisualDiff } from '../builders/visual-diff.mjs';
import { CliError, EXIT } from '../core/cli-error.mjs';
import { pageProblems, privateValueProblems } from '../core/guard.mjs';
import { clock, readDataFile, saveRun } from '../core/run-state.mjs';
import { completeApp } from '../project/detect-app.mjs';
import { SIDES, ensurePrepared, serveSide } from '../project/workspace.mjs';
import { NEEDS_CODE, NOT_REVIEWED, kindOf } from '../pull-request/applicability.mjs';
import { changedLines, excerptOf } from '../pull-request/excerpts.mjs';
import { readFileAt } from '../pull-request/github.mjs';
import { coversOf, validateData } from '../pull-request/validate-data.mjs';

/**
 * One artifact of a run.
 *
 * @typedef {object} Result
 * @property {'ready' | 'skipped' | 'failed' | 'waiting'} status How it went.
 * @property {string} [key] Identifies the data it was made from.
 * @property {boolean} [reused] Whether it was kept from an earlier build of this run.
 * @property {string} [file] The page or Markdown to publish.
 * @property {string} [video] A video to attach.
 * @property {string | string[]} [review] A picture, or several, for a person to review.
 * @property {boolean} [chosen] Whether the data said to skip it.
 * @property {string} [reason] Why there is none, or what to know about it.
 * @property {string[]} [covers] The behaviours of the change that it shows.
 */

/** Reads the data file and checks it, reporting every mistake at once. */
async function readData(run, getFile) {
	const { file, data } = readDataFile(run);
	const named = (key) => Object.keys(run.verdicts).filter((name) => run.verdicts[name][key]);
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

/** Lists the artifacts to build, those that need no running application first. The others name its settings. */
function plan(run, data, getFile, live) {
	const makers = {
		'code-tour': (form) => buildCodeTour(run, form, getFile),
		architecture: (form) => ({
			html: renderArchitecture(run, form),
			summary: form.data.skip && `without a data diagram: ${form.data.skip}`,
		}),
		'visual-diff': async (form) => buildVisualDiff(await live.get(), form),
		performance: async (form) => buildPerformance(await live.get(), form),
		demo: async (form) => buildDemo(await live.get(form.compare ? SIDES : ['head']), form),
	};

	return Object.entries(makers)
		.filter(([name]) => data[name])
		.map(([name, make]) => ({ name, make, form: data[name], app: NEEDS_CODE.includes(name) ? run.app : null }));
}

/** Writes an artifact after checking that it may be published. */
function save(run, name, { html, markdown, video, review, note, motion, summary, covers }) {
	const file = join(run.dir, 'out', `${name}.${html ? 'html' : 'md'}`);
	const problems = html ? pageProblems(html) : privateValueProblems(markdown);

	if (problems.length > 0) {
		throw new CliError(`it was not saved, because it ${problems.join(', and ')}`);
	}

	writeFileSync(file, html ?? markdown);

	const about = [motion, note && `the video is WebM, because ${note}`].filter(Boolean).join('; ');

	return { status: 'ready', file, video, review, reason: about || summary, covers };
}

/** Builds one artifact and returns how it went. A mistake in these scripts is reported as `failed`. */
async function attempt(run, { name, form, make }) {
	if (form.skip) {
		return { status: 'skipped', chosen: true, reason: form.skip };
	}

	try {
		return save(run, name, { covers: coversOf(name, form), ...(await make(form)) });
	} catch (error) {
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
 * @param {object} [services] Replacements for GitHub, the browser, the prepared commits, and the environment.
 * @returns {Promise<Record<string, Result>>} One result per artifact, in build order.
 */
export async function build(run, { proceed = false }, report, services = {}) {
	const used = { readFile: readFileAt, openBrowser, ensurePrepared, serveSide, env: process.env, ...services };
	const getFile = cachedFiles(run, used.readFile);
	const data = await readData(run, getFile);
	const madeWith = withEffort(data.madeWith, used.env);
	const settings = { ...run, madeWith, app: completeApp(run.app, data.app), added: data.performance?.files ?? [] };
	const live = createLive(settings, used);
	const results = {};

	run.change = data.change;

	try {
		for (const step of plan(settings, data, getFile, live)) {
			const key = createHash('sha256')
				.update(JSON.stringify([step.form, step.app, madeWith, run.headSha]))
				.digest('hex');
			const earlier = run.results[step.name];
			const isKept = [earlier?.file, earlier?.video].every((file) => !file || existsSync(file));

			if (earlier?.status === 'ready' && earlier.key === key && isKept) {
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

			results[step.name] = { ...(await attempt(settings, step)), key };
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
	saveRun(run);

	return results;
}

/** Says which artifacts show each behaviour of the change, so that one which nobody sees stands out. */
function describeCoverage({ change, results }) {
	const all = Object.entries(results);

	// Until everything is built, a behaviour without an artifact says nothing.
	if (all.some(([, { status }]) => status === 'waiting')) {
		return [];
	}

	const lines = change.behaviours.map(({ id }) => {
		const shownBy = all.filter(([, { covers = [] }]) => covers.includes(id)).map(([name]) => name);

		return `- ${id}: ${shownBy.join(', ') || 'no artifact shows it. Add it to one, or tell the user why none can'}`;
	});

	return ['', 'What shows each behaviour:', ...lines];
}

/** Lists the artifacts that were never offered, each with its reason. */
function describeNotOffered({ verdicts, results }) {
	const lines = Object.entries(verdicts)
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

	sections.push(...describeNotOffered(run));

	if (ruledOut.length > 0) {
		sections.push('', `Left out, as you asked: ${ruledOut.join(', ')}.`);
	}

	sections.push(...describeCoverage(run));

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

	return [...sections, '', `Time worked since collect, without waiting for the user: ${minutes} minutes.`].join('\n');
}
