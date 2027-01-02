// Measures what a change affects, such as commands, requests, a page and built files, and draws the comparison.
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { isClear } from '../../render/performance/figures.mjs';
import {
	describeMeasurement,
	hasDifference,
	renderPerformance,
	sizesDiffer,
} from '../../render/performance/performance.mjs';
import { describeRequests } from '../../render/performance/requests.mjs';
import { VIEWPORTS, describeStored, isStored, nameSize } from '../browser/capture.mjs';
import { sayStep } from '../browser/say-step.mjs';
import { describeSetup, nameThings, setupsOf } from '../browser/scene-setup.mjs';
import { CliError } from '../core/cli-error.mjs';
import { code } from '../core/text/code-span.mjs';
import { cleanOutput } from '../core/text/guard.mjs';
import { DATA_TYPES, measurePage } from '../measure/measure-page.mjs';
import { REQUESTS_PER_RUN, measureCommand, measureRequest } from '../measure/measure-runs.mjs';
import {
	describeSystem,
	describeTools,
	findOutput,
	measureFolder,
	measurePageLoad,
} from '../measure/measure-sizes.mjs';
import { onCommit } from '../measure/series.mjs';
import { limitsOf, requireNoLimit } from '../project/confine.mjs';
import { SIDES, appDir, isolatedEnv, requireLocal, sideDir } from '../project/workspace.mjs';
import { sizeOf } from '../pull-request/screen.mjs';
import { inScene, pagesOf } from './live.mjs';

/** The most lines and characters of a command's output on a page. */
const MAX_OUTPUT_LINES = 12;
const MAX_OUTPUT_CHARS = 1200;

/** Runs `measure` for base and head one after the other, so that they do not slow each other. */
async function onBothSides(measure) {
	return { base: await measure('base'), head: await measure('head') };
}

/**
 * Returns the value of `measure`, or `null` after noting why there is none: the reason for the page, and all of what the
 * project printed for whoever runs this. An error after everything was stopped says nothing about the project.
 */
async function measureOrNote({ notes, failures, isStopped }, missing, measure) {
	try {
		return await measure();
	} catch (error) {
		if (!(error instanceof CliError) || error.isUnfair || isStopped()) {
			throw error;
		}

		const [reason, ...output] = error.message.split('\n');

		// The output of the project stays out of a page to publish.
		notes.push(`${missing}: ${reason.replace(/:$/, '')}.`);

		if (output.length > 0) {
			failures.push(`${missing}: ${error.message}`);
		}

		return null;
	}
}

/** Serves both commits, or returns `null` after noting why that failed. */
function serveBoth({ urlOf }, missed) {
	return measureOrNote(missed, 'No page was measured', async () => {
		const [base, head] = await Promise.all(SIDES.map(urlOf));

		return { base, head };
	});
}

/** Says of figures from two development servers what they are not. */
const DEVELOPMENT_NOTE =
	'A development server served the page on both commits. It sends files that are not built, so these sizes and times are not those of a visitor.';

/**
 * Requires that both commits are served in the same way, because a development server sends many files that are not built.
 *
 * @throws {CliError} When only one of them is. Its `isUnfair` says that nothing may be compared.
 */
function requireSameServer({ base, head }, { notes }) {
	if (base.isDevelopment && head.isDevelopment) {
		notes.push(DEVELOPMENT_NOTE);
	} else if (base.isDevelopment || head.isDevelopment) {
		const [first, second] = base.isDevelopment ? SIDES : SIDES.toReversed();

		throw Object.assign(
			new CliError(
				`a development server serves the ${first} commit, and built files are served on the ${second} commit, so neither sizes nor times may be compared. Give "app" the \`build\` of the project and "serve":"<the folder of built files>", which serves them from the ${first} commit too`,
			),
			{ isUnfair: true },
		);
	}
}

/**
 * Returns the requests that call for an artifact of their own: the page asks for more or for less in all, or for other data.
 * A file that only got another name does not.
 *
 * @param {{ pageRequests?: import('../measure/measure-page.mjs').OtherRequest[] }} [measured] What a record keeps.
 * @returns {string[]} Each request in words, none when nothing has to show them.
 */
export function describeOtherCalls({ pageRequests = [] } = {}) {
	const change = (phase) =>
		pageRequests.filter((request) => request.phase === phase).reduce((sum, { base, head }) => sum + head - base, 0);
	const isTelling =
		['loading', 'using'].some((phase) => change(phase) !== 0) ||
		pageRequests.some(({ type }) => DATA_TYPES.includes(type));

	return isTelling ? describeRequests(pageRequests) : [];
}

