// Builds the performance comparison from what the change affects: commands, requests, a page, and built files.
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { isClear } from '../../render/performance/figures.mjs';
import {
	describeMeasurement,
	hasDifference,
	renderPerformance,
	sizesDiffer,
} from '../../render/performance/performance.mjs';
import { VIEWPORTS, nameSize } from '../browser/capture.mjs';
import { sayStep } from '../browser/say-step.mjs';
import { describeSetup, nameThings, setupsOf } from '../browser/scene-setup.mjs';
import { CliError } from '../core/cli-error.mjs';
import { cleanOutput } from '../core/guard.mjs';
import { measurePage } from '../measure/measure-page.mjs';
import { REQUESTS_PER_RUN, measureCommand, measureRequest } from '../measure/measure-runs.mjs';
import {
	describeMachine,
	describeTools,
	findOutput,
	measureFolder,
	measurePageLoad,
} from '../measure/measure-sizes.mjs';
import { onCommit } from '../measure/series.mjs';
import { SIDES, appDir, isolatedEnv, requireLocal, servedFolder, sideDir } from '../project/workspace.mjs';
import { sizeOf } from '../pull-request/screen.mjs';
import { inScene, pagesOf } from './live.mjs';

/** The most lines and characters of a command's output on a page. */
const MAX_OUTPUT_LINES = 12;
const MAX_OUTPUT_CHARS = 1200;

/** Runs `measure` for base and head one after the other, so that they do not slow each other. */
async function onBothSides(measure) {
	return { base: await measure('base'), head: await measure('head') };
}

/** Returns the value of `measure`, or `null` after noting why there is none. */
async function measureOrNote(notes, missing, measure) {
	try {
		return await measure();
	} catch (error) {
		if (!(error instanceof CliError) || error.isUnfair) {
			throw error;
		}

		// The rest is the project's own output, which stays out of a page to publish.
		notes.push(`${missing}: ${error.message.split('\n')[0].replace(/:$/, '')}.`);

		return null;
	}
}

/** Serves both commits, or returns `null` after noting why that failed. */
function serveBoth({ urlOf }, notes) {
	return measureOrNote(notes, 'No page was measured', async () => {
		const [base, head] = await Promise.all(SIDES.map(urlOf));

		return { base, head };
	});
}

/** Measures what a page downloads, then what it costs in the browser, in the scene where there is one. */
async function measureWebsite(live, origins, { path, steps = [], figures, size }, notes) {
	const { browser, run } = live;
	const { scene } = run;
	const load = await measureOrNote(notes, 'No page was measured', () =>
		onBothSides((side) => onCommit(side, () => measurePageLoad(browser, origins[side], path, size))),
	);
	const pageRuns = load
		? await measureOrNote(notes, 'What the page costs in the browser was not measured', async () => {
				const { urlOf } = inScene(live);

				return measurePage(
					browser,
					{ base: await urlOf('base'), head: await urlOf('head') },
					{
						path,
						steps: nameThings(steps, scene?.things),
						figures,
						size,
						setups: setupsOf(scene),
					},
				);
			})
		: [];

	return { pageLoad: load && { path, at: nameSize(VIEWPORTS[size]), ...load }, pageRuns: pageRuns ?? [] };
}

/** Shortens what a command printed and removes private values and this computer's folders. */
function outputFor(text, { cwd, env }, runDir) {
	const lines = cleanOutput(text, { [cwd]: '.', [runDir]: '~' }, env)
		.text.trim()
		.split('\n');
	const shown = lines.slice(0, MAX_OUTPUT_LINES).join('\n').slice(0, MAX_OUTPUT_CHARS);

	return lines.length > MAX_OUTPUT_LINES ? `${shown}\n… ${lines.length - MAX_OUTPUT_LINES} more lines` : shown;
}

/** Measures the files of the repository that a measurement reads, on both commits. */
function inputFilesOf({ dir }, paths = []) {
	const sizeOn = (side, path) => statSync(join(sideDir(dir, side), path), { throwIfNoEntry: false })?.size ?? null;

	return paths.map((path) => ({ path, base: sizeOn('base', path), head: sizeOn('head', path) }));
}

