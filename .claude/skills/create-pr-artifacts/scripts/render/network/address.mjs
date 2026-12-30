// Writes the addresses of calls so that a reader sees at once how they differ.

/** The longest that a query without a counterpart, and one value of a query, are written, in characters. */
const MAX_QUERY = 60;
const MAX_VALUE = 48;

/** The shortest start of a value that is worth leaving out. */
const LEAST_SHARED = 12;

/** A part of an address that a machine made, such as a hash: many letters and digits without a break. */
const LONG_ID = /(?<![a-z\d])(?=[a-z]*\d)[a-z\d]{24,}(?![a-z\d])/gi;

/** The parts of an address that only say which of many things it is: those with a digit, except a version such as `v1`. */
const VARIABLE_PART = /(?<=[/=,…:\s])(?!v\d+(?:[/?]|$))(?=[a-z_-]*\d)[\w…-]+/gi;

/** Returns an address without the parts that say which of many things it is. */
export const shapeOf = (address) => address.replace(VARIABLE_PART, '*');

/** Writes `%20` and the like as the characters that they stand for. */
function decode(text) {
	try {
		return decodeURIComponent(text);
	} catch (error) {
		if (!(error instanceof URIError)) {
			throw error;
		}

		return text;
	}
}

/** Leaves out the middle of each long part that a machine made. */
const shortenIds = (path) => path.replace(LONG_ID, (id) => `${id.slice(0, 6)}…${id.slice(-4)}`);

const cut = (text, most) => (text.length > most ? `${text.slice(0, most - 1)}…` : text);

/** Splits the query of an address into its fields, in their order. */
function readQuery(path) {
	const query = path.split('?').slice(1).join('?');

	return query
		.split('&')
		.filter(Boolean)
		.map((field) => {
			const [name, ...value] = field.split('=');

			return [decode(name), decode(value.join('='))];
		});
}

/** Returns how many characters all values share at their start, up to the end of a word. */
function countShared(values) {
	const [first, ...others] = values;
	let length = 0;

	while (length < first.length && others.every((value) => value[length] === first[length])) {
		length += 1;
	}

	while (length > 0 && /\w/.test(first[length - 1])) {
		length -= 1;
	}

	return length;
}

/** Writes one value beside the others of its field. */
function writeValue(value, others) {
	const shared = countShared(others);
	const rest = value.slice(shared);

	if (others.length < 2 || shared < LEAST_SHARED) {
		return cut(value, MAX_VALUE);
	}

	// A value that is the start of all others has nothing of its own, so its last word says which one it is.
	return `…${cut(rest || value.split(/\s/).at(-1), MAX_VALUE)}`;
}

/**
 * Names the address of each call. A long id in its path is written without its middle. Of a query, only the fields that differ
 * between the calls to one path are written, or its first 60 characters when none does.
 *
 * @param {{ service: string, method: string, path: string }[]} calls The calls of both commits.
 * @returns {(call: { service: string, method: string, path: string }) => string} Returns the name of a call's address.
 */
export function nameAddresses(calls) {
	const keyOf = ({ service, method, path }) => JSON.stringify([service, method, path.split('?')[0]]);
	const queriesOf = new Map(
		[...Map.groupBy(calls, keyOf)].map(([key, alike]) => [
			key,
			[...new Set(alike.map(({ path }) => path))].map(readQuery),
		]),
	);

	return (call) => {
		const [start] = call.path.split('?');
		const query = readQuery(call.path);
		const queries = queriesOf.get(keyOf(call));
		const valuesOf = (name) => queries.map((fields) => fields.find((field) => field[0] === name)?.[1]);
		const own = query.filter(([name]) => new Set(valuesOf(name)).size > 1);
		const path = shortenIds(decode(start));

		if (query.length === 0) {
			return path;
		}

		if (own.length === 0) {
			return `${path}?${cut(query.map((field) => field.join('=')).join('&'), MAX_QUERY)}`;
		}

		const written = own.map(
			([name, value]) =>
				`${name}=${writeValue(
					value,
					valuesOf(name).filter((other) => other !== undefined),
				)}`,
		);

		return `${path}?${own.length < query.length ? '…&' : ''}${written.join('&')}`;
	};
}
