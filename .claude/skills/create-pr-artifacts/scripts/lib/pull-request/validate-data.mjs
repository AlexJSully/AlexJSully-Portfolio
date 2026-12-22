// The forms a model fills in, and the checks that report every mistake in them at once.
import { ACTION_NAMES, STEP_TIMEOUT_MS } from '../browser/capture.mjs';
import { OUTWARD_COMMAND, privateValueProblems } from '../core/guard.mjs';
import { MAX_EXCERPT_LINES, lineCount } from './excerpts.mjs';

const MAX_STATES = 3;
const MAX_STOPS = 10;
const MAX_NODES = 12;
const MAX_WAIT_MS = 5000;
const MAX_STORED = 4000;
const MAX_COMMAND = 300;
const MAX_FILE_TEXT = 6000;
const MAX_METHOD = 300;
const MAX_INPUT_FILES = 5;
const MAX_TIMINGS = 4;
const MAX_SCENES = 6;
const MAX_CARD = 300;

/** A command that only says how to use a program. */
const HELP_COMMAND = /(?:^|\s)(?:--?help|-h|--?version|help|version)\s*$|^\s*\S+\s+-v\s*$/i;

/** The name of a model, a tool or an effort level, which leaves no room for a sentence. */
const MODEL_NAME = /^[\p{L}\d][\p{L}\d .:()/_-]{0,59}$/u;

const KINDS = ['new', 'changed', 'context', 'removed'];

/** Actions that take no selector, and actions that need a value. */
const WITHOUT_SELECTOR = ['press', 'wait', 'store'];
const WITH_VALUE = ['fill', 'select', 'press', 'drag', 'wait', 'store'];

/** Actions with which a person uses a page, and how many different ones a page that a tool made needs in a demo. */
const USES = ['click', 'drag', 'fill', 'select', 'press', 'hover', 'scrollTo'];
const FEWEST_USES = 3;

/** A command that deletes, which a command of the data file has no need for. */
const DELETING_COMMAND = /\brm\s+-/i;

/** A measured value, such as `12%`, `30 kB`, `1.5 seconds` or `3 times faster`. A version or a count is not one. */
const MEASURED_VALUE =
	/\d\s*(?:%|percent\b|x\b|times\s+(?:as|faster|slower|smaller|larger|bigger|lighter|heavier|less|more|fewer)\b|[kmg]i?b\b|bytes?\b|ms\b|(?:milli)?seconds?\b|s\b|minutes?\b)/i;

const EXAMPLE_NODES = [
	{ id: 'form', label: '', detail: '', kind: 'changed' },
	{ id: 'api', label: '', detail: '', kind: 'context' },
];
const EXAMPLE_EDGES = [{ from: 'form', to: 'api', label: '' }];

const FORMS = {
	'visual-diff': {
		states: [
			{
				title: '',
				summary: '',
				path: '/',
				steps: [{ action: 'click', selector: 'role=button[name="Menu"]' }],
			},
		],
	},
	'code-tour': {
		summary: '',
		verify: [{ title: '', detail: '', stops: [1] }],
		flow: { title: '', nodes: EXAMPLE_NODES, edges: EXAMPLE_EDGES },
		stops: [{ title: '', file: '', lines: [1, 20], note: '' }],
	},
	architecture: {
		title: '',
		summary: '',
		before: { nodes: EXAMPLE_NODES, edges: EXAMPLE_EDGES, points: [''] },
		after: { nodes: EXAMPLE_NODES, edges: EXAMPLE_EDGES, points: [''] },
	},
	performance: {
		note: '',
		files: [{ path: 'bench/main.go', text: '' }],
		page: { path: '/', steps: [], input: '', leavesOut: '' },
		timing: [
			{ name: '', command: '', calls: '', input: '', inputFiles: [], perRun: '', leavesOut: '' },
			{ name: '', request: '/api/', calls: '', input: '', leavesOut: '' },
		],
	},
	demo: {
		title: '',
		summary: '',
		files: [{ path: 'demo/input.json', text: '' }],
		scenes: [
			{ kind: 'text', title: '', text: '', note: '' },
			{ kind: 'cli', title: '', command: '' },
			{ kind: 'file', title: '', file: '', steps: [] },
			{ kind: 'ui', title: '', path: '/', steps: [{ action: 'click', selector: '' }] },
		],
	},
};