/** Describes how one page, command or request was measured. */
function methodOf(run, { name, calls, input, perRun, leavesOut, control, inputFiles }, series, rest) {
	return {
		name,
		calls,
		input,
		perRun,
		leavesOut,
		control,
		inputFiles: inputFilesOf(run, inputFiles),
		output: null,
		runs: { base: series[0].base.length, head: series[0].head.length },
		...rest,
	};
}

/** Describes how the page was measured. */
function pageMethodOf(run, { path, steps = [], size, ...page }, series) {
	const { scene } = run;
	const after = nameThings(steps, scene?.things)
		.map((step) => ` ${sayStep(step, size === 'mobile')}.`)
		.join('');

	return methodOf(
		run,
		{
			...page,
			name: `The page \`${path}\``,
			calls: `Everything that loading \`${path}\`${steps.length > 0 ? ' and the steps below run' : ' runs'} in the browser.`,
			perRun: `Open \`${path}\` with an empty cache in a headless browser at ${nameSize(VIEWPORTS[size])}.${scene ? ` ${describeSetup(scene)}` : ''}${after}`,
		},
		series,
		{ kind: 'page', target: path },
	);
}

/** Measures a request, and describes how. */
async function timeRequest(run, item, origins, mayContinue) {
	const series = await measureRequest(item, origins, mayContinue);
	const rest = { kind: 'request', target: item.request };

	return { series, method: methodOf(run, { ...item, perRun: requestRun(item.request) }, series, rest) };
}

/** Measures a command, and describes how. */
async function timeCommand(run, item, mayContinue) {
	const { app, dir } = run;
	const env = isolatedEnv(dir, app.env);
	const sides = Object.fromEntries(SIDES.map((side) => [side, { cwd: appDir(run, side), env }]));

	SIDES.forEach((side) => requireLocal(item.command, dir, side, app.dir));

	const { series, output } = await measureCommand(item, sides, mayContinue);
	const shown = Object.fromEntries(SIDES.map((side) => [side, outputFor(output[side], sides[side], dir)]));

	return { series, method: methodOf(run, item, series, { kind: 'command', target: item.command, output: shown }) };
}

/**
 * Returns what to check about a measurement that covers a behaviour and in which nothing clearly differed: its input can
 * be one that the change leaves alone.
 *
 * @param {{ name: string, covers?: string[] }} item What was measured, and the behaviours it covers.
 * @param {import('../measure/series.mjs').Series[]} series Its figures.
 * @returns {string[]} One text, or none.
 */
export function describeDoubt({ name, covers }, series) {
	return covers && !series.some(isClear)
		? [
				`"${name}" shows no clear difference for ${covers.join(', ')}: check that its input is in that situation, and mark it as \`control\` when it is not`,
			]
		: [];
}

/** Measures each command and request, noting any that could not be measured. */
async function measureTimings({ run, mayContinue }, timing, origins, notes) {
	const timings = [];
	const methods = [];
	const measured = [];

	for (const item of timing) {
		const missing = `"${item.name}" was not measured`;

		if (item.request && !origins) {
			notes.push(`${missing}, because the project started no server.`);
			continue;
		}

		const result = await measureOrNote(notes, missing, () =>
			item.request ? timeRequest(run, item, origins, mayContinue) : timeCommand(run, item, mayContinue),
		);

		if (!result) {
			continue;
		}

		timings.push(...result.series);
		methods.push(result.method);
		measured.push({ item, series: result.series });

		if (item.command && !result.series.some(({ name, around }) => name === 'Peak memory' && around !== undefined)) {
			notes.push(`The peak memory of "${item.name}" was not measured, because this computer does not report it.`);
		}
	}

	return { timings, methods, measured };
}

/** Says what one run of a request does. */
function requestRun(request) {
	return `Up to ${REQUESTS_PER_RUN} \`GET ${request}\` requests, one after another. The middle time of them counts.`;
}

