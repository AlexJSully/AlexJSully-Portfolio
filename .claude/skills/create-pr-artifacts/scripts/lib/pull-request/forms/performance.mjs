// The form of the performance comparison, and its checks.
import { METHOD_LABELS } from '../../../render/performance/method.mjs';
import { code } from '../../core/text/code-span.mjs';
import { PAGE_FIGURES, USE_FIGURES, USUAL_FIGURES } from '../../measure/measure-page.mjs';
import { findFixedWait, findTypedFigure } from './benchmark.mjs';
import { MAX_CONTROL, checkScope } from './change.mjs';
import {
	COMMAND_RULE,
	MAX_FILE_TEXT,
	STEP_RULES,
	checkAddedFiles,
	checkAddress,
	checkCommand,
	checkPage,
	isInside,
	listOf,
} from './checker.mjs';
import { findClaim } from './claims.mjs';
import { MAX_INPUT_FILES, checkInput } from './input.mjs';

/** Limits of the form: the most measurements, output files, and added files, and the most characters that describe a method. */
const MAX_TIMINGS = 4;
const MAX_METHOD = 300;
const MAX_OUTPUT_FILES = 3;
const MAX_FILES = 2;

/** Checks that a benchmark or a command measures its figures, and does not type them or wait for them. */
function checkHonest(check, text, path) {
	if (typeof text !== 'string') {
		return;
	}

	const typed = findTypedFigure(text);
	const wait = findFixedWait(text);

	if (typed) {
		check.add(
			path,
			`line ${typed.number}, ${code(typed.line)}, prints a number that is typed and not measured; print what the project's code did`,
		);
	}

	if (wait) {
		check.add(
			path,
			`line ${wait.number}, ${code(wait.line)}, waits for a fixed time, which would be measured as if the project took it; wait for what the project's code does, and count calls to a service in place of timing them`,
		);
	}
}

/** Checks what a measurement says about how it was made. */
async function checkMethod(check, item, path, fields, { getFile, added, before = [] }) {
	const { command, request, steps, name, path: address, inputFiles, synthetic } = item ?? {};
	const beside = [{ form: { command, request, path: address, steps, inputFiles, files: added } }, ...before];

	for (const field of fields) {
		if (typeof item?.[field] === 'string' && findClaim(item[field])) {
			check.add(
				`${path}.${field}`,
				'must not state a measured size or time; list the file in inputFiles, or let the command print it, and the page shows it',
			);
		} else {
			check.statement(item?.[field], `${path}.${field}`, MAX_METHOD, {
				beside,
				about: [name, METHOD_LABELS[field]].filter(Boolean).join(': '),
			});
		}
	}

	await checkInput(
		check,
		{ synthetic, files: inputFiles },
		{ synthetic: `${path}.synthetic`, files: `${path}.inputFiles` },
		getFile,
	);
}

/** Checks one command or request to measure. */
async function checkTiming(check, timing, path, context) {
	const isRequest = timing.request !== undefined;
	const said = isRequest ? ['calls', 'input', 'leavesOut'] : ['calls', 'input', 'perRun', 'leavesOut'];

	checkScope(check, timing, path, context, 'a measurement');
	check.keys(timing, path, [
		'covers',
		'control',
		'name',
		'command',
		'request',
		'synthetic',
		'inputFiles',
		'outputFiles',
		...said,
	]);
	await checkMethod(check, timing, path, said, context);

	if (typeof timing.name === 'string' && findClaim(timing.name)) {
		check.add(`${path}.name`, 'must not state a measured value; the page shows every figure beside it');
	} else {
		check.prose(timing.name, `${path}.name`, 60);
	}

	if (timing.command !== undefined && isRequest) {
		check.add(path, 'has both a command and a request; give one of them');
	} else if (isRequest) {
		checkAddress(check, timing.request, `${path}.request`);
	} else {
		checkCommand(check, timing.command, `${path}.command`);
		checkHonest(check, timing.command, `${path}.command`);
	}

	if (isRequest && timing.outputFiles !== undefined) {
		check.add(`${path}.outputFiles`, 'is only for a command');
	}

	const { outputFiles = [] } = timing;

	check.list(outputFiles, `${path}.outputFiles`, 0, MAX_OUTPUT_FILES).forEach((file, index) => {
		if (!isInside(file)) {
			check.add(`${path}.outputFiles[${index}]`, 'must be a path inside `app.dir`');
		}
	});
}

/** Checks which figures of a page are asked for. */
function checkFigures(check, { figures, steps }, path) {
	check.list(figures, path, 1, PAGE_FIGURES.length).forEach((name, index) => {
		if (!PAGE_FIGURES.includes(name)) {
			check.add(`${path}[${index}]`, `must be one of ${PAGE_FIGURES.join(', ')}`);
		} else if (USE_FIGURES.includes(name) && listOf(steps).length === 0) {
			check.add(`${path}[${index}]`, `"${name}" is measured while the page is used, so it needs \`steps\``);
		}
	});
}