/** What the forms do not show: how much each may hold, and what each action needs. Printed beside them. */
export const FORM_RULES = [
	'`madeWith` is printed at the end of every artifact, so that readers know what wrote it. `model` is the name and version of the AI model you are, and `tool` is the agent or editor you run in. Take both only from your instructions or your host, never from a guess or from these rules, and write "unknown" for a model that nothing names. `effort` is your thinking or reasoning effort. Leave out `tool` or `effort` when you do not know it. In Claude Code the script reads the effort itself, and that value replaces yours.',
	`Limits: ${MAX_STATES} visual states; 12 steps; ${MAX_STOPS} stops of ${MAX_EXCERPT_LINES} lines; 5 risks; ${MAX_NODES} boxes in a diagram, with 48 characters in a label, 90 in a detail and 32 on an arrow; 90 characters in a title and 400 in a summary, detail or note; ${MAX_COMMAND} in a command.`,
	`Steps: click, hover, focus, scrollTo and waitFor take a selector. fill and select take a selector and a value. press takes a key as its value, such as "Tab" or "Shift+Tab", and a selector only to focus an element first. drag takes a selector and, as its value, the points to pass inside that element, from left and from top, such as "50% > 10% > 90%" for a slider or "20%,30% > 70%,60%" for a canvas. With one point it starts at the thumb of a slider or at the centre of the element, and with a selector as its value it drops the element there. wait takes up to ${MAX_WAIT_MS} milliseconds as its value. store takes \`key=value\` of up to ${MAX_STORED} characters, puts it in local storage, and loads the page again. That gets past a tutorial or a banner that the page remembers, and it is the quickest way to a screen that takes long use to reach, when the page saves its progress. A banner that a cookie remembers needs a click instead. Any other step gives up after ${STEP_TIMEOUT_MS / 1000} seconds.`,
	'Every visual state is captured on a desktop (1280 by 800) and a phone (390 by 844) with the same steps. Add "on":"mobile" or "on":"desktop" to a step that only one of them needs, such as opening a panel that a phone keeps closed.',
	'Steps run on both commits, so use selectors that both have. First dismiss a banner or dialog that covers the target.',
	`Performance: file sizes, and the speed and memory of \`page\`, are measured without asking. \`timing\` holds up to ${MAX_TIMINGS} more: a \`command\` in any language, for its time and peak memory, or a \`request\` path, for how fast the server answers GET. Leave out \`page\` when the project has none, and \`timing\` when nothing fits.`,
	'The time and memory of a command cover the whole program, with its start and the reading of its input. To measure only the changed work, let a benchmark print lines such as `measure One call: 1.84 ms` or `measure Allocated per call: 52000 bytes`, with the same name on both commits. The script reads them in every counted run, and the page shows them first.',
	`Every measurement says how it was made, in up to ${MAX_METHOD} characters each: \`calls\` names the functions, methods or commands it runs; \`input\` says what data they work on, what kind, how many, and where it is from; \`perRun\` says what one run of a command does and how many times; \`leavesOut\` says what part of the change it does not measure. None of them may hold a size or a time, not even one you chose for made-up data: let the command print it. \`inputFiles\` lists up to ${MAX_INPUT_FILES} files of the repository that it reads, by their path from the repository's root, and the page adds their sizes. The page also shows the first lines a command prints, so let a benchmark print the size of its input and what it counted. The script adds the sample size, the computer, the tools, and the commands to repeat it.`,
	`\`files\` holds up to 2 benchmark sources of your own, of ${MAX_FILE_TEXT} characters, for a \`command\` that is too long to write in one line. They are added to both commits before the build, inside \`app.dir\`, and the page shows them. Leave out \`files\` when a command of the project will do.`,
	'Demo: make it when a person can use, run or see what the change adds or alters: a page, a command, a tool, a skill, a plugin, an API, a library, a game, or a file that one of them makes. Skip it only when what people see and get is the same, as after a refactor or a speed-up, or when it cannot run here and made-up data cannot stand in. That nobody asked for one, or that nothing moves on a screen, is no reason to skip it.',
	`It is one video of 1 to ${MAX_SCENES} scenes, under 60 seconds in all, that shows in this order how to start it, what it does, and what comes out. \`text\` is a card on which the text is typed that a person types where no command can show it, such as a prompt for an agent or a line of code, with a \`note\` that says where. \`cli\` types and runs a command and shows what it printed, line by line. \`ui\` opens a page of the application and follows the steps. \`file\` opens what an earlier command of the demo made, by its path inside \`app.dir\`: a web page with steps, a picture, or text. Scenes run once each, in order, and what one leaves behind is there for the next: the files a command made, and what a page saved, such as a closed panel.`,
	`A demo is not a slideshow: it shows the change being used. Open a page and then use it, with steps that visibly change it: drag its slider, switch its view, open its details, type in its fields, play it. A web page that a command made needs at least ${FEWEST_USES} different steps that use it. When a command makes several kinds of things, such as four different pages, give each kind a scene of its own while there are scenes left, the most visual one first, with 3 to 5 steps each to stay under 60 seconds. \`build\` measures the film and refuses a demo in which nothing on the page changes for more than 2 seconds in a row or for more than half of it, and it says at which seconds. The pointer, the camera, the typing and the pauses are made for you, so \`wait\` is only for something that moves by itself, such as an animation. The page is 1600 by 1000, and the camera moves to what a step uses and changes.`,
	`The demo has to do the real work with ordinary input. Help text, a version, a set-up step or a refusal alone is not a demo. Commands run in \`app.dir\` of the head commit without your sign-ins, and \`{url}\` in one is the address of the running application. \`files\` holds up to 3 small scripts or made-up inputs of ${MAX_FILE_TEXT} characters each, so split a longer one, such as a stand-in for a service that needs an account, or a script that calls the real code with made-up data. They are there only while the demo runs, and its text shows them. Leave out \`files\` when the project has an example that will do.`,
	'Add "compare":true to a demo of one `ui` or `cli` scene to play base beside head, only when the change cannot be seen without the old behaviour.',
	'To show keyboard focus on an element: focus it, press Shift+Tab, then press Tab.',
];

