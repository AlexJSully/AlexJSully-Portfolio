// Collects the mistakes of a data file, and holds the checks that several forms share.
import { ACTION_NAMES, STEP_TIMEOUT_MS } from '../../browser/capture.mjs';
import { OUTWARD_COMMAND } from '../../core/guard.mjs';
import { lineCount } from '../excerpts.mjs';

/** The longest `wait` step, the most characters of a `store` value and of a command, and the most steps in one list. */
const MAX_WAIT_MS = 5000;
const MAX_STORED = 4000;
const MAX_COMMAND = 300;
const MAX_STEPS = 12;

/** The most characters of a file that the data adds. */
export const MAX_FILE_TEXT = 6000;

/** Actions that can do without a selector, and actions that need a value. */
const WITHOUT_SELECTOR = ['type', 'press', 'wait', 'store'];
const WITH_VALUE = ['fill', 'type', 'select', 'press', 'drag', 'wait', 'store'];

/** A name that a shell can set, because a page prints it in a command for the reader to run. */
const VARIABLE_NAME = /^[A-Za-z_]\w*$/;

/** A command that deletes, which a command of the data file has no need for. */
const DELETING_COMMAND = /\brm\s+-/i;

/** What the steps of a page may hold. Printed for every form that has some. */
export const STEP_RULES = [
	`Steps, up to ${MAX_STEPS}: click, doubleClick, rightClick, hover, focus, scrollTo and waitFor take a selector. fill and select take a selector and a value. type takes only a value, and types it where the cursor is, for an editor that is no form field. press takes a key as its value, such as "Tab" or "ControlOrMeta+s", and a selector only to focus an element first. drag takes a selector and, as its value, the points to pass inside that element, from left and from top, such as "50% > 10% > 90%" for a slider or "20%,30% > 70%,60%" for a canvas. With one point it starts at the thumb of a slider or at the centre of the element, and with a selector as its value it drops the element there. wait takes up to ${MAX_WAIT_MS} milliseconds as its value. store takes \`key=value\` of up to ${MAX_STORED} characters, puts it in local storage, and loads the page again. A banner that a cookie remembers needs a click instead. Any other step gives up after ${STEP_TIMEOUT_MS / 1000} seconds.`,
	'A selector reaches into a frame with ` >> frame >> ` after the selector of that frame, as in `iframe.panel >> frame >> role=button[name="Run"]`.',
	'Steps run on both commits, so use selectors that both have. First dismiss a banner or dialog that covers the target. To show keyboard focus on an element: focus it, press Shift+Tab, then press Tab.',
];

/** What a command may be. Printed for every form that has one. */
export const COMMAND_RULE = `A command has up to ${MAX_COMMAND} characters, and may only install, build, serve or run the project on this computer.`;

/** Collects problems, each with the path of the value it is about. */
export class Checker {
	problems = [];

	/**
	 * Adds a problem.
	 *
	 * @param {string} path Path of the value.
	 * @param {string} message What is wrong with it.
	 */
	add(path, message) {
		this.problems.push(`${path}: ${message}`);
	}

	/**
	 * Checks a text.
	 *
	 * @param {unknown} value The value.
	 * @param {string} path Its path.
	 * @param {number} max The most characters.
	 * @returns {boolean} Whether it is usable.
	 */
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

	/**
	 * Checks a list.
	 *
	 * @param {unknown} value The value.
	 * @param {string} path Its path.
	 * @param {number} min The fewest items.
	 * @param {number} max The most items.
	 * @returns {any[]} Its items, or an empty list.
	 */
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

	/**
	 * Checks that an object has no key a form does not have, which catches a misspelled one.
	 *
	 * @param {object | null | undefined} value The object.
	 * @param {string} path Its path.
	 * @param {string[]} allowed The keys of the form.
	 */
	keys(value, path, allowed) {
		for (const key of Object.keys(value ?? {})) {
			if (!allowed.includes(key)) {
				this.add(`${path}.${key}`, `is not a known field; the fields are ${allowed.join(', ')}`);
			}
		}
	}
}

/**
 * Returns a value that is a list, or an empty list in place of any other.
 *
 * @param {unknown} value The value.
 * @returns {any[]} The list.
 */
export const listOf = (value) => (Array.isArray(value) ? value : []);

/**
 * Returns whether a value names a place inside the repository.
 *
 * @param {unknown} path The value.
 * @returns {boolean} Whether it does.
 */
export function isInside(path) {
	return typeof path === 'string' && !/^[/\\~]|(?:^|[/\\])\.\.(?:[/\\]|$)|^[a-z]:/i.test(path);
}

/**
 * Checks an address on the project's own server.
 *
 * @param {Checker} check Collects the problems.
 * @param {unknown} address The address.
 * @param {string} path Its path in the data.
 */
export function checkAddress(check, address, path) {
	if (typeof address !== 'string' || !/^\/(?!\/)/.test(address)) {
		check.add(path, 'must start with a single /, for example /contact');
	}
}

/**
 * Checks a page address and the steps on that page.
 *
 * @param {Checker} check Collects the problems.
 * @param {{ path: string, steps: object[], colorScheme?: string }} page The page.
 * @param {string} path Its path in the data.
 * @param {string[]} [fields] Fields that a step may have beside the usual ones.
 */
