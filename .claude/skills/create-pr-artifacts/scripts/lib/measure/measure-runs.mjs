// Measures what a command or a request costs: time, memory, and the size of what comes out.
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CliError } from '../core/cli-error.mjs';
import { run } from '../core/processes/processes.mjs';
import { code } from '../core/text/code-span.mjs';
import { cleanOutput } from '../core/text/guard.mjs';
import { ownSeries, readOwnFigures, withoutOwnFigures } from './own-figures.mjs';
import { alternate, median, toSeries } from './series.mjs';

/**
 * Counted runs of a command or a request on each commit: the fewest, and the most when the budget allows. With 3 of
 * each, noise alone puts every run of one commit above every run of the other 1 time in 10, and with 5, 1 in 126.
 */
const RUNS = { fewest: 5, most: 7 };

/** How long one run of a command may take before it is stopped. */
const COMMAND_LIMIT_MS = 60_000;

/** The most lines that are repeated of what a failed command printed. */
const MOST_LINES = 8;

/** One run of a request asks this many times in a row, or for this long when it is slow. */
export const REQUESTS_PER_RUN = 10;
const REQUEST_RUN_MS = 2000;
const REQUEST_LIMIT_MS = 10_000;

/** The program that reports what a command used, how to ask it on each system, and how to read its answer. */
const TIME_PROGRAM = '/usr/bin/time';
export const USAGE = {
	darwin: {
		args: ['-l', '-o'],
		read: (text) => ({
			memory: Number(/(\d+)\s+maximum resident set size/.exec(text)?.[1]),
			processor: secondsToMs(...(/([\d.,]+) user\s+([\d.,]+) sys/.exec(text)?.slice(1) ?? [])),
		}),
	},
	linux: {
		args: ['-f', '%M %U %S', '-o'],
		read: (text) => {
			const [memory, ...seconds] = text.trim().split('\n').at(-1).split(' ');

			return { memory: Number(memory || NaN) * 1024, processor: secondsToMs(...seconds) };
		},
	},
};

/** The least processor time shown, because the system reports it in steps of 10 ms. */
const LEAST_PROCESSOR_MS = 100;

/**
 * Adds the time a command spent in its own code and in the system's, or `NaN` when either is missing. Some languages write
 * a comma in a number.
 */
function secondsToMs(...seconds) {
	const [user, system] = seconds.map((text) => Number(text.replace(',', '.')));

	return Math.round((user + system) * 1000);
}

/** Runs a command line and returns its result with what it used, which is `NaN` where the system reports nothing. */
async function runMeasured(command, options, folder) {
	const reader = USAGE[process.platform];

	const runAlone = async () => ({
		...(await run(command, [], { ...options, shell: true })),
		memory: NaN,
		processor: NaN,
	});

	if (!reader) {
		return runAlone();
	}

	const report = join(folder, 'usage.txt');
	const result = await run(TIME_PROGRAM, [...reader.args, report, '/bin/sh', '-c', command], options);

	if (result.missing) {
		return runAlone();
	}

	return result.status === 0 ? { ...result, ...reader.read(readFileSync(report, 'utf8')) } : result;
}

/** Returns the end of what a failed command printed, without private values, below the line that says how it failed. */
function lastLines({ stdout, stderr }, { cwd, env }) {
	const printed = cleanOutput(stderr.trim() || stdout.trim(), { [cwd]: '.' }, env).text;

	return printed && `:\n${printed.split('\n').slice(-MOST_LINES).join('\n')}`;
}

const statOf = (cwd, file) => statSync(join(cwd, file), { throwIfNoEntry: false });

/** Returns when each file was last written or replaced, by path, for those that exist. */
function writeTimes(files, cwd) {
	return Object.fromEntries(files.map((file) => [file, statOf(cwd, file)?.ctimeMs]));
}

/** Returns the size of each file that a command wrote, by path. One that is as old as in `earlier` was not written. */
function sizesOf(files, cwd, shown, earlier) {
	const sizes = files.map((file) => {
		const written = statOf(cwd, file);

		if (!written?.isFile() || written.ctimeMs === earlier[file]) {
			throw new CliError(`${shown} did not write \`${file}\``);
		}

		return [file, written.size];
	});

	return Object.fromEntries(sizes);
}

/** The figures of the whole command, whatever it does. */
const WHOLE_COMMAND = [
	{
		key: 'ms',
		name: 'Time',
		unit: 'ms',
		about: 'Clock time of the whole command, from its start to its exit.',
	},
	{
		key: 'processor',
		name: 'Processor time',
		unit: 'ms',
		about: 'How long the command kept processors busy, added up over all of them.',
	},
	{
		key: 'memory',
		name: 'Peak memory',
		unit: 'bytes',
		about: "The most memory that the command's largest process held at once.",
	},
	{
		key: 'printed',
		name: 'Printed text',
		unit: 'bytes',
		about: 'Size of what the command printed. Neither more nor less is better.',
		better: 'neither',
	},
];

