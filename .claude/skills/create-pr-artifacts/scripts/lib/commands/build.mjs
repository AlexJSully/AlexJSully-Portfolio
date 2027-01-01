// Turns the filled-in data into drafts, whose statements an audit then checks. A problem with one never stops the others,
// and a second call reuses whatever is already done with the same data.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { openAudit, problemsOf } from '../audit/audit.mjs';
import { openBrowser } from '../browser/browser.mjs';
import { createLive } from '../builders/live.mjs';
import { describeLooks, findArtifactLooks } from '../builders/looks.mjs';
import { describeOtherCalls } from '../builders/performance.mjs';
import { planArtifacts } from '../builders/plan.mjs';
import { CliError, EXIT } from '../core/cli-error.mjs';
import { canColour, findSyntax } from '../core/colour/colour-code.mjs';
import { readDataFile } from '../core/data-file.mjs';
import { UNWATCHED } from '../core/processes/memory.mjs';
import { saveRun } from '../core/run-state.mjs';
import { withoutMarkers } from '../core/text/markers.mjs';
import { hidePersonal } from '../core/text/private-data.mjs';
import { openCommits } from '../project/commits.mjs';
import { completeApp } from '../project/detect-app.mjs';
import { openDocs } from '../project/docs.mjs';
import { ensurePrepared, serveSide } from '../project/workspace.mjs';
import { describeRebuild, opensPage, settle } from '../pull-request/applicability.mjs';
import { listProblems } from '../pull-request/forms/list-problems.mjs';
import { chooseScreen } from '../pull-request/screen.mjs';
import { questionsAbout } from '../pull-request/subjects.mjs';
import { personalIn, requireSynthetic } from '../pull-request/synthetic-data.mjs';
import { addedFiles, checkData, coversOf } from '../pull-request/validate-data.mjs';
import { drawRecord, fileNameOf } from '../records/draw.mjs';
import { keysOf } from '../records/keys.mjs';
import { isKept, keep, readKept, recordOf, sumOf } from '../records/record.mjs';

/**
 * One artifact of a run.
 *
 * @typedef {object} Result
 * @property {'draft' | 'ready' | 'skipped' | 'failed' | 'stopped'} status How it went. A `draft` waits for its
 *     audit. One that is `stopped` was not made, because memory ran low.
 * @property {string} [key] Identifies the data it was made from.
 * @property {string} [measureKey] Identifies the part of that data on which its measurements rest.
 * @property {string} [record] The sum of the record that its page is drawn from.
 * @property {boolean} [reused] Whether it was kept from an earlier build of this run.
 * @property {boolean} [isRedrawn] Whether only its words changed, so that nothing was measured again.
 * @property {string} [file] The draft, or the page or Markdown to publish.
 * @property {string} [drawn] The sum of its draft, as the scripts drew it.
 * @property {string} [video] A video to attach.
 * @property {{ file?: string, video?: string }} [sums] The sums of the finished file and of the video.
 * @property {string | string[]} [review] A picture, or several, for a person to review.
 * @property {boolean} [chosen] Whether the data said to skip it.
 * @property {string} [reason] Why there is none, or what to know about it.
 * @property {string[]} [failures] What the project printed when something could not be measured.
 * @property {string[]} [covers] The behaviours of the change that it shows.
 * @property {boolean} [isPlain] Whether its code has no colours, because the highlighter is not installed.
 * @property {boolean} [isPartial] Whether something is missing from it, so that the next build makes it again.
 */

/** Why a reason to leave out the network calls needs a source. */
const MEASURED = 'the measurement of the page found other requests after the change';

/** The statuses of a page that is there. */
const MADE = ['draft', 'ready'];

/** Says of each artifact that no bare reason may leave out why it takes a source to do so. */
function reasonsNeeded({ files, results, measuredCalls = [] }) {
	const rebuilt = describeRebuild(files);
	const built = Object.keys(results).filter((name) => MADE.includes(results[name].status));

	return {
		...(rebuilt && { architecture: rebuilt }),
		...Object.fromEntries(
			built.map((name) => [
				name,
				'it was built, and one wrong sentence is no reason to drop it (when the user wants to leave it out, name the others with `publish --only`)',
			]),
		),
		...(measuredCalls.length > 0 && { network: MEASURED }),
	};
}

/** Reads the data file and checks it, reporting every mistake at once. */
async function readData(run, commits, services) {
	const { place, text, data } = readDataFile(run);
	const verdicts = settle(run.verdicts, data?.change, run.measuredCalls);
	const named = (key) => Object.keys(verdicts).filter((name) => verdicts[name][key]);
	const { problems, proofs } = await checkData(data, {
		applies: named('applies'),
		ruledOut: named('ruledOut'),
		needed: reasonsNeeded(run),
		pull: run,
		commits,
		docs: openDocs(run, services),
	});

	if (problems.length > 0) {
		throw new CliError(`Fix these in ${place}, then run build again:\n${listProblems(problems)}`, EXIT.invalidData);
	}

	return { ...proofs, sum: sumOf(text) };
}

