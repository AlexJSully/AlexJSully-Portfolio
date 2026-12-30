// Finds the ways in which a person can use a project, from the names of its files: what a demo can film or a measurement run.
import { kindOf } from '../pull-request/applicability.mjs';

/** The most ways of one sort that are named. */
const MOST_NAMED = 8;

/** Kinds of files that nobody uses the project through. */
const NOT_USED = ['test', 'generated', 'lockfile'];

/**
 * What a person uses a project through, each with patterns whose first group is what to name.
 *
 * @type {[string, RegExp[]][]}
 */
const USES = [
	[
		'Commands',
		[
			/^((?:.*\/)?cmd\/[^/]+)\//,
			/^((?:.*\/)?bin\/[^/]+)$/,
			/^(.+)\/(?:__main__\.py|main\.go)$/,
			/^((?:.*\/)?cli\.\w+)$/i,
			/^((?:.*\/)?([^/]+)\/scripts\/\2\.\w+)$/,
		],
	],
	['Skills', [/^((?:.*\/)?SKILL\.md)$/]],
	[
		'Pages',
		[
			/^(.*\.html?)$/i,
			/^((?:.*\/)?\+?page\.(?:[jt]sx?|svelte))$/,
			/^((?:.*\/)?pages\/.*\.(?:[jt]sx|vue|svelte|astro))$/,
		],
	],
	['Examples', [/^((?:.*?\/)?(?:examples?|samples?|demos?|playground)(?:\/[^/]+(?=\/))?)\//i]],
	[
		'Tasks',
		[
			/^((?:.*\/)?(?:GNUmakefile|makefile|justfile|Taskfile\.ya?ml|Rakefile|package\.json|pyproject\.toml|build\.gradle(?:\.kts)?))$/i,
		],
	],
	['Guides', [/^((?:.*\/)?(?:README|USAGE|QUICK-?START|GETTING-?STARTED)\.\w+)$/i]],
];

/** Returns how many folders two paths have in common, counted from the root. */
function nearness(path, other) {
	const folders = other.split('/').slice(0, -1);
	const own = path.split('/');
	const first = folders.findIndex((folder, index) => folder !== own[index]);

	return first === -1 ? folders.length : first;
}

/**
 * Finds the ways in which a person can use a project, wherever they are in the repository.
 *
 * @param {string[]} paths Every file of the repository.
 * @param {string[]} changed The changed files, near which the first ones named are.
 * @returns {string[]} One line for each sort of use that the project has.
 */
export function findUses(paths, changed) {
	const usable = paths.filter((path) => !NOT_USED.includes(kindOf(path)));

	return USES.flatMap(([sort, patterns]) => {
		const names = new Set(
			usable.flatMap((path) => patterns.map((pattern) => pattern.exec(path)?.[1]).find(Boolean) ?? []),
		);
		const near = [...names]
			.map((name) => ({ name, near: Math.max(0, ...changed.map((path) => nearness(name, path))) }))
			.sort((a, b) => b.near - a.near)
			.map(({ name }) => name);

		if (near.length === 0) {
			return [];
		}

		const more = near.length - MOST_NAMED;

		return [`${sort}: ${near.slice(0, MOST_NAMED).join(', ')}${more > 0 ? ` and ${more} more` : ''}`];
	});
}
