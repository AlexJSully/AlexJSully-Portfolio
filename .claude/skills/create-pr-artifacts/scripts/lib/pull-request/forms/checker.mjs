// Collects the mistakes of a data file, and holds the checks that several forms share.
import { ACTION_NAMES, POINTING_ACTIONS } from '../../browser/capture.mjs';
import { OUTWARD_COMMAND } from '../../core/text/guard.mjs';
import { RUN, partsOf, withoutMarkers } from '../../core/text/markers.mjs';
import { lineCount } from '../excerpts.mjs';
import { RISKS, risksInText, risksOf } from '../risky-command.mjs';
import { findClaim } from './claims.mjs';

/** The longest `wait` step, the most characters of a `store` value and of a command, and the most steps in one list. */
const MAX_WAIT_MS = 5000;
const MAX_STORED = 4000;
const MAX_COMMAND = 300;
const MAX_STEPS = 12;

/** The most characters of a file that the data adds. */
export const MAX_FILE_TEXT = 6000;

/** Actions that can do without a selector, and actions that need a value. */
const WITHOUT_SELECTOR = ['type', 'press', 'wait', 'store'];
const WITH_VALUE = ['fill', 'type', 'select', 'press', 'drag', 'wait', 'hold', 'store'];

/** A selector that only a name looks like. `a` is left out, because `a svg` is a selector as well. */
const LIKE_A_NAME = /^(?:the|an|one|its) [\p{L}\d]/iu;

/** A name that a shell can set, because a page prints it in a command for the reader to run. */
const VARIABLE_NAME = /^[A-Za-z_]\w*$/;

/** A command that deletes, which a command of the data file has no need for. */
const DELETING_COMMAND = /\brm\s+-/i;

/** What the steps of a page may hold. Printed for every form that has some. */
export const STEP_RULES = [
	`Steps, up to ${MAX_STEPS}. click, doubleClick, rightClick, hover, hold, focus, scrollTo, waitFor, fill and select take a selector; hold also takes milliseconds as its value, and fill and select the text. type takes only a value, and types it where the cursor is. press takes a key, such as "ControlOrMeta+s", and a selector only to focus an element first. drag takes a selector and, as its value, points inside it from left and from top, such as "50% > 10% > 90%" for a slider or "20%,30% > 70%,60%", or the selector of the element to drop on. With one point it starts at the thumb or the centre. wait takes up to ${MAX_WAIT_MS} milliseconds. store takes \`key=value\`, puts it in local storage and loads the page again. A dialog of the browser, such as \`confirm\`, is accepted by itself.`,
	'A selector reaches into a frame with ` >> frame >> ` after the selector of that frame, as in `iframe.panel >> frame >> role=button[name="Run"]`.',
	'Prefer selectors by role and name, such as `role=button[name="Menu"]`, that both commits have, and first dismiss a banner or dialog that covers the target, by a click when a cookie remembers it. To show keyboard focus: focus the element, press Shift+Tab, then Tab.',
];

/** What a command may be. Printed for every form that has one. */
export const COMMAND_RULE = `A command has up to ${MAX_COMMAND} characters, and may only install, build, serve or run the project on this computer.`;

/**
 * What stands beside a statement on the page, or what it describes, which can prove it.
 *
 * @typedef {{ file: string, side: 'base' | 'head', lines: [number, number] } | { patch: string } | { form: unknown, name?: string } | { known: string }} Beside
 */

/**
 * A text that a page prints as a fact.
 *
 * @typedef {object} Statement
 * @property {string} path Its path in the data.
 * @property {string} text The text, with the marks of its sources.
 * @property {Beside[]} beside What stands beside it: lines of a commit, the changes of a file, a part of the data that says
 *     what ran, or what the page says about it where it needs no source.
 * @property {string} [about] The title that it stands under.
 */

/** Collects problems, each with the path of the value it is about, and the texts that have to be proved. */
export class Checker {
	/** What is wrong, each with the path of the value in the data. @type {string[]} */
	problems = [];

	/** The texts that a page prints as facts. @type {Statement[]} */
	statements = [];

	/** The titles and the labels, each with its path. @type {{ path: string, text: string }[]} */
	labels = [];

	/**
	 * @param {Set<string>} [known] The numbers in the changed code, which a text may name.
	 */
	constructor(known = new Set()) {
		this.known = known;
	}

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
	 * Adds what another one collected.
	 *
	 * @param {Checker} other The other one.
	 */
	merge({ problems, statements, labels }) {
		this.problems.push(...problems);
		this.statements.push(...statements);
		this.labels.push(...labels);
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
			this.add(path, Array.isArray(value) ? 'must be one text, and not a list' : 'needs text');
		} else if (value.length > max) {
			this.add(path, `is ${value.length} characters, and the limit is ${max}`);
		} else {
			return true;
		}