/** Names of the artifacts, in the order they are built. */
export const ARTIFACTS = Object.keys(FORMS);

/**
 * Returns the blank data file for the artifacts that apply.
 *
 * @param {string[]} names Artifacts to include.
 * @returns {Record<string, object>} The forms.
 */
export function blankForms(names) {
	const forms = ARTIFACTS.filter((name) => names.includes(name)).map((name) => [name, FORMS[name]]);

	return { madeWith: { model: '', tool: '', effort: '' }, ...Object.fromEntries(forms) };
}

/** Checks which AI model filled in the data. */
function checkMadeWith(check, madeWith) {
	check.keys(madeWith, 'madeWith', ['model', 'tool', 'effort']);

	if (!MODEL_NAME.test(madeWith?.model ?? '')) {
		check.add('madeWith.model', 'needs the name of the AI model you are, or "unknown" when nothing says it');
	}

	for (const key of ['tool', 'effort']) {
		if (madeWith?.[key] && !MODEL_NAME.test(madeWith[key])) {
			check.add(`madeWith.${key}`, 'must be a name, or be left out');
		}
	}
}

/** Collects problems, each with the path of the value it is about. */
class Checker {
	problems = [];

	add(path, message) {
		this.problems.push(`${path}: ${message}`);
	}

	/** Checks a text and returns whether it is usable. */
	text(value, path, max) {
		if (typeof value !== 'string' || !value.trim()) {
			this.add(path, 'needs text');
		} else if (value.length > max) {
			this.add(path, `is ${value.length} characters, and the limit is ${max}`);
		} else {
			return true;
		}

		return false;
	}

	/** Checks a list and returns its items, or an empty list. */
	list(value, path, min, max) {
		if (!Array.isArray(value)) {
			this.add(path, 'must be a list');

			return [];
		}

		if (value.length < min || value.length > max) {
			this.add(path, `has ${value.length} items, and ${min} to ${max} are allowed`);
		}

		return value.map((item) => item ?? {});
	}

	/** Checks that an object has no key a form does not have, which catches a misspelled one. */
	keys(value, path, allowed) {
		for (const key of Object.keys(value ?? {})) {
			if (!allowed.includes(key)) {
				this.add(`${path}.${key}`, `is not a known field; the fields are ${allowed.join(', ')}`);
			}
		}
	}
}

