// Keeps private values out of everything a run shows or publishes, and checks that a page will
// display inside GitHub's sandboxed frame.
import { realpathSync } from 'node:fs';
import { homedir, hostname, networkInterfaces } from 'node:os';
import { basename } from 'node:path';
import { decodeEntities } from './entities.mjs';

/** The most bytes of a page that GitHub takes, which is 1 MiB. It answers "body exceeds the size limit" to one more. */
export const MAX_HTML_BYTES = 1_048_576;

/** What replaces a private value in text. */
export const REDACTED = '[REDACTED]';

/** What can stand between two lines of a key: a break, and the marks of a diff, a quote, a comment, a list or a string. */
const KEY_BREAK = String.raw`(?:\s|\\[nr]|[-+>#*|"'\`,/]|\d+(?=[-+: |]))+`;

/** A private key, or the start of one that is cut off, which has a line of the key after its first line. */
const PRIVATE_KEY = new RegExp(
	String.raw`-----BEGIN [A-Z ]*PRIVATE KEY-----(?:[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----|${KEY_BREAK}(?:Proc-Type:|[A-Za-z0-9+/=]{20}|[A-Za-z0-9+/=]+(?:[\r\n\\"'\`]|$))[\s\S]*$)`,
	'g',
);

/** Credential shapes that identify themselves by a fixed prefix or structure. */
const CREDENTIALS = [
	['a GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g],
	['an AWS access key', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g],
	['a Google API key', /\bAIza[A-Za-z0-9_-]{35}/g],
	['a Slack token', /\bxox[abeoprs]-[A-Za-z0-9-]{10,}/g],
	['a Stripe key', /\b[rs]k_(?:live|test)_[A-Za-z0-9]{16,}\b/g],
	// A class of a style sheet can start the same way, and has no digit.
	['an API key', /\bsk-(?=[\w-]{0,200}\d)(?:[a-z]+-)*[A-Za-z0-9_-]{20,}/g],
	['an npm token', /\bnpm_[A-Za-z0-9]{36}\b/g],
	['a JSON web token', /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g],
	['a private key', PRIVATE_KEY],
	['a password in a URL', /\b[a-z][a-z0-9+.-]{0,20}:\/\/[^\s/:@]{1,256}:[^\s/@]{1,256}@/gi],
];

/**
 * A secret assigned to a name that says so, such as `API_KEY = "..."`. Only a quoted literal of 12
 * or more characters without spaces counts, so a variable or a placeholder sentence does not.
 */
const ASSIGNED_SECRET =
	/((?:api[_-]?key|secret|passw(?:or)?d|access[_-]?token|auth[_-]?token)["'\]]?\s*[:=]\s*)(["'])[^\s"'$<>{}]{12,}\2/gi;

/**
 * A secret that a program prints without quotes, such as `DB_PASSWORD=...` or `token: ...`. After a colon or a space it
 * counts only with a digit in it, so that a sentence does not.
 */
const PRINTED_SECRET =
	/((?:(?:api|access|private|secret)[_-]?key|secret|passw(?:or)?d|passphrase|token(?!s)|credential)(?![_-]?(?:file|path|ur[il]|endpoint|name|type|length|count|expir))[\w-]{0,40}["'\]]?(?:=|[^\S\n]*[:=][^\S\n]*(?=\S*\d))["']?)(?!["'$]|\[REDACTED|(?:true|false|null|undefined|none)\b)[^\s"'<>]{6,}/gi;

/** The credential of an HTTP `Authorization` header. */
const AUTHORIZATION =
	/\b(authorization["']?[^\S\n]*[:=][^\S\n]*["']?(?:(?:basic|bearer|digest|token)[^\S\n]+)?)(?!\[REDACTED)[^\s"'<>]{6,}/gi;

/**
 * An email address, also as a URL writes it, with the marks and codes right before it. The lookbehind and the 64-character
 * limit (RFC 5321) keep the search linear on a long unbroken string.
 */
const EMAIL =
	/(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]{1,64}(?:@|%40)[\p{L}\p{N}-]{1,63}(?:\.[\p{L}\p{N}-]{1,63}){0,8}\.\p{L}{2,24}(?![\p{L}\p{N}])/gu;

/** The marks and codes before the first letter of an address, such as the `-` of a removed line or the `%20` of a URL. */
const BEFORE_EMAIL = /^(?:%[\dA-F]{2}|[._%+-])*/i;

/** Addresses that reach nobody (RFC 2606 names), the Git SSH user, and file names such as `icon@2x.png`. */
const HARMLESS_EMAIL =
	/(?:@|\.)(?:example\.(?:com|net|org)|[^@]+\.(?:example|test|invalid|localhost))$|^git@|@\d+(?:\.\d+)?x\.|\.(?:png|jpe?g|gif|svg|webp|avif|css|js|ts)$/i;

/** Names in a home folder's path that belong to nobody, and the parameter of a route, such as `{id}`, `[id]` or `$id`. */
const SHARED_NAME = '(?!(?:runner|Shared|user|username)\\b|[{[$])';

/** Where a path can start right after a letter: behind a short option, as in `-I/a`, and behind a code of a URL. */
const AFTER_OPTION = '(?<=(?<![\\w-])-[A-Za-z])';
const AFTER_CODE = '(?<=%[\\dA-Fa-f]{2})';

/**
 * An absolute path into a home folder. A Linux one counts only with something inside it, because `/home/list` is
 * also a common address of a page.
 */
const HOME_PATHS = [
	new RegExp(`(?:(?<![\\w.~@*)}\\]-])|${AFTER_OPTION})/Users/${SHARED_NAME}[^\\s/\\\\"'\`<>:]+`, 'g'),
	new RegExp(`(?:(?<![\\w.~@*)}\\]-])|${AFTER_OPTION})/home/${SHARED_NAME}[^\\s/\\\\"'\`<>:]+(?=/)`, 'g'),
	new RegExp(`(?:(?<![\\w.~@*)}\\]-])|${AFTER_CODE})%2FUsers%2F${SHARED_NAME}[\\w.~-]+`, 'gi'),
	new RegExp(`(?:(?<![\\w.~@*)}\\]-])|${AFTER_CODE})%2Fhome%2F${SHARED_NAME}[\\w.~-]+(?=%2F)`, 'gi'),
	new RegExp(`\\b[A-Z]:\\\\{1,2}Users\\\\{1,2}${SHARED_NAME}[^\\s/\\\\"'\`<>:]+`, 'gi'),
];

/** Account names that belong to nobody, and names too short to tell from a word. */
const COMMON_ACCOUNT = /^(?:.{0,3}|root|runner|user|username|admin|ubuntu|node|vscode|codespace)$/i;

/** Names of a computer that say nothing about whose it is. */
const COMMON_HOST = /^(?:localhost|macbook|macbook-?pro|macbook-?air|mac-?mini|imac|desktop|laptop|server)$/i;

/** Returns the name of this computer, whole and without its domain, and its addresses on the network. */
function ownMachine() {
	const names = [hostname(), hostname().split('.')[0]].filter(
		(name) => !COMMON_ACCOUNT.test(name) && !COMMON_HOST.test(name),
	);
	const addresses = Object.values(networkInterfaces())
		.flat()
		.filter(({ internal }) => !internal)
		.map(({ address }) => address);

	return [...names, ...addresses];
}

/**
 * Escapes the characters of a text that mean something in a pattern.
 *
 * @param {string} text The text.
 * @returns {string} A pattern that matches it.
 */
export function escapePattern(text) {
	return text.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

/**
 * Leaves out the port of each server on this computer, which is another one in every run.
 *
 * @param {string} text The text.
 * @returns {string} The text, in which `localhost:4173` is `localhost`.
 */
export const withoutPort = (text) => text.replace(/\b(localhost|127\.0\.0\.1):\d+/g, '$1');

/** Matches a text exactly, where it does not continue into a longer name, and also behind what `after` describes. */
function exactly(text, flags = 'g', after = '(?!)') {
	return new RegExp(`(?:(?<![\\w-])|${after})${escapePattern(text)}(?![\\w-])`, flags);
}

/** Matches a home folder as it is, and as a URL writes it. */
const exactlyHome = (home) => [exactly(home, 'g', AFTER_OPTION), exactly(encodeURIComponent(home), 'gi', AFTER_CODE)];

/**
 * Replaces credentials, email addresses, and home folders in text.
 *
 * @param {string} text Text to clean.
 * @param {string} [home] Home folder of the person running this.
 * @returns {{ text: string, found: string[] }} The cleaned text, and what kinds of value were replaced.
 */
export function redact(text, home = homedir()) {
	const found = new Set();
	const replaceWith = (kind) => () => {
		found.add(kind);

		return REDACTED;
	};
	let result = text;

	for (const [kind, pattern] of CREDENTIALS) {
		result = result.replace(pattern, replaceWith(kind));
	}

	result = result.replace(ASSIGNED_SECRET, (_, name, quote) => {
		found.add('a secret value');

		return `${name}${quote}${REDACTED}${quote}`;
	});
	result = result.replace(EMAIL, (whole) => {
		const [before] = BEFORE_EMAIL.exec(whole);
		const address = whole.slice(before.length).replace('%40', '@');

		return HARMLESS_EMAIL.test(address) || address.startsWith('@')
			? whole
			: `${before}${replaceWith('an email address')()}`;
	});

	for (const pattern of [...(COMMON_ACCOUNT.test(basename(home)) ? [] : exactlyHome(home)), ...HOME_PATHS]) {
		result = result.replace(pattern, replaceWith('a home folder path'));
	}

	return { text: result, found: [...found] };
}

/**
 * Replaces the private values in a whole file and keeps its line numbers. A part of a file is cut out afterwards,
 * because the middle of a private key does not show what it is.
 *
 * @param {string} content The whole file.
 * @returns {string} The file with as many lines as before.
 */
export function redactFile(content) {
	return redact(content.replace(PRIVATE_KEY, (key) => key.replace(/[^\n]+/g, REDACTED))).text;
}

/** A colour or cursor code, or a window title or link. */
// eslint-disable-next-line no-control-regex -- terminal codes start with a control character
const TERMINAL_CODE = /\u001b(?:\[[0-9;:?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\))/g;

/**
 * A command that changes something outside this computer. The word "publishable" and its forms name a property, so a
 * checker named after it is not one.
 */
export const OUTWARD_COMMAND =
	/\b(?:deploy|publish(?!ab)|git\s+push|destroy|migrate|terraform\s+apply|kubectl|docker\s+push|gh-pages|semantic-release|gh\s+release)/i;

/** A name of an environment variable that holds a secret. A short word counts only as a whole part of the name. */
const SECRET_NAME =
	/secret|tokens?(?![a-z])|passw|passphrase|passcode|credential|keys?(?![a-z])|(?:^|_)(?:pass|pwd|pw|pin|pat|dsn|salt|creds?|jwt|cookie)(?:_|$)|(?:^|_)auth$/i;

/** A name that holds a secret's word but says something about it, such as where it is or how long it lasts. */
const SETTING_NAME =
	/_(?:file|path|dir|sock|ur[il]|endpoint|host|port|name|prefix|type|mode|algorithm|length|size|count|limit|ttl|timeout|expir[a-z]*|enabled)$|(?:max|min|num|total|input|output|context)_tokens|tokens_per_/i;

/** A value that switches something on or off, or says that there is none. */
const PLAIN_VALUE = /^(?:true|false|yes|no|on|off|[01]|null|undefined|none)?$/i;

/** A secret shorter than this is hidden only where no letter or digit touches it, because longer words can hold it. */
const MIN_UNIQUE_LENGTH = 6;

/** Returns a pattern that finds the secret values of an environment, or `null` when it holds none. */
function secretPattern(env) {
	const values = Object.entries(env)
		.filter(
			([name, value]) =>
				(SECRET_NAME.test(name) && !SETTING_NAME.test(name)) ||
				`${name}=${value}`.search(PRINTED_SECRET) !== -1,
		)
		.map(([, value]) => value.trim())
		.filter((value) => !PLAIN_VALUE.test(value))
		// The first alternative that fits wins, so a value goes before the shorter ones that it holds.
		.sort((a, b) => b.length - a.length)
		.map((value) =>
			value.length < MIN_UNIQUE_LENGTH
				? String.raw`(?<![\p{L}\p{N}])${escapePattern(value)}(?![\p{L}\p{N}])`
				: escapePattern(value),
		);

	return values.length > 0 ? new RegExp(values.join('|'), 'gu') : null;
}

/**
 * Makes what a program printed fit to show: no terminal codes, no private values, no account name of the person
 * running it, no name or network address of their computer, and short names for its folders.
 *
 * @param {string} text What it printed.
 * @param {Record<string, string>} folders Existing folders, the innermost first, with the name to show for each.
 * @param {NodeJS.ProcessEnv} [env] Environment it ran in, whose secret values are hidden wherever they are printed.
 * @param {string} [home] Home folder of the person running this.
 * @param {string[]} [machine] Names and network addresses of this computer, the longest first.
 * @returns {{ text: string, found: string[] }} The text, and what kinds of private value were replaced.
 */
export function cleanOutput(text, folders, env = {}, home = homedir(), machine = ownMachine()) {
	// The codes go first, because one that touches a private value hides where that value starts.
	let result = text.replace(TERMINAL_CODE, '');
	const kinds = new Set();
	const secrets = secretPattern(env);

	if (secrets) {
		result = result.replace(secrets, () => {
			kinds.add('a secret value');

			return REDACTED;
		});
	}

	for (const [path, name] of Object.entries(folders)) {
		// The system's temporary folder can be a link, and a program prints either path.
		result = result.replaceAll(realpathSync(path), name).replaceAll(path, name);
	}

	const { text: clean, found } = redact(result, home);
	const account = basename(home);
	const own = [
		...machine.map((value) => ['a name or address of this computer', exactly(value, 'gi')]),
		...(COMMON_ACCOUNT.test(account) ? [] : [['an account name', exactly(account)]]),
	];

	found.forEach((kind) => kinds.add(kind));
	result = clean;

	for (const pattern of [PRINTED_SECRET, AUTHORIZATION]) {
		result = result.replace(pattern, (_, name) => {
			kinds.add('a secret value');

			return `${name}${REDACTED}`;
		});
	}

	for (const [kind, pattern] of own) {
		result = result.replace(pattern, () => {
			kinds.add(kind);

			return REDACTED;
		});
	}

	return { text: result, found: [...kinds] };
}

/** Attributes through which a tag loads something. A link's `href` is absent, because a link loads nothing. */
const LOADING_ATTRIBUTE = /^(?:src|srcset|poster|data|background|action)$/i;

/** The start of an address that is in the page itself. */
const INSIDE = /^\s*(?:data:|#|$)/i;

/** Tags that GitHub's frame does not run or load. */
const BLOCKED_TAG = /^<(script|link|iframe|object|embed|base|form)\b/i;

const EXTERNAL_STYLE = /url\((?!\s*["']?(?:data:|#))|@import\b/i;

/**
 * What a page may do: it loads and sends nothing, so that nobody learns who reads it. Handlers in attributes are its only
 * code, because the frame that shows it runs no other.
 */
export const POLICY =
	"default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src-attr 'unsafe-inline'; base-uri 'none'; form-action 'none'";

/**
 * A tag as a browser reads it: a `>` in the quotes of a value does not end it. The lookahead keeps each choice, so that a
 * tag without an end takes no longer to refuse.
 */
const TAG = /<[a-z](?:[^>=]|(?=(=\s*(?:"[^"]*"|'[^']*')|=))\1)*>/gi;

/** An attribute with its value. Nothing has to stand between a value in quotes and the next attribute. */
const ATTRIBUTE = /([^\s"'>/=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*))/g;

/** What code needs in order to reach the network, to keep something about a reader, or to run other code. */
const REACHES_OUT =
	/\b(?:fetch|XMLHttpRequest|WebSocket|WebTransport|EventSource|RTC\w+|sendBeacon|navigator|cookie(?:Store)?|(?:local|session)Storage|indexedDB|caches|\w*Worker|postMessage|location|eval|Function|Image|submit)\b|\b(?:import|open)\s*\(/;

/** Returns the attributes of a tag that have a value, as a browser reads them. */
const attributesOf = (tag) =>
	[...tag.matchAll(ATTRIBUTE)].map(([, name, double, single, bare]) => ({
		name,
		value: decodeEntities(double ?? single ?? bare),
	}));

/**
 * Returns why an HTML page cannot be published: a private value, a part GitHub's frame blocks, no rule that keeps it from
 * the network, a handler that could reach out or never runs, or its size. GitHub shows the page as the content of another
 * document's body, so no `<script>` runs, and what `<html>` and `<body>` say is lost.
 *
 * @param {string} html The complete page.
 * @returns {string[]} One sentence per problem, empty when the page may be published.
 */
export function pageProblems(html) {
	// A secret in quotes is found by its quotes, which a page writes as entities.
	const written = html.replaceAll('&quot;', '"').replaceAll('&#39;', "'");
	// The lines of a key can stand in elements of their own.
	const problems = [written, written.replace(/<[^<>]*>/g, ' ')].flatMap(privateValueProblems);
	const bytes = Buffer.byteLength(html);

	if (bytes > MAX_HTML_BYTES) {
		problems.push(`is ${bytes} bytes, over the limit of ${MAX_HTML_BYTES}`);
	}

	if (!html.includes(`<meta http-equiv="Content-Security-Policy" content="${POLICY}">`)) {
		problems.push('has no rule that keeps it from the network');
	}

	const styles = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map(([, css]) => css);
	const tags = html.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '').match(TAG) ?? [];

	for (const tag of tags) {
		const blocked = BLOCKED_TAG.exec(tag);
		const attributes = attributesOf(tag);

		if (blocked) {
			problems.push(`contains <${blocked[1].toLowerCase()}>, which GitHub does not run or load`);
		} else if (attributes.some(({ name, value }) => LOADING_ATTRIBUTE.test(name) && !INSIDE.test(value))) {
			problems.push(`loads an outside file: ${tag.slice(0, 80)}`);
		}

		const [, whole] = /^<(html|body)\b/i.exec(tag) ?? [];

		if (whole && attributes.some(({ name }) => /^on/i.test(name))) {
			problems.push(`has a handler on <${whole.toLowerCase()}>, which GitHub drops`);
		}

		for (const { name, value } of attributes) {
			const [reached] = (/^on/i.test(name) && REACHES_OUT.exec(value)) || [];

			if (reached) {
				problems.push(`holds a handler that uses ${reached.replace(/\s*\($/, '()')}`);
			}

			if (/^style$/i.test(name)) {
				styles.push(value);
			}
		}
	}

	if (styles.some((css) => EXTERNAL_STYLE.test(css))) {
		problems.push('loads an outside file from its styles');
	}

	return [...new Set(problems)];
}

/**
 * Returns the kinds of private value in text that is about to be published. Embedded images are
 * skipped, because their encoded bytes are not text.
 *
 * @param {string} text The text to check.
 * @returns {string[]} One sentence per kind, empty when there is none.
 */
export function privateValueProblems(text) {
	const { found } = redact(text.replace(/data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, ''));

	return found.map((kind) => `contains ${kind}`);
}
