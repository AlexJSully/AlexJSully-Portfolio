// Judges one tool call of the agent in a session that uses this skill: refuses it, has the user asked, or leaves it to the
// host.
import { readCommandLine } from '../pull-request/forms/command-line.mjs';
import { RISKS, risksInText, risksOf } from '../pull-request/risky-command.mjs';

/** The file that a command of this skill runs. */
const SCRIPT = 'create-pr-artifacts.mjs';

/** Programs that run it. */
const RUNS_SCRIPT = ['node', 'nodejs', 'bun', 'deno'];

/** Names of tools that control the desktop or another program. */
const DESKTOP =
	/(?:^|_)computer(?:_use)?(?:_|$)|desktop_(?:control|automation|use)|apple_?script|osascript|automator|peekaboo|pyautogui|nut_js|windows_mcp/;

/** Names of tools that use the browser of the user, with what they are signed in to. */
const OWN_BROWSER =
	/browser_use|browser_login|(?:claude|control)(?:_in)?_chrome|chrome_(?:extension|control)|browsermcp/;

/** Names of tools that use any browser. */
const BROWSER =
	/browser|playwright|puppeteer|selenium|webdriver|chrom(?:e|ium)|devtools|(?:open|read|navigate|screenshot|type_in)_page|(?:click|hover|drag)_element/;

/** Names of tools for Git or GitHub, with the words of those that read and of those that change something. */
const GIT = /(?:^|_)git(?:hub|lab|kraken)?(?:_|$)/;
const READS = /(?:^|_)(?:get|list|search|read|view|show|find|status|log|diff|blame|checks?)(?:_|$)/;
const CHANGES =
	/(?:^|_)(?:accept|add|apply|approve|archive|assign|cancel|checkout|cherry_pick|clean|close|create|delete|disable|dismiss|edit|enable|fetch|fork|lock|mark|merge(?!_(?:base|conflicts?|requests?)(?:_|$))|move|post|publish|push|rebase|remove|rename|reopen|replace|reply|rerun|reset|resolve|restore|revert|send|set|stash|submit|switch|sync|transfer|trigger|unlock|update|upload|write)(?:_|$)/;

/** Arguments that hold a command line, and those that hold an address. */
const COMMAND_KEYS = ['command', 'command_line', 'commandLine', 'cmd'];
const ADDRESS_KEY = /^(?:url|uri|href|address|link)s?$/i;