/** Checks an address on the project's own server. */
function checkAddress(check, address, path) {
	if (typeof address !== 'string' || !/^\/(?!\/)/.test(address)) {
		check.add(path, 'must start with a single /, for example /contact');
	}
}

/** Checks a page address and the steps on that page, which may have more `fields` than usual. */
function checkPage(check, { path: address, steps, colorScheme }, path, fields = []) {
	checkAddress(check, address, `${path}.path`);

	if (colorScheme !== undefined && !['light', 'dark'].includes(colorScheme)) {
		check.add(`${path}.colorScheme`, 'must be light or dark');
	}

	check.list(steps, `${path}.steps`, 0, 12).forEach((step, index) => {
		const at = `${path}.steps[${index}]`;

		check.keys(step, at, ['action', 'selector', 'value', ...fields]);

		if (step.on !== undefined && !['mobile', 'desktop'].includes(step.on)) {
			check.add(`${at}.on`, 'must be mobile or desktop');
		}

		if (!ACTION_NAMES.includes(step.action)) {
			check.add(`${at}.action`, `must be one of ${ACTION_NAMES.join(', ')}`);

			return;
		}

		if (step.selector !== undefined || !WITHOUT_SELECTOR.includes(step.action)) {
			check.text(step.selector, `${at}.selector`, 200);
		}

		if (step.action === 'wait') {
			if (!(Number(step.value) > 0 && Number(step.value) <= MAX_WAIT_MS)) {
				check.add(`${at}.value`, `must be 1 to ${MAX_WAIT_MS} milliseconds`);
			}
		} else if (step.action === 'store') {
			if (check.text(step.value, `${at}.value`, MAX_STORED) && !/^[^=]+=/.test(step.value)) {
				check.add(`${at}.value`, 'must be key=value');
			}
		} else if (WITH_VALUE.includes(step.action)) {
			check.text(step.value, `${at}.value`, 500);
		}
	});
}

/** Checks a diagram's boxes and arrows. */
function checkGraph(check, graph, path) {
	const ids = new Set();

	check.list(graph?.nodes, `${path}.nodes`, 1, MAX_NODES).forEach((node, index) => {
		const at = `${path}.nodes[${index}]`;

		check.keys(node, at, ['id', 'label', 'detail', 'kind']);
		check.text(node.label, `${at}.label`, 48);

		if (node.detail) {
			check.text(node.detail, `${at}.detail`, 90);
		}

		if (check.text(node.id, `${at}.id`, 40) && ids.has(node.id)) {
			check.add(`${at}.id`, `"${node.id}" is used twice`);
		}

		if (!KINDS.includes(node.kind)) {
			check.add(`${at}.kind`, `must be one of ${KINDS.join(', ')}`);
		}

		ids.add(node.id);
	});
	check.list(graph?.edges, `${path}.edges`, 0, MAX_NODES * 2).forEach((edge, index) => {
		const at = `${path}.edges[${index}]`;

		check.keys(edge, at, ['from', 'to', 'label']);

		for (const end of ['from', 'to']) {
			if (!ids.has(edge[end])) {
				check.add(`${at}.${end}`, `"${edge[end]}" is not the id of a node`);
			}
		}

		if (edge.from === edge.to) {
			check.add(at, 'joins a node to itself');
		}

		if (edge.label) {
			check.text(edge.label, `${at}.label`, 32);
		}
	});
}

/** Returns every text in the data, at any depth, as it was written. */
function textsIn(value) {
	if (typeof value === 'string') {
		return [value];
	}

	return value && typeof value === 'object' ? Object.entries(value).flat().flatMap(textsIn) : [];
}

/** Returns whether a value names a place inside the repository. */
function isInside(path) {
	return typeof path === 'string' && !/^[/\\~]|(?:^|[/\\])\.\.(?:[/\\]|$)|^[a-z]:/i.test(path);
}

/** Checks a command that will run. */
function checkCommand(check, command, path) {
	if (
		check.text(command, path, MAX_COMMAND) &&
		[OUTWARD_COMMAND, DELETING_COMMAND].some((pattern) => pattern.test(command))
	) {
		check.add(path, 'may only install, build, serve or run the project on this computer');
	}
}

