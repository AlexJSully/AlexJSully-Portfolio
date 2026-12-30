// Finds data that can be about a real person or system: phone, identity, health, card and account numbers, network
// addresses, and the hosts of web addresses. Values that are kept for fiction, tests and documents pass.
import { BlockList, isIPv4, isIPv6 } from 'node:net';

/** Returns the digits of a text. */
const digitsOf = (text) => text.replace(/\D/g, '');

/** Returns whether the last digit is the check digit of the others, as cards and many identity numbers have it. */
function hasCheckDigit(text) {
	const sum = [...digitsOf(text)].reverse().reduce((total, digit, index) => {
		const value = Number(digit) * (index % 2 === 0 ? 1 : 2);

		return total + (value > 9 ? value - 9 : value);
	}, 0);

	return sum % 10 === 0;
}

/** Returns whether a number of the British health service has the right check digit, and does not start with 999. */
function isHealthService(text) {
	const digits = digitsOf(text);
	const sum = [...digits.slice(0, 9)].reduce((total, digit, index) => total + Number(digit) * (10 - index), 0);

	return !digits.startsWith('999') && (11 - (sum % 11)) % 11 === Number(digits[9]);
}

/** Returns whether a bank account number has the right check digits (ISO 13616), and is not one that documents print. */
function isAccount(text) {
	const plain = text.replaceAll(' ', '');
	const digits = `${plain.slice(4)}${plain.slice(0, 4)}`.replace(/[A-Z]/g, (letter) => String(parseInt(letter, 36)));

	return !KNOWN_ACCOUNTS.has(plain) && BigInt(digits) % 97n === 1n;
}

/** Account numbers that documents about the format print. */
const KNOWN_ACCOUNTS = new Set(['GB82WEST12345698765432', 'DE89370400440532013000']);

/** Card numbers that payment services publish for tests. */
const TEST_CARDS = new Set([
	'4111111111111111',
	'4242424242424242',
	'4000056655665556',
	'4000000000000002',
	'4012888888881881',
	'5555555555554444',
	'5105105105105100',
	'5200828282828210',
	'6011111111111117',
	'6011000990139424',
	'378282246310005',
	'371449635398431',
	'30569309025904',
	'38520000023237',
	'3530111333300000',
	'3566002020360505',
]);

/** Phone numbers that are kept for fiction: 555-01xx in North America, and those of the British regulator. */
const FICTION = /^(?:1?\d{3}55501\d{2}|(?:44|0)(?:7700900\d{3}|2079460\d{3}|1\d{2}4960\d{3}))$/;

/** Returns whether a social security number can be given to somebody. */
const isSocialSecurity = (text) => !/^(?:000|666|98765432\d)|^...00|0000$/.test(digitsOf(text));

/** Returns whether a social insurance number can be given to somebody. No number starts with a zero. */
const isSocialInsurance = (text) => !digitsOf(text).startsWith('0') && hasCheckDigit(text);

/** Network addresses that lead to no computer on the internet, by the registries of IANA. */
const RESERVED = new BlockList();

[
	['0.0.0.0', 8],
	['10.0.0.0', 8],
	['100.64.0.0', 10],
	['127.0.0.0', 8],
	['169.254.0.0', 16],
	['172.16.0.0', 12],
	['192.0.0.0', 24],
	['192.0.2.0', 24],
	['192.168.0.0', 16],
	['198.18.0.0', 15],
	['198.51.100.0', 24],
	['203.0.113.0', 24],
	['224.0.0.0', 3],
].forEach(([address, length]) => RESERVED.addSubnet(address, length, 'ipv4'));

/** The only block from which IPv6 addresses are given out. */
const GIVEN_OUT = new BlockList();

GIVEN_OUT.addSubnet('2000::', 3, 'ipv6');
RESERVED.addSubnet('2001:db8::', 32, 'ipv6');
RESERVED.addSubnet('3fff::', 20, 'ipv6');

/** Returns whether a network address can be that of a computer on the internet. */
const isPublic = (address) =>
	isIPv4(address)
		? !RESERVED.check(address, 'ipv4')
		: isIPv6(address) && GIVEN_OUT.check(address, 'ipv6') && !RESERVED.check(address, 'ipv6');

/** What stands between a name such as `phone` and its number, and may be another name, as in `"phone","value":"`. */
const GAP = String.raw`\b[^\d\n+]{0,30}?`;

/** Where no longer number, name or decimal goes on. */
const BEFORE = String.raw`(?<![\w.+-])`;
const AFTER = String.raw`(?![\w-]|\.\d)`;

/**
 * What is looked for. A number without any mark counts only behind a name that says what it is, or by its check digits.
 *
 * @type {{ kind: string, pattern: RegExp, isReal: (value: string) => boolean }[]}
 */