/** Returns whether the files of a result are still what these scripts wrote. */
const isUntouched = ({ status, file, drawn, video, sums = {} }) =>
	[
		[file, status === 'ready' ? sums.file : drawn],
		[video, sums.video],
	].every(([path, sum]) => !path || (existsSync(path) && sumOf(readFileSync(path)) === sum));

/** Returns what an earlier build of this run measured for an artifact, when only the words around it are different now. */
function measuredBefore({ dir }, name, earlier, measureKey) {
	const { status, record, video, sums, failures, isPartial } = earlier ?? {};
	const isSame = MADE.includes(status) && !isPartial && earlier.measureKey === measureKey;

	if (!isSame || !isKept(dir, name, record) || !isUntouched({ video, sums })) {
		return null;
	}

	const { measured, pr } = readKept(dir, name, record);
	const { reason: summary, review, covers } = earlier;

	return { measured, versions: pr.versions, served: pr.served, summary, review, covers, video, failures };
}

/** Says what to know about an artifact, in one line. */
const describe = ({ summary, note }) =>
	hidePersonal([summary, note && `the video is WebM, because ${note}`].filter(Boolean).join('; ')) || undefined;

/** Finds the coloured words of the code on a page, and says what stays plain. */
async function findColours(record, { dir }, { getFile, canColour: isInstalled, report }) {
	const wanted = [];

	drawRecord(record, undefined, wanted);

	if (wanted.length === 0 || !isInstalled()) {
		return { isPlain: wanted.length > 0 };
	}

	const { syntax, problems } = await findSyntax(wanted, { getFile, dir });

	problems.forEach((problem) => report(`Some code of ${record.name} has no colours: ${problem}`));

	return { syntax, isPlain: false };
}

/** Keeps the record of an artifact, and draws its draft from that, after checking that it may be published. */
async function draft(run, { name, form }, { measured, versions, served, video, review, covers, ...made }, services) {
	const { dir } = run;

	await requireSynthetic(services.commits, personalIn([form, measured, made.failures]), 'what the scripts recorded');

	const plain = recordOf(name, { ...run, versions, served }, { form, measured });
	const { syntax, isPlain } = await findColours(plain, run, services);
	const record = keep(dir, name, { ...plain, pr: { ...plain.pr, syntax } });
	const file = join(dir, 'draft', fileNameOf(name));
	const text = drawRecord(readKept(dir, name, record));
	const problems = problemsOf(file, text);

	if (problems.length > 0) {
		throw new CliError(`it was not saved, because it ${problems.join(', and ')}`);
	}

	writeFileSync(file, text);

	const beside = video && join(dir, 'draft', basename(video));

	if (video && video !== beside) {
		copyFileSync(video, beside);
	}

	return {
		status: 'draft',
		record,
		file,
		drawn: sumOf(text),
		...(video && { video: beside, sums: { video: sumOf(readFileSync(beside)) } }),
		review,
		reason: describe(made),
		covers: covers ?? coversOf(name, form),
		isPlain,
		isPartial: made.isPartial ?? false,
		failures: made.failures ?? [],
	};
}

/**
 * Makes the draft of one artifact and returns how it went. A mistake in these scripts is reported as `failed`. A reason can
 * repeat what the project printed.
 */
async function attempt(step, earlier, services) {
	const { memory } = services;

	if (step.form.skip) {
		return { status: 'skipped', chosen: true, reason: withoutMarkers(step.form.skip) };
	}

	try {
		const made = earlier ?? (await step.measure());

		// A step that goes on after its programs were stopped leaves things out.
		if (!earlier && memory.reason()) {
			return { status: 'stopped', reason: memory.reason() };
		}

		return await draft(step.run, step, made, services);
	} catch (error) {
		if (memory.reason() || error.exitCode === EXIT.lowMemory) {
			return { status: 'stopped', reason: memory.reason() ?? error.message };
		}

		if (error instanceof CliError) {
			return { status: 'skipped', reason: hidePersonal(error.message), review: error.review };
		}

		return { status: 'failed', reason: hidePersonal(error.stack ?? String(error)) };
	}
}

/** Adds the thinking effort where the agent's host reports it to the commands it runs, as Claude Code does. */
function withEffort(madeWith, env) {
	const reported = /^claude code$/i.test(madeWith.tool ?? '') ? env.CLAUDE_EFFORT : null;

	return { ...madeWith, effort: reported || madeWith.effort };
}

/** Returns whether an earlier result of the same data can stay as it is, which includes that it would be drawn the same now. */
function canStay({ dir }, name, earlier, key, isInstalled) {
	return (
		MADE.includes(earlier?.status) &&
		!earlier.isPartial &&
		!(earlier.isPlain && isInstalled()) &&
		earlier.key === key &&
		isKept(dir, name, earlier.record) &&
		isUntouched(earlier) &&
		sumOf(drawRecord(readKept(dir, name, earlier.record))) === earlier.drawn
	);
}