/** Checks one stop's file and lines against the commit they are from. */
async function checkStop(check, stop, path, { files, getFile }) {
	check.keys(stop, path, ['title', 'file', 'side', 'lines', 'note']);
	check.text(stop.title, `${path}.title`, 100);
	check.text(stop.note, `${path}.note`, 600);

	if (stop.side !== undefined && !['base', 'head'].includes(stop.side)) {
		check.add(`${path}.side`, 'must be head, or base for removed code');

		return;
	}

	if (!check.text(stop.file, `${path}.file`, 400)) {
		return;
	}

	if (!isInside(stop.file)) {
		check.add(`${path}.file`, 'must be a path inside the repository');

		return;
	}

	const side = stop.side ?? 'head';
	const content = await getFile(side, stop.file);

	if (content === null) {
		const removed = files.some((file) => file.path === stop.file && file.status === 'removed');

		check.add(
			`${path}.file`,
			`${stop.file} is not in the ${side} commit${removed && side === 'head' ? '; add "side": "base" for removed code' : ''}`,
		);

		return;
	}

	const [first, last] = Array.isArray(stop.lines) ? stop.lines : [];
	const count = lineCount(content);

	if (stop.lines?.length !== 2 || !Number.isInteger(first) || !Number.isInteger(last) || first < 1 || last < first) {
		check.add(`${path}.lines`, 'must be [first, last]');
	} else if (last > count) {
		check.add(`${path}.lines`, `ends at ${last}, but ${stop.file} has ${count} lines`);
	}
}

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

/** Checks the files that the data adds to a commit. */
function checkFiles(check, files = [], path, most) {
	check.list(files, path, 0, most).forEach((file, index) => {
		const at = `${path}[${index}]`;

		check.keys(file, at, ['path', 'text']);
		check.text(file.text, `${at}.text`, MAX_FILE_TEXT);

		if (check.text(file.path, `${at}.path`, 200) && !isInside(file.path)) {
			check.add(`${at}.path`, 'must be inside the repository');
		}
	});
}

/** The fields of each kind of scene, and what checks them. */
const SCENES = {
	text: {
		fields: ['text', 'note'],
		check: (check, scene, path) => {
			check.text(scene.text, `${path}.text`, MAX_CARD);

			if (scene.note) {
				check.text(scene.note, `${path}.note`, 200);
			}
		},
	},
	cli: {
		fields: ['command'],
		check: (check, scene, path) => checkCommand(check, scene.command, `${path}.command`),
	},
	ui: {
		fields: ['path', 'steps', 'colorScheme'],
		check: (check, scene, path) => {
			check.list(scene.steps, `${path}.steps`, 1, 12);
			checkPage(check, { ...scene, steps: scene.steps ?? [] }, path);
		},
	},
	file: {
		fields: ['file', 'steps'],
		check: (check, scene, path) => {
			if (check.text(scene.file, `${path}.file`, 300) && !isInside(scene.file)) {
				check.add(`${path}.file`, 'must be a path inside `app.dir`; let a command copy the file there');
			}

			checkPage(check, { path: '/', steps: scene.steps ?? [] }, path);
		},
	},
};

/** Returns whether every part of a command line only prints help or a version. */
function onlyHelps(command) {
	return String(command ?? '')
		.split(/&&|\|\||[;|\n]/)
		.filter((part) => part.trim())
		.every((part) => HELP_COMMAND.test(part));
}

/** Checks that a demo's scenes show the change at work, in an order that can play. */
function checkScenes(check, scenes, path) {
	const kinds = scenes.map(({ kind }) => kind);
	const working = scenes.filter(({ kind, command }) => kind !== 'text' && !(kind === 'cli' && onlyHelps(command)));

	if (scenes.length > 0 && working.length === 0) {
		check.add(
			path,
			'show no work: a card, help text or a version is not a demo. Run the change with ordinary or made-up input, and show what comes out',
		);
	}

	if (kinds.includes('file') && !kinds.slice(0, kinds.indexOf('file')).includes('cli')) {
		check.add(`${path}[${kinds.indexOf('file')}]`, 'needs an earlier `cli` scene that makes the file');
	}

	const pages = scenes.filter(({ kind, file }) => kind === 'file' && /\.html?$/i.test(file));
	const uses = pages
		.flatMap(({ file, steps }) => (Array.isArray(steps) ? steps : []).map((step) => ({ file, ...step })))
		.filter(({ action }) => USES.includes(action));

	if (pages.length > 0 && new Set(uses.map((use) => JSON.stringify(use))).size < FEWEST_USES) {
		check.add(
			path,
			`open a web page that a command made without using it. Use it with at least ${FEWEST_USES} different steps, such as ${USES.join(', ')}`,
		);
	}
}