const PERSONAL = [
	...[
		String.raw`${BEFORE}(?:\+?1[ .-]?)?(?:\([2-9]\d{2}\) ?[2-9]\d{2}[ .-]|[2-9]\d{2}([.-])[2-9]\d{2}\1)\d{4}${AFTER}`,
		String.raw`(?<![\w.+-])\+[1-9]\d{0,2}(?:[ .-]?\(?\d{2,}\)?){1,5}${AFTER}`,
		String.raw`(?<=\b(?:tele)?(?:phone|mobile|cell|fax|tel)${GAP})(?<![\d.+-])\(?\d(?:[ ().-]{0,2}\d){8,14}${AFTER}`,
	].map((source) => ({
		kind: 'a phone number',
		pattern: new RegExp(source, 'gi'),
		isReal: (value) => {
			const digits = digitsOf(value);

			return digits.length >= 9 && digits.length <= 15 && !FICTION.test(digits);
		},
	})),
	...[
		String.raw`${BEFORE}\d{3}-\d{2}-\d{4}${AFTER}`,
		String.raw`(?<=\b(?:ssn|social security)${GAP})(?<!\d)\d{9}${AFTER}`,
	].map((source) => ({
		kind: 'a national identity number',
		pattern: new RegExp(source, 'gi'),
		isReal: isSocialSecurity,
	})),
	...[
		String.raw`${BEFORE}\d{3}-\d{3}-\d{3}${AFTER}`,
		String.raw`(?<=\b(?:sin|social insurance)${GAP})(?<!\d)\d{3} ?\d{3} ?\d{3}${AFTER}`,
	].map((source) => ({
		kind: 'a national identity number',
		pattern: new RegExp(source, 'gi'),
		isReal: isSocialInsurance,
	})),
	{
		kind: 'a health number',
		pattern: new RegExp(String.raw`(?<=\bnhs${GAP})(?<!\d)\d{3}[ -]?\d{3}[ -]?\d{4}${AFTER}`, 'gi'),
		isReal: isHealthService,
	},
	{
		kind: 'a health number',
		pattern: new RegExp(String.raw`${BEFORE}\d{4}-\d{3}-\d{3}${AFTER}`, 'g'),
		isReal: hasCheckDigit,
	},
	{
		kind: 'a card number',
		pattern: new RegExp(
			String.raw`${BEFORE}(?:[3-6]\d{12,18}|[3-6]\d{3}([ -])\d{4}\1\d{4}\1\d{4}|3\d{3}([ -])\d{6}\2\d{4,5})${AFTER}`,
			'g',
		),
		isReal: (value) => !TEST_CARDS.has(digitsOf(value)) && hasCheckDigit(value),
	},
	{
		kind: 'a bank account number',
		pattern: /(?<![\w+/-])[A-Z]{2}\d{2}(?: ?[A-Z\d]{4}){2,7}(?: ?[A-Z\d]{1,3})?(?![\w+/-])/g,
		isReal: isAccount,
	},
	{
		kind: 'a public network address',
		pattern:
			/(?<![\w.:-])(?<!\w\/)(?<!\bversion\W{0,4})(?:\d{1,3}(?:\.\d{1,3}){3}(?![\w-]|\.\d)|[\da-f]{1,4}(?::{1,2}[\da-f]{1,4}){2,7}(?![\w:.-]))/gi,
		isReal: isPublic,
	},
];

/**
 * A value that can be about a real person or system.
 *
 * @typedef {{ kind: string, value: string }} Personal
 */

/**
 * Finds what can be about a real person or system in a text.
 *
 * @param {string} text The text.
 * @returns {Personal[]} Each value once, with what it is.
 */
export function findPersonal(text) {
	const found = PERSONAL.flatMap(({ kind, pattern, isReal }) =>
		[...text.matchAll(pattern)].filter(([value]) => isReal(value)).map(([value]) => ({ kind, value })),
	);
	const kinds = new Map(found.map(({ kind, value }) => [value, kind]));

	return [...kinds].map(([value, kind]) => ({ kind, value }));
}

/** The host of a web address. A place holder in braces is none. */
const HOST = /\b(?:https?|wss?|ftp):\/\/(?:[^\s/@"'<>]{1,200}@)?([\p{L}\d.-]+)/giu;

/** Hosts that nobody can have on the internet: names that RFC 2606 and 6761 keep, and those of a local network. */
const LOCAL_HOST = /^[^.]*$|(?:^|\.)(?:example(?:\.(?:com|net|org))?|test|invalid|localhost|local|internal)$/i;

/**
 * Names the hosts of the web addresses in a text that somebody can have on the internet.
 *
 * @param {string} text The text.
 * @returns {string[]} Each host once. A network address is left to {@link findPersonal}.
 */
export function findHosts(text) {
	const hosts = [...text.matchAll(HOST)].map(([, host]) => host.replace(/\.+$/, '').toLowerCase());

	return [...new Set(hosts)].filter((host) => !LOCAL_HOST.test(host) && !isIPv4(host));
}

/**
 * Returns every text in a value, and the names of its fields.
 *
 * @param {unknown} value The value.
 * @returns {string[]} The texts.
 */
export function textsIn(value) {
	if (typeof value === 'string') {
		return [value];
	}

	if (Array.isArray(value)) {
		return value.flatMap(textsIn);
	}

	return value && typeof value === 'object' ? Object.entries(value).flat().flatMap(textsIn) : [];
}