/**
 * Requires that something shows the requests which a measurement found to differ, or that a source says why nothing has to.
 * It keeps what is built, so the next build makes only what is missing.
 *
 * @throws {CliError} When the data says nothing of them.
 */
function requireShownCalls(run, data) {
	const { performance } = run.results;
	const isMeasured = MADE.includes(performance?.status);

	run.measuredCalls = isMeasured
		? describeOtherCalls(readKept(run.dir, 'performance', performance.record).measured)
		: [];

	const { skip } = data.network ?? {};
	const isSettled = run.verdicts.network?.ruledOut || (data.network && (!skip || withoutMarkers(skip) !== skip));

	if (run.measuredCalls.length === 0 || isSettled) {
		return;
	}

	saveRun(run);

	throw new CliError(
		`${MEASURED}, and nothing in the data is about them:\n- ${run.measuredCalls.join('\n- ')}\nPrint the form of \`network\`, fill it in, and run build again. Its cases can open the page with \`page\` and list files with \`loads\`. When a reader needs no picture of these requests, write {"skip": "the reason"} with the mark of the source that shows why. All that was built stays.`,
		EXIT.invalidData,
	);
}

/** Removes the files of a folder that no result names. */
function removeOthers(folder, results) {
	const wanted = Object.values(results).flatMap(({ file, video }) => [file, video]);

	for (const name of readdirSync(folder)) {
		if (!wanted.includes(join(folder, name))) {
			rmSync(join(folder, name));
		}
	}
}

/**
 * Makes a draft of every artifact that the data describes, and opens their audit.
 *
 * @param {Record<string, any>} run The run, updated and saved.
 * @param {(line: string) => void} report Receives progress.
 * @param {object} [services] Replacements for GitHub, sites with documentation, the browser, the prepared commits, and
 *     the environment, and the watch on `memory`.
 * @returns {Promise<Record<string, Result>>} One result per artifact, in build order.
 */
export async function build(run, report, services = {}) {
	const used = {
		openBrowser,
		ensurePrepared,
		serveSide,
		canColour,
		env: process.env,
		memory: UNWATCHED,
		...services,
	};
	const commits = openCommits(run, services);
	const { data, sources, entries, paths, sum } = await readData(run, commits, services);
	const settings = {
		...run,
		madeWith: withEffort(data.madeWith, used.env),
		app: completeApp(run.app, data.app),
		added: addedFiles(data),
		screen: chooseScreen(data.change, Boolean(run.isMobileApp)),
		scene: data.scene,
		terms: data.terms ?? [],
		sources,
	};
	const live = createLive(settings, { ...used, commits });
	const results = {};
	let looks = [];

	const asked = run.asked ?? [];

	run.change = data.change;
	// The statements of the last build are not those of the drafts to come, so no audit goes on until this build ends.
	run.stated = undefined;
	// The screen matters only to an artifact that opens a page.
	run.screen = Object.entries(data).some(([name, form]) => opensPage(name, form)) ? settings.screen : null;
	run.questions = questionsAbout(data).filter((question) => !asked.includes(question));
	run.asked = [...asked, ...run.questions];
	['draft', 'out'].forEach((folder) => mkdirSync(join(run.dir, folder), { recursive: true }));

	try {
		const lookFor = await findArtifactLooks(run, settings, data, live, report);
		const steps = planArtifacts(settings, data, { getFile: commits.getFile, live, lookFor });

		looks = steps.map(({ name, run: { look } }) => [name, look]);

		for (const step of steps) {
			const { name, form } = step;
			const keys = keysOf(name, step.run, form, paths);
			const earlier = run.results[name];

			if (canStay(run, name, earlier, keys.key, used.canColour)) {
				results[name] = { ...earlier, reused: true };
				continue;
			}

			const measured = form.skip ? null : measuredBefore(run, name, earlier, keys.measureKey);

			if (!form.skip) {
				report(`${measured ? 'Drawing' : 'Building'} ${name}...`);
			}

			results[name] = {
				...(await attempt(step, measured, { ...used, commits, getFile: commits.getFile, report })),
				...keys,
				isRedrawn: Boolean(measured),
			};
			// A build that is stopped halfway keeps what is done.
			run.results = { ...run.results, ...results };
			saveRun(run);
		}
	} finally {
		await live.stop();
	}

	run.results = results;
	requireShownCalls(run, data);

	if (Object.values(results).some(({ isPlain }) => isPlain)) {
		report(
			'Code has no colours, because highlight.js is not installed. Ask the user whether to download it; if yes, run setup --yes and build again.',
		);
	}

	run.look = describeLooks(Object.fromEntries(looks.filter(([name]) => MADE.includes(results[name].status))));
	await openAudit(run, entries, commits);
	['draft', 'out'].forEach((folder) => removeOthers(join(run.dir, folder), run.results));
	run.builtFrom = sum;
	saveRun(run);

	return run.results;
}