const CHECKS = {
	'visual-diff': (check, data, path) => {
		check.keys(data, path, ['states']);

		check.list(data.states, `${path}.states`, 1, MAX_STATES).forEach((state, index) => {
			const at = `${path}.states[${index}]`;

			check.keys(state, at, ['title', 'summary', 'path', 'steps', 'colorScheme']);

			check.text(state.title, `${at}.title`, 90);
			check.text(state.summary, `${at}.summary`, 400);
			checkPage(check, state, at, ['on']);
		});
	},
	'code-tour': async (check, data, path, context) => {
		check.keys(data, path, ['summary', 'verify', 'flow', 'stops']);
		check.text(data.summary, `${path}.summary`, 500);

		const stops = check.list(data.stops, `${path}.stops`, 1, MAX_STOPS);

		await Promise.all(stops.map((stop, index) => checkStop(check, stop, `${path}.stops[${index}]`, context)));
		check.list(data.verify, `${path}.verify`, 0, 5).forEach((item, index) => {
			const at = `${path}.verify[${index}]`;

			check.keys(item, at, ['title', 'detail', 'stops']);
			check.text(item.title, `${at}.title`, 90);
			check.text(item.detail, `${at}.detail`, 400);

			for (const number of check.list(item.stops, `${at}.stops`, 1, MAX_STOPS)) {
				if (!Number.isInteger(number) || number < 1 || number > stops.length) {
					check.add(`${at}.stops`, `${JSON.stringify(number)} is not a stop; the first stop is 1`);
				}
			}
		});

		if (data.flow) {
			check.text(data.flow.title, `${path}.flow.title`, 90);
			checkGraph(check, data.flow, `${path}.flow`);
		}
	},
	architecture: (check, data, path) => {
		check.keys(data, path, ['title', 'summary', 'before', 'after']);
		check.text(data.title, `${path}.title`, 100);
		check.text(data.summary, `${path}.summary`, 500);

		for (const side of ['before', 'after']) {
			checkGraph(check, data[side], `${path}.${side}`);
			check
				.list(data[side]?.points, `${path}.${side}.points`, 0, 5)
				.forEach((point, index) => check.text(point, `${path}.${side}.points[${index}]`, 200));
		}
	},
	performance: async (check, data, path, { getFile }) => {
		check.keys(data, path, ['note', 'files', 'page', 'timing']);

		if (check.text(data.note, `${path}.note`, 400) && MEASURED_VALUE.test(data.note)) {
			check.add(`${path}.note`, 'must not state a measured value; the script measures and adds every number');
		}

		checkFiles(check, data.files, `${path}.files`, 2);

		for (const [index, timing] of check.list(data.timing ?? [], `${path}.timing`, 0, MAX_TIMINGS).entries()) {
			const at = `${path}.timing[${index}]`;

			const said =
				timing.request === undefined
					? ['calls', 'input', 'perRun', 'leavesOut']
					: ['calls', 'input', 'leavesOut'];

			check.keys(timing, at, ['name', 'command', 'request', 'inputFiles', ...said]);
			await checkMethod(check, timing, at, said, getFile);
			check.text(timing.name, `${at}.name`, 60);

			if (timing.command !== undefined && timing.request !== undefined) {
				check.add(at, 'has both a command and a request; give one of them');
			} else if (timing.request === undefined) {
				checkCommand(check, timing.command, `${at}.command`);
			} else {
				checkAddress(check, timing.request, `${at}.request`);
			}
		}

		if (data.page !== undefined) {
			check.keys(data.page, `${path}.page`, ['path', 'steps', 'input', 'inputFiles', 'leavesOut']);
			await checkMethod(check, data.page, `${path}.page`, ['input', 'leavesOut'], getFile);
			checkPage(check, { ...data.page, steps: data.page?.steps ?? [] }, `${path}.page`);
		}
	},
	demo: (check, data, path) => {
		check.keys(data, path, ['title', 'summary', 'files', 'scenes', 'compare']);
		check.text(data.title, `${path}.title`, 90);
		check.text(data.summary, `${path}.summary`, 400);
		checkFiles(check, data.files, `${path}.files`, 3);

		const scenes = check.list(data.scenes, `${path}.scenes`, 1, MAX_SCENES);

		scenes.forEach((scene, index) => {
			const at = `${path}.scenes[${index}]`;

			check.text(scene.title, `${at}.title`, 90);

			if (Object.hasOwn(SCENES, scene.kind)) {
				check.keys(scene, at, ['kind', 'title', ...SCENES[scene.kind].fields]);
				SCENES[scene.kind].check(check, scene, at);
			} else {
				check.add(`${at}.kind`, `must be one of ${Object.keys(SCENES).join(', ')}`);
			}
		});
		checkScenes(check, scenes, `${path}.scenes`);

		if (data.compare !== undefined && typeof data.compare !== 'boolean') {
			check.add(`${path}.compare`, 'must be true or false');
		} else if (data.compare && !(scenes.length === 1 && ['ui', 'cli'].includes(scenes[0].kind))) {
			check.add(`${path}.compare`, 'needs exactly one scene, of the kind ui or cli');
		}
	},
};