/** What to fill in, what the form does not show, and how it is checked. */
export const performance = {
	form: {
		note: '',
		files: [{ path: 'bench/main.go', text: '' }],
		page: { covers: [''], path: '/', steps: [], input: '', synthetic: true, inputFiles: [], leavesOut: '' },
		timing: [
			{
				covers: [''],
				name: '',
				command: '',
				calls: '',
				input: '',
				synthetic: true,
				inputFiles: [],
				outputFiles: [],
				perRun: '',
				leavesOut: '',
			},
			{ covers: [''], name: '', request: '/api/', calls: '', input: '', synthetic: true, leavesOut: '' },
		],
	},
	rules: [
		`Performance: \`note\` says what in the change could affect cost, without a number. Measure the changed code in the \`situation\` that it covers, and not what is easy to measure. Skip the artifact when the change can affect none of the figures below, as with a refreshed lockfile or a development tool, unless it updates a package that the application ships.`,
		`\`timing\` holds up to ${MAX_TIMINGS} measurements. A \`command\` gets its time, processor time, peak memory, the size of what it prints when that differs, and the size of up to ${MAX_OUTPUT_FILES} \`outputFiles\` that it writes, by their path inside \`app.dir\`. A file that was there before and that the command leaves alone is refused. A \`request\` path gets the time and size of the answer to GET. \`page\` gets ${USUAL_FIGURES.join(', ')}, or only what its \`figures\` lists, which can also be ${PAGE_FIGURES.filter((name) => !USUAL_FIGURES.includes(name)).join(', ')}. Leave \`page\` out unless the change alters what the browser loads, runs or asks for: without it, the first page is measured only when \`timing\` is empty.`,
		`The input is one that the change treats differently, since records that both commits handle alike measure nothing. Where a reader needs to see that ordinary input costs the same as before, give \`control\`, with the reason in up to ${MAX_CONTROL} characters, in place of \`covers\`. At least one measurement has to cover a behaviour. When the effect depends on the size of the input, measure a small and a large one.`,
		`Prefer a benchmark or command that the project has. For a function, write a one-line command, or a benchmark in \`files\`, that calls it many times, runs on both commits, and waits until the work has ended. It prints its own figures, which the page shows first, one line for each: \`measure Queries: 14 count\`, \`measure One call: 1.84 ms\` or \`measure Sent to the API: 52000 bytes\`. Less is better, unless the line ends with \`, more is better\`, such as for cache hits, or with \`, neutral\`, such as for rows written.`,
		`Every figure is what the project's own code did, because a reader takes it for a fact. \`build\` refuses a benchmark that prints a typed number, that waits for a fixed time, such as with \`sleep\` or a timer, or that prints a time in \`ms\` longer than it ran. A stand-in for a service answers at once, so count its calls, through a wrapper around the real client, and never time them. Time that passes only inside a game or a simulation ends with \`simulated ms\`, and the page marks it.`,
		`\`calls\`, \`input\`, \`perRun\` and \`leavesOut\`, of up to ${MAX_METHOD} characters each, say which functions or commands run, on what data, what one run does, and what of the change is not measured, exactly enough to judge whether it is fair. None may hold a size or a time: let the command print it. Measure the project's real process on synthetic data of ordinary size, valid for its format. \`synthetic\` is true for such data, which the page then says beside the figures, false when the command works on the project's own code, docs or settings, or null when nothing is read. \`inputFiles\` lists up to ${MAX_INPUT_FILES} files that it reads, by their path from the repository's root, and the project's own have to be named there.`,
		`\`files\` holds up to ${MAX_FILES} benchmark sources of ${MAX_FILE_TEXT} characters, for a \`command\` that is too long for one line. They are added to both commits before the build, inside \`app.dir\`, and the page shows them, as it shows the first lines that a command prints.`,
		COMMAND_RULE,
		...STEP_RULES,
	],
	/** Returns the behaviours it shows. */
	covers: ({ timing, page }) => [...listOf(timing), page ?? {}].flatMap(({ covers }) => covers ?? []),
	/** Checks the filled-in form. */
	async check(check, data, path, context) {
		const own = { ...context, added: data.files };

		check.keys(data, path, ['note', 'files', 'page', 'timing']);

		if (typeof data.note === 'string' && findClaim(data.note)) {
			check.add(`${path}.note`, 'must not state a measured value; the script measures and adds every number');
		} else {
			check.statement(data.note, `${path}.note`, 400);
		}

		checkAddedFiles(check, data.files, `${path}.files`, MAX_FILES);
		listOf(data.files).forEach((file, index) => checkHonest(check, file?.text, `${path}.files[${index}].text`));

		for (const [index, timing] of check
			.list(data.timing === undefined ? [] : data.timing, `${path}.timing`, 0, MAX_TIMINGS)
			.entries()) {
			await checkTiming(check, timing, `${path}.timing[${index}]`, own);
		}

		if (data.page !== undefined) {
			checkScope(check, data.page ?? {}, `${path}.page`, context, 'a measurement');
			check.keys(data.page, `${path}.page`, [
				'covers',
				'control',
				'path',
				'steps',
				'input',
				'synthetic',
				'inputFiles',
				'leavesOut',
				'figures',
			]);

			if (data.page?.figures !== undefined) {
				checkFigures(check, data.page, `${path}.page.figures`);
			}

			await checkMethod(check, data.page, `${path}.page`, ['input', 'leavesOut'], {
				...own,
				before: context.setup,
			});
			checkPage(check, { steps: [], ...data.page }, `${path}.page`, {
				things: context.things,
			});
		}

		if ([...listOf(data.timing), data.page].every((item) => item?.covers === undefined)) {
			check.add(
				path,
				'measures no behaviour of `change`: measure one in its `situation` with a `timing` or a `page`, or write {"skip": "the reason"}',
			);
		}
	},
};