/** Returns whether a figure of the whole command says something: enough time to read, or text that differs. */
function isTelling({ name, base, head }) {
	const all = [...base, ...head];

	if (name === 'Processor time') {
		return Math.max(...all) >= LEAST_PROCESSOR_MS;
	}

	return name !== 'Printed text' || all.some((value) => value !== all[0]);
}

/**
 * Measures how long a command takes, how busy it keeps processors, the most memory it uses, the size of what it
 * prints and writes, and any figure it reports with a `measure` line.
 *
 * @param {{ name: string, command: string, outputFiles?: string[] }} timing The command, its label, and the files it
 *     writes, inside its folder.
 * @param {Record<string, { cwd: string, env: NodeJS.ProcessEnv, limits?: string[], onFailure?: (result: { status: number | null, printed: string }) => void }>} sides
 *     Where and how it runs on `base` and `head`, the words of the program that limits what it reaches, and what to do
 *     first when it fails.
 * @param {() => boolean} mayContinue Whether there is time for runs beyond the fewest.
 * @returns {Promise<{ series: import('./series.mjs').Series[], output: { base: string, head: string } }>} Its own
 *     figures first, then its files, then the whole command, and what the first counted run printed on each commit.
 * @throws {CliError} When the command fails, runs for too long, or leaves out a figure or a file in some run.
 */
export async function measureCommand({ name, command, outputFiles = [] }, sides, mayContinue) {
	const folder = mkdtempSync(join(sides.head.env.TMPDIR ?? tmpdir(), 'create-pr-artifacts-usage-'));
	const shown = code(command);
	const earlier = {
		base: writeTimes(outputFiles, sides.base.cwd),
		head: writeTimes(outputFiles, sides.head.cwd),
	};

	try {
		const samples = await alternate(RUNS, mayContinue, async (side) => {
			const result = await runMeasured(command, { ...sides[side], timeoutMs: COMMAND_LIMIT_MS }, folder);

			if (result.status !== 0) {
				const cause = result.timedOut ? 'ran for over a minute' : `exited with code ${result.status}`;

				sides[side].onFailure?.({ status: result.status, printed: `${result.stdout}\n${result.stderr}` });

				throw new CliError(`${shown} ${cause}${lastLines(result, sides[side])}`);
			}

			return {
				...result,
				printed: Buffer.byteLength(withoutOwnFigures(result.stdout)),
				own: readOwnFigures(result.stdout, shown, result.ms),
				files: sizesOf(outputFiles, sides[side].cwd, shown, earlier[side]),
			};
		});
		const files = {
			base: samples.base.map((sample) => sample.files),
			head: samples.head.map((sample) => sample.files),
		};
		const asked = [
			...ownSeries(samples, name, shown),
			...toSeries(
				files,
				outputFiles.map((file) => ({
					key: file,
					group: name,
					name: `Size of \`${file}\``,
					unit: 'bytes',
					about: 'Size of a file the command wrote. Neither more nor less is better.',
					better: 'neither',
				})),
			),
		];
		const whole = toSeries(
			samples,
			WHOLE_COMMAND.map((figure) => ({ ...figure, group: name })),
		).filter(isTelling);
		const hasOwn = samples.base.some(({ own }) => Object.keys(own).length > 0);

		return {
			series: [...asked, ...whole.map((item) => ({ ...item, around: hasOwn }))],
			output: { base: samples.base[0].stdout, head: samples.head[0].stdout },
		};
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

/** Asks for an address repeatedly and returns the middle response time and the middle size of the answer. */
async function sampleRequest(url, shown) {
	const times = [];
	const sizes = [];
	const started = performance.now();

	while (times.length === 0 || (times.length < REQUESTS_PER_RUN && performance.now() - started < REQUEST_RUN_MS)) {
		const asked = performance.now();
		let response;

		try {
			response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(REQUEST_LIMIT_MS) });
			sizes.push((await response.arrayBuffer()).byteLength);
		} catch (error) {
			throw new CliError(`${shown} got no answer: ${error.message}`);
		}

		if (response.status >= 400) {
			throw new CliError(`${shown} answered with status ${response.status}`);
		}

		times.push(performance.now() - asked);
	}

	return { ms: median(times), size: median(sizes) };
}

/**
 * Measures how long the server takes to answer a GET request, and how much it sends.
 *
 * @param {{ name: string, request: string }} timing The path to ask for and its label.
 * @param {Record<string, string>} origins Address of the `base` and `head` servers.
 * @param {() => boolean} mayContinue Whether there is time for runs beyond the fewest.
 * @returns {Promise<import('./series.mjs').Series[]>} Its response time and size.
 * @throws {CliError} When the server does not answer, or answers with an error.
 */
export async function measureRequest({ name, request }, origins, mayContinue) {
	const samples = await alternate(RUNS, mayContinue, (side) =>
		sampleRequest(`${origins[side]}${request}`, `\`GET ${request}\``),
	);

	return toSeries(samples, [
		{
			key: 'ms',
			group: name,
			name: 'Response time',
			unit: 'ms',
			about: 'From asking until the whole answer arrived.',
		},
		{
			key: 'size',
			group: name,
			name: 'Response size',
			unit: 'bytes',
			about: 'Size of the body of the answer, before any compression.',
		},
	]);
}
