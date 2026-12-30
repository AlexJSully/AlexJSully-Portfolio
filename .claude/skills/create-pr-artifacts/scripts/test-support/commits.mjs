// Two synthetic commits that are read from an object, for the tests that need no download.
import { holdsName } from '../lib/pull-request/code-names.mjs';

/**
 * Returns two commits.
 *
 * @param {Record<string, string>} contents The text of each file, by its side and path, such as `head:a.ts`.
 * @param {{ isComplete?: boolean, addresses?: string[] }} [options] Whether every file can be searched, and the addresses
 *     in the manifests of the packages that the base commit installs.
 * @returns {import('../lib/project/commits.mjs').Commits} The commits.
 */
export function commitsOf(contents, { isComplete = true, addresses = [] } = {}) {
	const filesOf = (side) =>
		Object.entries(contents)
			.filter(([key]) => key.startsWith(`${side}:`))
			.map(([key, text]) => ({ path: key.slice(side.length + 1), text }));

	return {
		getFile: async (side, path) => contents[`${side}:${path}`] ?? null,
		list: async (side) =>
			filesOf(side)
				.map(({ path }) => path)
				.toSorted(),
		search: async (side, words) => {
			const files = filesOf(side);
			const places = files
				.filter(({ text }) => holdsName(text, words))
				.map(({ path, text }) => ({
					path,
					line: text.split('\n').findIndex((row) => holdsName(row, words)) + 1,
				}));

			return { places, searched: files.length, large: 0, isComplete };
		},
		hasAddress: async (side, address) =>
			filesOf(side).some(({ text }) => text.includes(address)) ||
			(side === 'base' && addresses.includes(address)),
	};
}
