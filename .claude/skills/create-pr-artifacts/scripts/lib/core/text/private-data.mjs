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
	'2223003122003222',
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

/** What makes a name such as `cell_id` say something else than the number of a phone. */
const NOT_ITSELF = String.raw`(?! (?:ids?|count|index|size)\b)`;

/** The first four digits of the cards of Mastercard that start with a 2: 2221 to 2720. */
const SECOND_SERIES = String.raw`2(?:22[1-9]|2[3-9]\d|[3-6]\d{2}|7[01]\d|720)`;

/** A name right before an address, as in `client:8.8.8.8`. Behind any other name and a colon can be a version. */
const ADDRESS_NAME = String.raw`(?<=(?<![a-z\d-])(?:(?:(?:client|remote|server|peer|source|host|public)_?)?(?:ip(?:v[46])?|addr(?:ess)?)|client|host|peer|remote|server|src|dst|from|::ffff):)`;

/** Four numbers with dots between them. */
const IPV4 = String.raw`\d{1,3}(?:\.\d{1,3}){3}(?![\w-]|\.\d)`;

/** Numbers with colons between them, of which two colons stand for zeros, also at the end. */
const IPV6 = String.raw`[\da-f]{1,4}(?:(?::{1,2}[\da-f]{1,4}){2,7}|(?::[\da-f]{1,4}){1,6}::)(?![\w:-]|\.\d)`;

/** Splits names such as `phoneNumber` and `phone_number` into words. */
const splitNames = (text) => text.replace(/(?<=[a-z])(?=[A-Z])|(?<=[A-Za-z])_/g, ' ');

/**
 * What is looked for. A number without any mark counts only by its check digits, or in `named`, which finds it behind a name
 * that says what it is.
 *
 * @type {{ kind: string, shown?: RegExp[], named?: RegExp[], isReal: (value: string) => boolean }[]}
 */
const PERSONAL = [
	{
		kind: 'a phone number',
		shown: [
			String.raw`${BEFORE}(?:\+?1[ .-]?)?(?:\([2-9]\d{2}\) ?[2-9]\d{2}[ .-]|[2-9]\d{2}([.-])[2-9]\d{2}\1)\d{4}${AFTER}`,
			String.raw`${BEFORE}\+[1-9]\d{0,2}(?:[ .-]?\(?\d{2,}\)?){1,5}${AFTER}`,
		].map((source) => new RegExp(source, 'g')),
		named: [
			new RegExp(
				String.raw`(?<=\b(?:tele)?(?:phone|mobile|cell|fax|tel)${NOT_ITSELF}${GAP})(?<![\d.+-])\(?\d(?:[ ().-]{0,2}\d){8,14}${AFTER}`,
				'gi',
			),
		],
		isReal: (value) => {
			const digits = digitsOf(value);

			return digits.length >= 9 && digits.length <= 15 && !FICTION.test(digits);
		},
	},
	{
		kind: 'a national identity number',
		shown: [new RegExp(String.raw`${BEFORE}\d{3}-\d{2}-\d{4}${AFTER}`, 'g')],
		named: [new RegExp(String.raw`(?<=\b(?:ssn|social security)${GAP})(?<!\d)\d{9}${AFTER}`, 'gi')],
		isReal: isSocialSecurity,
	},
	{
		kind: 'a national identity number',
		shown: [new RegExp(String.raw`${BEFORE}\d{3}-\d{3}-\d{3}${AFTER}`, 'g')],
		named: [new RegExp(String.raw`(?<=\b(?:sin|social insurance)${GAP})(?<!\d)\d{3} ?\d{3} ?\d{3}${AFTER}`, 'gi')],
		isReal: isSocialInsurance,
	},
	{
		kind: 'a health number',
		named: [new RegExp(String.raw`(?<=\bnhs${GAP})(?<!\d)\d{3}[ -]?\d{3}[ -]?\d{4}${AFTER}`, 'gi')],
		isReal: isHealthService,
	},
	{
		kind: 'a health number',
		shown: [new RegExp(String.raw`${BEFORE}\d{4}-\d{3}-\d{3}${AFTER}`, 'g')],
		isReal: hasCheckDigit,
	},
	{
		kind: 'a card number',
		shown: [
			new RegExp(
				String.raw`${BEFORE}(?:[3-6]\d{12,18}|${SECOND_SERIES}\d{12}|(?:[3-6]\d{3}|${SECOND_SERIES})([ -])\d{4}\1\d{4}\1\d{4}|3\d{3}([ -])\d{6}\2\d{4,5})${AFTER}`,
				'g',
			),
		],
		isReal: (value) => !TEST_CARDS.has(digitsOf(value)) && hasCheckDigit(value),
	},
	{
		kind: 'a bank account number',
		shown: [/(?<![\w+/-])[A-Z]{2}\d{2}(?: ?[A-Z\d]{4}){2,7}(?: ?[A-Z\d]{1,3})?(?![\w+/-])/g],
		isReal: isAccount,
	},
	{
		kind: 'a public network address',
		shown: [
			new RegExp(
				String.raw`(?:(?<![\w.:-])|${ADDRESS_NAME})(?<!\w\/)(?<!\bversion\W{0,4})(?:${IPV4}|${IPV6})`,
				'gi',
			),
		],
		isReal: isPublic,
	},
];

/**
 * A value that can be about a real person or system.
 *
 * @typedef {{ kind: string, value: string }} Personal
 */

/**
 * Returns each value once.
 *
 * @param {Personal[]} found What was found.
 * @returns {Personal[]} The values, each where it came first.
 */
export const eachOnce = (found) => [...new Map(found.map((item) => [item.value, item])).values()];

/**
 * Finds what can be about a real person or system in a text.
 *
 * @param {string} text The text.
 * @returns {Personal[]} Each value once, with what it is.
 */
export function findPersonal(text) {
	const words = splitNames(text);
	const found = PERSONAL.flatMap(({ kind, shown = [], named = [], isReal }) =>
		[
			...shown.flatMap((pattern) => [...text.matchAll(pattern)]),
			...named.flatMap((pattern) => [...words.matchAll(pattern)]),
		]
			.filter(([value]) => isReal(value))
			.map(([value]) => ({ kind, value })),
	);

	return eachOnce(found);
}

/**
 * Names the kind of each value in place of the value, for a message that repeats what a program printed.
 *
 * @param {string} text The message.
 * @returns {string} The message without what can be about a real person or system.
 */
export const hidePersonal = (text) =>
	findPersonal(text)
		// A longer value can hold a shorter one.
		.sort((a, b) => b.value.length - a.value.length)
		.reduce((shown, { kind, value }) => shown.replaceAll(value, `[${kind}, left out]`), text);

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