export function checkPage(check, { path: address, steps, colorScheme }, path, fields = []) {
	checkAddress(check, address, `${path}.path`);

	if (colorScheme !== undefined && !['light', 'dark'].includes(colorScheme)) {
		check.add(`${path}.colorScheme`, 'must be light or dark');
	}

	check.list(steps, `${path}.steps`, 0, MAX_STEPS).forEach((step, index) => {
		const at = `${path}.steps[${index}]`;

		check.keys(step, at, ['action', 'selector', 'value', ...fields]);

		if (step.on !== undefined && !['mobile', 'desktop'].includes(step.on)) {
			check.add(`${at}.on`, 'must be mobile or desktop');
		}

		if (ACTION_NAMES.includes(step.action)) {
			checkStep(check, step, at);
		} else {
			check.add(`${at}.action`, `must be one of ${ACTION_NAMES.join(', ')}`);
		}
	});
}

/** Checks what a step of a known action needs. */
function checkStep(check, { action, selector, value }, at) {
	if (action === 'type' && selector !== undefined) {
		check.add(
			`${at}.selector`,
			'is not used by type, which types where the cursor is; click or focus the element first',
		);
	} else if (selector !== undefined || !WITHOUT_SELECTOR.includes(action)) {
		check.text(selector, `${at}.selector`, 200);
	}

	if (action === 'wait') {
		if (!(Number(value) > 0 && Number(value) <= MAX_WAIT_MS)) {
			check.add(`${at}.value`, `must be 1 to ${MAX_WAIT_MS} milliseconds`);
		}
	} else if (action === 'store') {
		if (check.text(value, `${at}.value`, MAX_STORED) && !/^[^=]+=/.test(value)) {
			check.add(`${at}.value`, 'must be key=value');
		}
	} else if (WITH_VALUE.includes(action)) {
		check.text(value, `${at}.value`, 500);
	}
}

/**
 * Checks a command that will run.
 *
 * @param {Checker} check Collects the problems.
 * @param {unknown} command The command.
 * @param {string} path Its path in the data.
 */
export function checkCommand(check, command, path) {
	if (
		check.text(command, path, MAX_COMMAND) &&
		[OUTWARD_COMMAND, DELETING_COMMAND].some((pattern) => pattern.test(command))
	) {
		check.add(path, 'may only install, build, serve or run the project on this computer');
	}
}

/**
 * Checks environment variables.
 *
 * @param {Checker} check Collects the problems.
 * @param {Record<string, unknown> | undefined} env The variables.
 * @param {string} path Their path in the data.
 */
export function checkEnv(check, env, path) {
	if (!Object.keys(env ?? {}).every((name) => VARIABLE_NAME.test(name))) {
		check.add(path, 'must name each variable with letters, digits and underscores, and not start with a digit');
	}

	if (Object.values(env ?? {}).some((value) => typeof value !== 'string')) {
		check.add(path, 'must hold only text values');
	}
}

/**
 * Checks the files that the data adds to a commit.
 *
 * @param {Checker} check Collects the problems.
 * @param {{ path: string, text: string }[] | undefined} files The files.
 * @param {string} path Their path in the data.
 * @param {number} most The most files.
 */
export function checkAddedFiles(check, files = [], path, most) {
	check.list(files, path, 0, most).forEach((file, index) => {
		const at = `${path}[${index}]`;

		check.keys(file, at, ['path', 'text']);
		check.text(file.text, `${at}.text`, MAX_FILE_TEXT);

		if (check.text(file.path, `${at}.path`, 200) && !isInside(file.path)) {
			check.add(`${at}.path`, 'must be inside the repository');
		}
	});
}

/**
 * What the checks know about the pull request.
 *
 * @typedef {object} Context
 * @property {import('../github.mjs').ChangedFile[]} files The changed files.
 * @property {(side: string, path: string) => Promise<string | null>} getFile Reads a file of a commit.
 * @property {unknown[]} behaviours The ids of the behaviours that the pull request changes.
 */

/**
 * Checks a place in the code against the commit it is from.
 *
 * @param {Checker} check Collects the problems.
 * @param {{ file: unknown, side: 'base' | 'head', lines?: unknown }} place The file, the commit, and the first and last
 *     line.
 * @param {{ file: string, lines: string, removed: string, wholeFile?: boolean }} at Paths of the file and of the lines in
 *     the data, what to do when head removes the file, and whether it means the whole file.
 * @param {Context} context The pull request.
 */
export async function checkPlace(check, { file, side, lines }, at, { files, getFile }) {
	if (!check.text(file, at.file, 400)) {
		return;
	}

	if (!isInside(file)) {
		check.add(at.file, 'must be a path inside the repository');

		return;
	}

	const content = await getFile(side, file);

	if (content === null) {
		const removed = files.some(({ path, status }) => path === file && status === 'removed');

		check.add(
			at.file,
			`${file} is not in the ${side} commit${removed && side === 'head' ? `; ${at.removed}` : ''}`,
		);

		return;
	}

	if (at.wholeFile) {
		return;
	}

	const [first, last] = Array.isArray(lines) ? lines : [];
	const count = lineCount(content);

	if (lines?.length !== 2 || !Number.isInteger(first) || !Number.isInteger(last) || first < 1 || last < first) {
		check.add(at.lines, 'must be [first, last]');
	} else if (last > count) {
		check.add(at.lines, `ends at ${last}, but ${file} has ${count} lines`);
	}
}
