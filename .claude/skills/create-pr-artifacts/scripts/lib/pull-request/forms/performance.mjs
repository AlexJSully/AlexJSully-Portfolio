// The form of the performance comparison, and its checks.
import {
	COMMAND_RULE,
	MAX_FILE_TEXT,
	STEP_RULES,
	checkAddedFiles,
	checkAddress,
	checkCommand,
	checkPage,
	isInside,
} from './checker.mjs';

/** Limits of the form: the most measurements, input, output, and added files, and the most characters that describe a method. */
const MAX_TIMINGS = 4;
const MAX_METHOD = 300;
const MAX_INPUT_FILES = 5;
const MAX_OUTPUT_FILES = 3;
const MAX_FILES = 2;

/** A measured value, such as `12%`, `30 kB`, `1.5 seconds` or `3 times faster`. A version or a count is not one. */
const MEASURED_VALUE =
	/\d\s*(?:%|percent\b|x\b|times\s+(?:as|faster|slower|smaller|larger|bigger|lighter|heavier|less|more|fewer)\b|[kmg]i?b\b|bytes?\b|ms\b|(?:milli)?seconds?\b|s\b|minutes?\b)/i;

/** Checks what a measurement says about how it was made. */
async function checkMethod(check, item, path, fields, getFile) {
	for (const field of fields) {
		if (check.text(item?.[field], `${path}.${field}`, MAX_METHOD) && MEASURED_VALUE.test(item[field])) {
			check.add(
				`${path}.${field}`,
				'must not state a measured size or time; list the file in inputFiles, or let the command print it, and the page shows it',
			);
		}
	}

	const inputs = check.list(item?.inputFiles ?? [], `${path}.inputFiles`, 0, MAX_INPUT_FILES);

	await Promise.all(
		inputs.map(async (file, index) => {
			const at = `${path}.inputFiles[${index}]`;

			if (!isInside(file)) {
				check.add(at, "must be a path from the repository's root");
			} else if ((await getFile('head', file)) === null) {
				check.add(at, `${file} is not in the head commit`);
			}
		}),
	);
}

/** Checks one command or request to measure. */
async function checkTiming(check, timing, path, getFile) {
	const isRequest = timing.request !== undefined;
	const said = isRequest ? ['calls', 'input', 'leavesOut'] : ['calls', 'input', 'perRun', 'leavesOut'];

	check.keys(timing, path, ['name', 'command', 'request', 'inputFiles', 'outputFiles', ...said]);
	await checkMethod(check, timing, path, said, getFile);
	check.text(timing.name, `${path}.name`, 60);

	if (timing.command !== undefined && isRequest) {
		check.add(path, 'has both a command and a request; give one of them');
	} else if (isRequest) {
		checkAddress(check, timing.request, `${path}.request`);
	} else {
		checkCommand(check, timing.command, `${path}.command`);
	}

	if (isRequest && timing.outputFiles !== undefined) {
		check.add(`${path}.outputFiles`, 'is only for a command');
	}

	check.list(timing.outputFiles ?? [], `${path}.outputFiles`, 0, MAX_OUTPUT_FILES).forEach((file, index) => {
		if (!isInside(file)) {
			check.add(`${path}.outputFiles[${index}]`, 'must be a path inside `app.dir`');
		}
	});
}

/** What to fill in, what the form does not show, and how it is checked. */
export const performance = {
	form: {
		note: '',
		files: [{ path: 'bench/main.go', text: '' }],
		page: { path: '/', steps: [], input: '', leavesOut: '' },
		timing: [
			{
				name: '',
				command: '',
				calls: '',
				input: '',
				inputFiles: [],
				outputFiles: [],
				perRun: '',
				leavesOut: '',
			},
			{ name: '', request: '/api/', calls: '', input: '', leavesOut: '' },
		],
	},
	rules: [
		...STEP_RULES,
		COMMAND_RULE,
		`Performance: \`timing\` holds up to ${MAX_TIMINGS} measurements. A \`command\` gets its time, processor time, peak memory, the size of what it prints when that differs, and the size of up to ${MAX_OUTPUT_FILES} \`outputFiles\` that it writes, by their path inside \`app.dir\`. A file that was there before and that the command leaves alone is refused. A \`request\` path gets the time and size of the answer to GET. \`page\` gets paint, main-thread work, memory, and network calls. Leave \`page\` out unless the change alters what the browser loads, runs or asks for: without it, the first page is measured only when \`timing\` is empty.`,
		'A command reports figures of its own, which the page shows first, by printing one line for each on both commits: `measure Queries: 14 count`, `measure One call: 1.84 ms` or `measure Sent to the API: 52000 bytes`. Less is better, unless the line ends with `, more is better`, such as for cache hits, or with `, neutral`, such as for rows written. Let the changed code do the counting, through a local stand-in or a wrapper around the real client, and never write a figure yourself.',
		`\`calls\`, \`input\`, \`perRun\` and \`leavesOut\`, of up to ${MAX_METHOD} characters each, say which functions or commands run, on what data, what one run does, and what of the change is not measured. None may hold a size or a time: let the command print it. \`inputFiles\` lists up to ${MAX_INPUT_FILES} files that it reads, by their path from the repository's root. The page also shows the first lines a command prints.`,
		`\`files\` holds up to ${MAX_FILES} benchmark sources of ${MAX_FILE_TEXT} characters, for a \`command\` that is too long for one line. They are added to both commits before the build, inside \`app.dir\`, and the page shows them.`,
	],
	/** Checks the filled-in form. */
	async check(check, data, path, { getFile }) {
		check.keys(data, path, ['note', 'files', 'page', 'timing']);

		if (check.text(data.note, `${path}.note`, 400) && MEASURED_VALUE.test(data.note)) {
			check.add(`${path}.note`, 'must not state a measured value; the script measures and adds every number');
		}

		checkAddedFiles(check, data.files, `${path}.files`, MAX_FILES);

		for (const [index, timing] of check.list(data.timing ?? [], `${path}.timing`, 0, MAX_TIMINGS).entries()) {
			await checkTiming(check, timing, `${path}.timing[${index}]`, getFile);
		}

		if (data.page !== undefined) {
			check.keys(data.page, `${path}.page`, ['path', 'steps', 'input', 'inputFiles', 'leavesOut']);
			await checkMethod(check, data.page, `${path}.page`, ['input', 'leavesOut'], getFile);
			checkPage(check, { ...data.page, steps: data.page?.steps ?? [] }, `${path}.page`);
		}
	},
};