/** Checks a replacement for the detected way to run the application. */
function checkApp(check, app) {
	const fields = ['kind', 'dir', 'installDir', 'install', 'build', 'start', 'outputDir', 'path', 'env'];

	check.keys(app, 'app', fields);

	if (app.kind !== undefined && !['node', 'static'].includes(app.kind)) {
		check.add('app.kind', 'must be node for a project with commands, or static for plain files');
	}

	for (const field of ['dir', 'installDir', 'outputDir']) {
		if (app[field] && !isInside(app[field])) {
			check.add(`app.${field}`, 'must be a folder inside the repository');
		}
	}

	for (const field of ['install', 'build', 'start']) {
		if (app[field]) {
			checkCommand(check, app[field], `app.${field}`);
		}
	}

	if (Object.values(app.env ?? {}).some((value) => typeof value !== 'string')) {
		check.add('app.env', 'must hold only text values');
	}
}

/**
 * Checks the data file.
 *
 * @param {any} data The parsed file.
 * @param {object} context
 * @param {string[]} context.applies Artifacts that need a form or a reason to skip.
 * @param {string[]} context.ruledOut Artifacts that the user does not want.
 * @param {import('./github.mjs').ChangedFile[]} context.files The changed files.
 * @param {(side: string, path: string) => Promise<string | null>} context.getFile Reads a file of a commit.
 * @returns {Promise<string[]>} Every problem, each starting with the path of the value; empty when the data is usable.
 */
export async function validateData(data, context) {
	const check = new Checker();

	if (!data || typeof data !== 'object' || Array.isArray(data)) {
		return ['the file must hold one JSON object'];
	}

	check.keys(data, 'data', ['madeWith', 'app', ...ARTIFACTS]);
	checkMadeWith(check, data.madeWith);

	if (data.app) {
		checkApp(check, data.app);
	}

	for (const name of ARTIFACTS) {
		const form = data[name];

		if (form && context.ruledOut.includes(name)) {
			check.add(name, 'was ruled out by the user; leave it out');
		} else if (!form) {
			if (context.applies.includes(name)) {
				check.add(name, 'is missing; fill in its form, or write {"skip": "the reason"}');
			}
		} else if (typeof form !== 'object' || Array.isArray(form)) {
			check.add(name, 'must be its form, or {"skip": "the reason"}');
		} else if ('skip' in form) {
			check.text(form.skip, `${name}.skip`, 200);
		} else {
			await CHECKS[name](check, form, name, context);
		}
	}

	for (const problem of new Set(textsIn(data).flatMap(privateValueProblems))) {
		check.add('data', `${problem}; describe it without showing it`);
	}

	return check.problems;
}