/** An address inside a longer text, such as code. */
const ADDRESS = /\b[a-z][\w+.-]*:\/\/[^\s"'`<>\\)]+/gi;

const ATTACHES = /--remote-debugging-|connect_?over_?cdp|\b(?:chrome|edge|about):\/\/inspect/i;

/** What stands before code that is written into a command. */
const HOLDS_CODE = /<<|\s-(?:e|c|p|pe|r|-eval|-print)\b/;

/** Kinds of risk that are refused. The user can still run such a command themselves. */
const NEVER = ['window', 'debugging'];

const deny = (what) => ({
	decision: 'deny',
	reason: `create-pr-artifacts refuses this for the rest of this session: ${what}. Reach GitHub only with \`gh\`, and read \`gh <command> --help\` for what it can do. If there is no other way, stop and tell the user what to do by hand.`,
});
const ask = (what) => ({ decision: 'ask', reason: `create-pr-artifacts asks you first: ${what}.` });

/** Writes the name of a tool in small letters, with one underscore between its words. */
const nameWords = (name) =>
	name
		.replace(/([a-z\d])([A-Z])/g, '$1_$2')
		.replace(/[^A-Za-z\d]+/g, '_')
		.toLowerCase();

/** Returns every text in the arguments, with the name of the argument that holds it. */
function textsIn(value, key = '') {
	if (typeof value === 'string') {
		return [{ key, text: value }];
	}

	if (value === null || typeof value !== 'object') {
		return [];
	}

	return Object.entries(value).flatMap(([name, held]) => textsIn(held, Array.isArray(value) ? key : name));
}

/** Returns whether an address is a page that this computer serves. */
function isLocal(address) {
	if (address === 'about:blank') {
		return true;
	}

	const whole = /^[a-z][\w+.-]*:\/\//i.test(address) ? address : `http://${address.replace(/^\/\//, '')}`;

	if (!URL.canParse(whole)) {
		return false;
	}

	const { protocol, hostname } = new URL(whole);

	return (
		/^(?:https?|wss?):$/.test(protocol) &&
		/^(?:localhost|.+\.localhost|127(?:\.\d+){3}|0\.0\.0\.0|\[::1\])$/.test(hostname)
	);
}

/** Judges a tool that uses a browser by the addresses that it is given. */
function judgeBrowser(texts) {
	const addresses = texts.flatMap(({ key, text }) =>
		ADDRESS_KEY.test(key) ? [text.trim()] : (text.match(ADDRESS) ?? []),
	);

	return addresses.every(isLocal)
		? ask('it uses a browser on a page of this computer, which can open a window')
		: deny('it opens a page that is not on this computer in a browser, where the user may be signed in');
}

/** Returns the command line of a call, or `null` when it has none. */
function commandOf(input) {
	const command = COMMAND_KEYS.map((key) => input?.[key]).find((value) => value !== undefined);

	return Array.isArray(command) ? command.join(' ') : (command ?? null);
}

/** Returns the words after this skill's script, for each time that a command line runs it. */
function callsOfSkill(line) {
	const runs = readCommandLine(line)
		.flatMap(({ programs }) => programs)
		.filter(({ name }) => name === SCRIPT || RUNS_SCRIPT.includes(name));

	return runs
		.map(({ name, words }) => (name === SCRIPT ? ['', ...words] : wordsFromScript(words)))
		.filter(({ length }) => length > 0)
		.map(([, ...words]) => words);
}

/** Returns the words from this skill's script on, or none. */
function wordsFromScript(words) {
	const at = words.findIndex((word) => word.split(/[/\\]/).at(-1) === SCRIPT);

	return at === -1 ? [] : words.slice(at);
}

/** Says what a command of this skill does that needs the user's yes, or returns an empty text. */
function agreementFor([command, ...words]) {
	if (['publish', 'attach'].includes(command) && words.includes('--yes')) {
		return 'it changes the pull request on GitHub';
	}

	return command === 'prepare' && words.some((word) => /^--(?:trust|allow)-/.test(word))
		? 'it lets the code of the project do what its options name'
		: '';
}

/** Judges a command line. */
function judgeCommand(line) {
	const risks = [...new Set([...risksOf(line), ...(HOLDS_CODE.test(line) ? risksInText('code.js', line) : [])])];
	const never = risks.find((risk) => NEVER.includes(risk));

	if (never) {
		return deny(`it ${RISKS[never]}`);
	}

	const reasons = [
		...callsOfSkill(line).map(agreementFor).filter(Boolean),
		...risks.map((risk) => `it ${RISKS[risk]}`),
	];

	return reasons.length > 0 ? ask(reasons.join(', and ')) : null;
}

/**
 * One tool call of the agent.
 *
 * @typedef {object} ToolCall
 * @property {string} name The name of the tool.
 * @property {unknown} input Its arguments.
 */

/**
 * Judges one tool call.
 *
 * @param {ToolCall} call The call.
 * @returns {{ decision: 'deny' | 'ask', reason: string } | null} The answer for the host, or `null` to leave it to the host.
 */
export function judgeCall({ name, input }) {
	const words = nameWords(name);
	const line = commandOf(input);

	if (!words || input === null || typeof input !== 'object' || (line !== null && typeof line !== 'string')) {
		return ask('it cannot read this call, so it cannot tell what it does');
	}

	if (DESKTOP.test(words)) {
		return deny('it controls the desktop or another program');
	}

	const texts = textsIn(input);

	if (OWN_BROWSER.test(words) || (BROWSER.test(words) && texts.some(({ text }) => ATTACHES.test(text)))) {
		return deny('it uses the browser of the user');
	}

	if (BROWSER.test(words)) {
		return judgeBrowser(texts);
	}

	if (line !== null) {
		return judgeCommand(line);
	}

	return GIT.test(words) && (!READS.test(words) || CHANGES.test(words)) ? ask('it can change Git or GitHub') : null;
}

/**
 * Returns whether a call runs the script of this skill, from which on its session is guarded.
 *
 * @param {ToolCall} call The call.
 * @returns {boolean} Whether it does.
 */
export function startsSkill({ input }) {
	const line = commandOf(input);

	return typeof line === 'string' && callsOfSkill(line).length > 0;
}
