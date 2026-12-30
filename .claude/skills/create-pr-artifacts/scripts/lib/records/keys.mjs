// Says when what is done can stay: a page while nothing about it changes, and what was measured while only words change.
import { MARKER } from '../core/text/markers.mjs';
import { sumOf } from './record.mjs';

/** Whether a statement is repeated by what was recorded. The video of a demo and the notes about it hold all but two. */
const isRecorded = (name, path) => name === 'demo' && !['demo.summary', 'demo.chosen'].includes(path);

/**
 * Returns the keys that lead to a value in the data.
 *
 * @param {string} path Its path, such as `architecture.walk[0].before`.
 * @returns {string[]} The keys, from the outside in.
 */
export const keysOnPath = (path) =>
	path
		.replace(/\[(\d+)\]/g, '.$1')
		.split('.')
		.filter(Boolean);

/** Returns a copy of a value without the texts at some paths, each of which starts with `root`. */
function without(value, root, paths) {
	const copy = structuredClone(value);

	for (const path of paths) {
		const keys = keysOnPath(path.slice(root.length));
		const last = keys.pop();
		const parent = keys.reduce((inner, key) => inner?.[key], copy);

		if (typeof parent?.[last] === 'string') {
			parent[last] = null;
		}
	}

	return copy;
}

/**
 * Returns the sources that the texts of an artifact name.
 *
 * @param {any[]} texts What holds the texts.
 * @param {Record<string, import('../../render/page/sources.mjs').Source>} sources All sources.
 * @returns {Record<string, import('../../render/page/sources.mjs').Source>} The ones that are named.
 */
export function namedSources(texts, sources) {
	const named = new Set([...JSON.stringify(texts).matchAll(MARKER)].map(([, id]) => id));

	return Object.fromEntries(Object.entries(sources).filter(([id]) => named.has(id)));
}

/**
 * Returns what identifies the data of an artifact.
 *
 * @param {string} name The artifact.
 * @param {Record<string, any>} run The run, with what this artifact takes.
 * @param {Record<string, any>} form The filled-in form.
 * @param {string[]} statements The paths of the texts that a page states as facts.
 * @returns {{ key: string, measureKey: string }} `key` changes with anything on the page. `measureKey` stays the same when
 *     only a statement is worded differently.
 */
export function keysOf(name, run, form, statements) {
	const { app, added, madeWith, headSha, look, site, screen, scene, sources, terms } = run;
	const sum = (...parts) => sumOf(JSON.stringify(parts));
	// That a user asked for an artifact is no statement, and nothing that is recorded depends on it.
	const free = [...statements, `${name}.chosen`].filter((path) => !isRecorded(name, path));
	const startingWith = (start) => free.filter((path) => path.startsWith(`${start}.`));

	return {
		key: sum(form, app, added, madeWith, headSha, look, site, screen, scene, sources, terms),
		measureKey: sum(
			without(form, name, startingWith(name)),
			app,
			added,
			headSha,
			look,
			screen,
			scene && without(scene, 'scene', startingWith('scene')),
		),
	};
}