		return false;
	}

	/**
	 * Checks a title or a label, which may state no measured value and carries no source.
	 *
	 * @param {unknown} value The value.
	 * @param {string} path Its path.
	 * @param {number} max The most characters.
	 * @returns {boolean} Whether it is usable.
	 */
	prose(value, path, max) {
		if (!this.words(value, path, max)) {
			return false;
		}

		if (withoutMarkers(value) !== value) {
			this.add(path, 'is a title or a label, which carries no source; put the mark into the text about it');

			return false;
		}

		this.address(value, path);

		this.labels.push({ path, text: value });

		return true;
	}

	/**
	 * Checks a text that a page prints as a fact. Unless something beside it proves it, it has to end with a mark such as
	 * `[^retry]`, whose source `proofs.mjs` checks.
	 *
	 * @param {unknown} value The value.
	 * @param {string} path Its path.
	 * @param {number} max The most characters, without the marks.
	 * @param {{ beside?: Beside[], about?: string, needsSource?: boolean }} [proof] What can prove it, the title that it
	 *     stands under, and whether it needs a source though something stands beside it.
	 * @returns {boolean} Whether it is usable.
	 */
	statement(value, path, max, { beside = [], about, needsSource = false } = {}) {
		if (!this.words(typeof value === 'string' ? withoutMarkers(value) : value, path, max)) {
			return false;
		}

		const { ids } = partsOf(value).at(-1);
		// What a run recorded shows what happened, and never why it is right.
		const isUnproved = needsSource ? ids.every((id) => id === RUN) : beside.length === 0 && ids.length === 0;

		if (isUnproved) {
			this.add(
				path,
				'ends without a source. Name one in `sources`, and put its mark, such as [^retry], after the sentence that it proves',
			);

			return false;
		}

		this.address(value, path);
		this.statements.push({ path, text: value, beside, about });

		return true;
	}

	/** Checks that a text holds no address, which a reader cannot tell from an invented one. */
	address(value, path) {
		if (/https?:\/\//i.test(value.replace(/`[^`]*`/g, ''))) {
			this.add(path, 'holds an address; describe it in `sources` as a `link`, and put its mark here');
		}
	}

	/** Checks the length of a text, and that it states no measured value. */
	words(value, path, max) {
		if (!this.text(value, path, max)) {
			return false;
		}

		const claim = findClaim(value, this.known);

		if (claim) {
			this.add(
				path,
				claim.isCompared
					? `says "${claim.words}", and only a script may compare figures; say in words what changes`
					: `says "${claim.words}", which the changed code does not hold; name an amount only when that code sets it, and else say it in words, such as "a file above the limit"`,
			);
		}

		return !claim;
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
	list(value, path, min, max = Infinity) {
		if (!Array.isArray(value)) {
			this.add(path, 'must be a list');

			return [];
		}

		if (value.length < min || value.length > max) {
			this.add(
				path,
				`has ${value.length} items, and ${max === Infinity ? `at least ${min} is needed` : `${min} to ${max} are allowed`}`,
			);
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

/** The commit that each side of a comparison shows. */
export const COMMIT_OF = { before: 'base', after: 'head' };

/**
 * Returns the command that a commit runs.
 *
 * @param {string | { before: string, after: string }} command A command, or one for each commit.
 * @param {'base' | 'head'} side The commit.
 * @returns {string} The command.
 */
export const commandOn = (command, side) =>
	typeof command === 'string' ? command : command[side === 'base' ? 'before' : 'after'];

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
 * @param {{ fields?: string[], things?: string[] }} [options] Fields that a step may have beside the usual ones, and the
 *     names of the things of the scene.
 */
export function checkPage(check, { path: address, steps, colorScheme }, path, { fields = [], things = [] } = {}) {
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
			checkThings(check, step, at, things);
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

	if (action === 'wait' || action === 'hold') {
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

/** Checks the names of things in a step. */
function checkThings(check, { action, selector, value }, at, things) {
	const known = things.length > 0 ? things.join(', ') : 'none';
	const isNamed = things.includes(selector);

	if (!isNamed && LIKE_A_NAME.test(selector ?? '')) {
		check.add(`${at}.selector`, `"${selector}" is not one of the \`things\` of \`scene\`, which are: ${known}`);
	} else if (isNamed && !POINTING_ACTIONS.includes(action)) {
		check.add(
			`${at}.action`,
			`works on an element, and "${selector}" is a place; use ${POINTING_ACTIONS.join(', ')}`,
		);
	}

	if (action === 'drag' && (isNamed || LIKE_A_NAME.test(value ?? ''))) {
		for (const name of String(value).split(/\s*>\s*/)) {
			if (!things.includes(name)) {
				check.add(`${at}.value`, `"${name}" is not one of the \`things\` of \`scene\`, which are: ${known}`);
			}
		}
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
	if (!check.text(command, path, MAX_COMMAND)) {
		return;
	}

	const risks = risksOf(command).map((risk) => RISKS[risk]);

	if (risks.length > 0 || [OUTWARD_COMMAND, DELETING_COMMAND].some((pattern) => pattern.test(command))) {
		check.add(
			path,
			`may only install, build, serve or run the project on this computer${risks.length > 0 ? `, and it ${risks.join(', and ')}` : ''}`,
		);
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

		const isText = check.text(file.text, `${at}.text`, MAX_FILE_TEXT);
		const risks = isText ? risksInText(String(file.path), file.text).map((risk) => RISKS[risk]) : [];

		if (check.text(file.path, `${at}.path`, 200) && !isInside(file.path)) {
			check.add(`${at}.path`, 'must be inside the repository');
		} else if (risks.length > 0) {
			check.add(`${at}.text`, `is code that ${risks.join(', and ')}, which no file of a run may do`);
		}
	});
}

/**
 * What the checks know about the pull request.
 *
 * @typedef {object} Context
 * @property {import('../github.mjs').ChangedFile[]} files The changed files.
 * @property {(side: string, path: string) => Promise<string | null>} getFile Reads a file of a commit.
 * @property {unknown[]} [behaviours] The ids of the behaviours that the pull request changes.
 * @property {string[]} [things] The names of the things of the scene.
 * @property {string[]} [publicChanges] What the pull request changes that others call, set or read.
 * @property {boolean} [hasScene] Whether the data has a scene.
 * @property {{ form: object }[]} [setup] The settings that prepare the scene.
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