/** Measures what a page downloads, then what it costs in the browser, in the scene where there is one. */
async function measureWebsite(live, origins, { path, steps = [], figures, size }, missed) {
	const { browser, run } = live;
	const { scene } = run;
	const load = await measureOrNote(missed, 'No page was measured', () =>
		onBothSides((side) => onCommit(side, () => measurePageLoad(browser, origins[side], path, size))),
	);

	if (load) {
		requireSameServer(load, missed);
	}

	const used = load
		? await measureOrNote(missed, 'What the page costs in the browser was not measured', async () => {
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
		: null;

	missed.notes.push(...(used?.notes ?? []));

	return {
		pageLoad: load && { path, at: nameSize(VIEWPORTS[size]), ...load },
		pageRuns: used?.series ?? [],
		pageRequests: used?.requests ?? [],
	};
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

/** Returns what is known about a measurement once it ran: its counted runs, and the sizes of the files it reads. */
const sampleOf = (run, { inputFiles }, series, output = null) => ({
	runs: { base: series[0].base.length, head: series[0].head.length },
	inputFiles: inputFilesOf(run, inputFiles),
	output,
});

/** Measures a request. */
async function timeRequest(run, item, origins, mayContinue) {
	const series = await measureRequest(item, origins, mayContinue);

	return { series, sample: sampleOf(run, item, series) };
}

/** Measures a command, and keeps what it printed. */
async function timeCommand(run, item, mayContinue) {
	const { app, dir } = run;
	const env = isolatedEnv(dir, app.env);
	const limits = limitsOf(run);
	const onFailure = (result) => requireNoLimit(code(item.command), result, run);
	const sides = Object.fromEntries(SIDES.map((side) => [side, { cwd: appDir(run, side), env, limits, onFailure }]));

	SIDES.forEach((side) => requireLocal(item.command, dir, side, app.dir));

	const { series, output } = await measureCommand(item, sides, mayContinue);
	const shown = Object.fromEntries(SIDES.map((side) => [side, outputFor(output[side], sides[side], dir)]));

	return { series, sample: sampleOf(run, item, series, shown) };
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
async function measureTimings({ run, mayContinue }, timing, origins, missed) {
	const timings = [];

	for (const [index, item] of timing.entries()) {
		const missing = `"${item.name}" was not measured`;

		if (item.request && !origins) {
			missed.notes.push(`${missing}, because the project started no server.`);
			continue;
		}

		const result = await measureOrNote(missed, missing, () =>
			item.request ? timeRequest(run, item, origins, mayContinue) : timeCommand(run, item, mayContinue),
		);

		if (!result) {
			continue;
		}

		timings.push({ index, ...result });

		if (item.command && !result.series.some(({ name, around }) => name === 'Peak memory' && around !== undefined)) {
			missed.notes.push(
				`The peak memory of "${item.name}" was not measured, because this computer does not report it.`,
			);
		}
	}

	return timings;
}

/** What is said about the first page when the data file picks no page. */
const FIRST_PAGE = {
	input: 'What the page shows on a first visit.',
	leavesOut: 'Anything that happens once the page has loaded.',
};

/** Returns the page to measure, which is the first one when the data picks none. */
const targetOf = ({ app, screen }, page) => ({
	...(page ?? { path: app.path, ...FIRST_PAGE }),
	size: sizeOf(screen),
});

/** Describes how the page was measured. */
function describePage({ scene }, { path, steps = [], size, ...page }) {
	const start = [scene && describeSetup(scene), describeStored(steps)]
		.filter(Boolean)
		.map((text) => ` ${text}`)
		.join('');
	const after = nameThings(
		steps.filter((step) => !isStored(step)),
		scene?.things,
	)
		.map((step) => ` ${sayStep(step, size === 'mobile')}.`)
		.join('');

	return {
		...page,
		kind: 'page',
		target: path,
		name: nameOfPage(path),
		calls: `Everything that loading \`${path}\`${steps.length > 0 ? ' and the steps below run' : ' runs'} in the browser.`,
		perRun: `Open \`${path}\` with an empty cache in a headless browser at ${nameSize(VIEWPORTS[size])}.${start}${after}`,
	};
}

/** Describes how a request or a command was measured. */
const describeTiming = ({ request, command, ...item }) =>
	request
		? {
				...item,
				kind: 'request',
				target: request,
				perRun: `Up to ${REQUESTS_PER_RUN} \`GET ${request}\` requests, one after another. The middle time of them counts.`,
			}
		: { ...item, kind: 'command', target: command };

/** Names the measurement of a page. */
const nameOfPage = (path) => `The page \`${path}\``;

/** Puts together what a page shows: the figures of the record, and what the form says about them. */
function readMeasurement({ app, served, ...pr }, { files = [], page, timing = [] }, measured) {
	const { built, pageLoad, pageRuns, pageRequests, pageSample, timings, machine, notes } = measured;

	return {
		built,
		pageLoad,
		pageRuns,
		pageRequests,
		isAsked: Boolean(page?.figures) && pageRuns.length > 0,
		timings: timings.flatMap(({ series }) => series),
		methods: [
			...timings.map(({ index, sample }) => ({ ...describeTiming(timing[index]), ...sample })),
			...(pageSample ? [{ ...describePage(pr, targetOf({ app, ...pr }, page)), ...pageSample }] : []),
		],
		added: files,
		app,
		served,
		machine,
		notes,
	};
}

/**
 * Measures the commands and requests of the form, the size of built files, and a page. A page is measured only when the form
 * has one, or when it asks for nothing else.
 *
 * @param {import('./live.mjs').Live} live The running application.
 * @param {{ note: string, files?: { path: string, text: string }[], page?: { covers?: string[], path: string, input: string, leavesOut: string, inputFiles?: string[], steps?: import('../browser/capture.mjs').Step[], figures?: string[] }, timing?: { covers?: string[], name: string, command?: string, request?: string, calls: string, input: string, perRun?: string, leavesOut: string, inputFiles?: string[], outputFiles?: string[] }[] }} form
 *     The filled-in form.
 * @returns {Promise<{ measured: Record<string, any>, summary: string, covers: string[], failures: string[] }>} What a record
 *     keeps, the main figures in words with what to check about them, the behaviours that it measures, and what the project
 *     printed when something could not be measured.
 * @throws {CliError} When both commits measure the same and nothing was timed.
 */
export async function measurePerformance(live, form) {
	const { run } = live;
	const { app } = run;
	const { page, timing = [] } = form;
	const target = targetOf(run, page);
	const outputs = SIDES.map((side) => findOutput(appDir(run, side), app));
	const missed = { notes: [], failures: [], isStopped: live.isStopped };
	const { notes, failures } = missed;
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
	const origins = wantsServer ? await serveBoth(pages, missed) : null;

	if (page && !pages) {
		notes.push(`The page \`${page.path}\` was not measured, because the project starts no server.`);
	}

	const website =
		wantsPage && origins
			? await measureWebsite(live, origins, target, missed)
			: { pageLoad: null, pageRuns: [], pageRequests: [] };
	const timings = await measureTimings(live, timing, origins, missed);
	const tools = await describeTools([app.build, app.start, ...timing.map(({ command }) => command)], {
		cwd: appDir(run, 'head'),
		env: isolatedEnv(run.dir, app.env),
		limits: limitsOf(run),
	});
	const browser = website.pageLoad ? [`headless Chromium ${live.browser.version()}`] : [];
	// Sizes that stay the same say nothing beside any other figure.
	const orNothing = (pair) => (timings.length + website.pageRuns.length === 0 || sizesDiffer(pair) ? pair : null);
	const measured = {
		built: orNothing(built),
		pageLoad: orNothing(website.pageLoad),
		pageRuns: website.pageRuns,
		pageRequests: website.pageRequests,
		pageSample: website.pageRuns.length > 0 ? sampleOf(run, target, website.pageRuns) : null,
		timings,
		machine: [describeSystem(app.kind === 'node'), ...tools, ...browser].join(', '),
		notes,
	};
	const measurement = readMeasurement(run, form, measured);
	const items = [
		...timings.map(({ index, series }) => ({ item: timing[index], series })),
		...(page && website.pageRuns.length > 0
			? [{ item: { ...page, name: nameOfPage(page.path) }, series: website.pageRuns }]
			: []),
	];

	if (!hasDifference(measurement)) {
		throw new CliError(['base and head measure the same, and nothing was timed', ...notes, ...failures].join('. '));
	}

	return {
		measured,
		summary: [
			describeMeasurement(measurement),
			...describeRequests(website.pageRequests),
			...notes,
			...items.flatMap(({ item, series }) => describeDoubt(item, series)),
		].join('; '),
		covers: [...new Set(items.flatMap(({ item }) => item.covers ?? []))],
		failures,
	};
}

/**
 * Draws the comparison.
 *
 * @param {Record<string, any>} pr What the page needs to know about the pull request, with how its application was built and
 *     served, the scene and the screen.
 * @param {Parameters<typeof measurePerformance>[1]} form The filled-in form.
 * @param {Awaited<ReturnType<typeof measurePerformance>>['measured']} measured What the record kept.
 * @returns {string} HTML.
 */
export const drawPerformance = (pr, form, measured) =>
	renderPerformance(pr, form.note, readMeasurement(pr, form, measured));