/** What is said about the first page when the data file picks no page. */
const FIRST_PAGE = {
	input: 'What the page shows on a first visit.',
	leavesOut: 'Anything that happens once the page has loaded.',
};

/**
 * Builds the performance comparison from the commands and requests it is given, the size of built files, and a page.
 * A page is measured only when it is given, or when nothing else is asked for.
 *
 * @param {import('./live.mjs').Live} live The running application.
 * @param {{ note: string, files?: { path: string, text: string }[], page?: { covers?: string[], path: string, input: string, leavesOut: string, inputFiles?: string[], steps?: import('../browser/capture.mjs').Step[], figures?: string[] }, timing?: { covers?: string[], name: string, command?: string, request?: string, calls: string, input: string, perRun?: string, leavesOut: string, inputFiles?: string[], outputFiles?: string[] }[] }} data
 *     What to say, files added to both commits, the page to measure, and what to time.
 * @returns {Promise<{ html: string, summary: string, covers: string[] }>} The page, its main figures in words with what to
 *     check about them, and the behaviours that it measures.
 */
export async function buildPerformance(live, { note, files = [], page, timing = [] }) {
	const { run } = live;
	const { app } = run;
	const target = { ...(page ?? { path: app.path, ...FIRST_PAGE }), size: sizeOf(run.screen) };
	const outputs = SIDES.map((side) => findOutput(appDir(run, side), app));
	const notes = [];
	let built = null;

	if (outputs.every((folder) => folder !== null)) {
		built = {
			folder: outputs[1],
			...(await onBothSides((side) => measureFolder(join(appDir(run, side), outputs[SIDES.indexOf(side)])))),
		};
	} else if (app.kind !== 'none' && (app.build || timing.length === 0)) {
		notes.push('No folder of built files was found, so the size of the whole build is not here.');
	}

	const pages = pagesOf(live);
	const wantsPage = Boolean(pages) && (page !== undefined || timing.length === 0);
	const wantsServer = wantsPage || (pages && timing.some(({ request }) => request));
	const origins = wantsServer ? await serveBoth(pages, notes) : null;

	if (page && !pages) {
		notes.push(`The page \`${page.path}\` was not measured, because the project starts no server.`);
	}

	const website =
		wantsPage && origins ? await measureWebsite(live, origins, target, notes) : { pageLoad: null, pageRuns: [] };
	const { timings, methods, measured } = await measureTimings(live, timing, origins, notes);
	const tools = await describeTools([app.build, app.start, ...timing.map(({ command }) => command)], {
		cwd: appDir(run, 'head'),
		env: isolatedEnv(run.dir, app.env),
	});
	const browser = website.pageLoad ? [`headless Chromium ${live.browser.version()}`] : [];
	// Sizes that stay the same say nothing beside any other figure.
	const orNothing = (pair) => (timings.length + website.pageRuns.length === 0 || sizesDiffer(pair) ? pair : null);
	const measurement = {
		built: orNothing(built),
		pageLoad: orNothing(website.pageLoad),
		pageRuns: website.pageRuns,
		isAsked: Boolean(page?.figures) && website.pageRuns.length > 0,
		timings,
		methods: [...methods, ...(website.pageRuns.length > 0 ? [pageMethodOf(run, target, website.pageRuns)] : [])],
		added: files,
		app,
		served: servedFolder(run, 'head'),
		machine: [describeMachine(app.kind === 'node'), ...tools, ...browser].join(', '),
		notes,
	};

	if (page && website.pageRuns.length > 0) {
		measured.push({ item: { ...page, name: `The page \`${page.path}\`` }, series: website.pageRuns });
	}

	if (!hasDifference(measurement)) {
		throw new CliError(['base and head measure the same, and nothing was timed', ...notes].join('. '));
	}

	return {
		html: renderPerformance(run, note, measurement),
		summary: [
			describeMeasurement(measurement),
			...notes,
			...measured.flatMap(({ item, series }) => describeDoubt(item, series)),
		].join('; '),
		covers: [...new Set(measured.flatMap(({ item }) => item.covers ?? []))],
	};
}
