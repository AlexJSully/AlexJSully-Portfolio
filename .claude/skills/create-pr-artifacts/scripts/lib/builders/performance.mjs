// Builds the performance comparison from the sizes, the page, and the commands and requests that were measured.
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { describeMeasurement, hasDifference, renderPerformance } from '../../render/performance/performance.mjs';
import { describeStep } from '../browser/capture.mjs';
import { CliError } from '../core/cli-error.mjs';
import { cleanOutput } from '../core/guard.mjs';
import { REQUESTS_PER_RUN, measureCommand, measurePage, measureRequest, onCommit } from '../measure/measure-runs.mjs';
import {
	describeMachine,
	describeTools,
	findOutput,
	measureFolder,
	measurePageLoad,
} from '../measure/measure-sizes.mjs';
import { SIDES, isolatedEnv, requireLocal, servedFolder, servesPage, sideDir } from '../project/workspace.mjs';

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
		if (!(error instanceof CliError)) {
			throw error;
		}

		// The rest is the project's own output, which stays out of a page to publish.
		notes.push(`${missing}: ${error.message.split('\n')[0].replace(/:$/, '')}.`);

		return null;
	}
}

/** Measures what the main page downloads, then how fast it is and how much memory it holds. */
async function measureWebsite({ browser, urlOf }, { path, steps = [] }, notes) {
	const origins = await measureOrNote(notes, 'No page was measured', async () => ({
		base: await urlOf('base'),
		head: await urlOf('head'),
	}));

	if (!origins) {
		return { origins, pageLoad: null, pageRuns: [] };
	}

	const load = await measureOrNote(notes, 'No page was measured', () =>
		onBothSides((side) => onCommit(side, () => measurePageLoad(browser, origins[side], path))),
	);
	const pageRuns = load
		? await measureOrNote(notes, 'The speed and memory of the page were not measured', () =>
				measurePage(browser, origins, { path, steps }),
			)
		: [];

	return { origins, pageLoad: load && { path, steps, ...load }, pageRuns: pageRuns ?? [] };
}

/** Shortens what a command printed and removes private values and this computer's folders. */
function outputFor(text, cwd, runDir) {
	const lines = cleanOutput(text, { [cwd]: '.', [runDir]: '~' })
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
function methodOf(run, { name, calls, input, perRun, leavesOut, inputFiles }, series, rest) {
	return {
		name,
		calls,
		input,
		perRun,
		leavesOut,
		inputFiles: inputFilesOf(run, inputFiles),
		output: null,
		runs: { base: series[0].base.length, head: series[0].head.length },
		...rest,
	};
}

/** Describes how the page was measured. */
function pageMethodOf(run, { path, steps = [], ...page }, series) {
	const after = steps.map((step) => `, then \`${describeStep(step).replaceAll('`', "'")}\``).join('');

	return methodOf(
		run,
		{
			...page,
			name: `The page \`${path}\``,
			calls: `Everything that loading \`${path}\`${steps.length > 0 ? ' and the steps below run' : ' runs'} in the browser.`,
			perRun: `Open \`${path}\` with an empty cache in a headless browser at 1280 by 800${after}.`,
		},
		series,
		{ kind: 'page', target: path },
	);
}

/** Measures each command and request, noting any that could not be measured. */
async function measureTimings({ run, mayContinue }, timing, origins, notes) {
	const { app, dir } = run;
	const methods = [];
	const sides = Object.fromEntries(
		SIDES.map((side) => [side, { cwd: join(sideDir(dir, side), app.dir), env: isolatedEnv(dir, app.env) }]),
	);
	const measured = [];

	for (const item of timing) {
		const missing = `"${item.name}" was not measured`;

		if (item.request && !origins) {
			notes.push(`${missing}, because the project started no server.`);
		} else {
			const result = await measureOrNote(notes, missing, async () => {
				if (item.request) {
					return { series: await measureRequest(item, origins, mayContinue), output: null };
				}

				SIDES.forEach((side) => requireLocal(item.command, sides[side].cwd, side));

				return measureCommand(item, sides, mayContinue);
			});

			if (!result) {
				continue;
			}

			const { series, output } = result;

			measured.push(...series);
			methods.push(
				item.request
					? methodOf(run, { ...item, perRun: requestRun(item.request) }, series, {
							kind: 'request',
							target: item.request,
						})
					: methodOf(run, item, series, {
							kind: 'command',
							target: item.command,
							output: {
								base: outputFor(output.base, sides.base.cwd, dir),
								head: outputFor(output.head, sides.head.cwd, dir),
							},
						}),
			);

			if (item.command && !series.some(({ name, around }) => name === 'Peak memory' && around !== undefined)) {
				notes.push(
					`The peak memory of "${item.name}" was not measured, because this computer does not report it.`,
				);
			}
		}
	}

	return { timings: measured, methods };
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
 * Builds the performance comparison from what applies: the size of built files, a page's download, speed and
 * memory, and the speed and memory of the commands and requests it is given.
 *
 * @param {import('./live.mjs').Live} live The running application.
 * @param {{ note: string, files?: { path: string, text: string }[], page?: { path: string, input: string, leavesOut: string, inputFiles?: string[], steps?: import('../browser/capture.mjs').Step[] }, timing?: { name: string, command?: string, request?: string, calls: string, input: string, perRun?: string, leavesOut: string, inputFiles?: string[] }[] }} data
 *     What to say, files added to both commits, the page to measure, and what to time.
 * @returns {Promise<{ html: string, summary: string }>} The page, and its main figures in words.
 */
export async function buildPerformance(live, { note, files = [], page, timing = [] }) {
	const { run } = live;
	const { app } = run;
	const target = page ?? { path: app.path, ...FIRST_PAGE };
	const root = (side) => join(sideDir(run.dir, side), app.dir);
	const outputs = SIDES.map((side) => findOutput(root(side), app));
	const notes = [];
	let built = null;

	if (outputs.every((folder) => folder !== null)) {
		built = {
			folder: outputs[1],
			command: app.build,
			...(await onBothSides((side) => measureFolder(join(root(side), outputs[SIDES.indexOf(side)])))),
		};
	} else if (app.kind !== 'none') {
		notes.push('No folder of built files was found, so the size of the whole build is not here.');
	}

	const { origins, ...website } = servesPage(run)
		? await measureWebsite(live, target, notes)
		: { origins: null, pageLoad: null, pageRuns: [] };
	const { timings, methods } = await measureTimings(live, timing, origins, notes);
	const tools = await describeTools([app.build, app.start, ...timing.map(({ command }) => command)], {
		cwd: root('head'),
		env: isolatedEnv(run.dir, app.env),
	});
	const browser = website.pageLoad ? [`headless Chromium ${live.browser.version()}`] : [];
	const measurement = {
		built,
		...website,
		timings,
		methods: [...(website.pageRuns.length > 0 ? [pageMethodOf(run, target, website.pageRuns)] : []), ...methods],
		added: files,
		app,
		served: servedFolder(run, 'head'),
		machine: [describeMachine(app.kind === 'node'), ...tools, ...browser].join(', '),
		notes,
	};

	if (!hasDifference(measurement)) {
		throw new CliError(['base and head measure the same, and nothing was timed', ...notes].join('. '));
	}

	return {
		html: renderPerformance(run, note, measurement),
		summary: [describeMeasurement(measurement), ...notes].join('; '),
	};
}
