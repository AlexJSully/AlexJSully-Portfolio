// The scene that every page of the data starts from, and its checks.
import { checkCommand } from './checker.mjs';
import { checkInput } from './input.mjs';

/** The most characters of each part, and the most things. */
const MAX_ABOUT = 200;
const MAX_STORED = 4000;
const MAX_SET = 6000;
const MAX_EXPRESSION = 500;
const MAX_NAME = 40;
const MAX_THINGS = 8;

/** A name that no selector looks like, so that a step says which of the two it means. */
const THING_NAME = /^(?:the|a|an|one|its) [\p{L}\d][\p{L}\d ,'-]*$/iu;

/**
 * Returns the names of the things that steps may use.
 *
 * @param {any} scene The scene of the data file, if it has one.
 * @returns {string[]} The names.
 */
export const thingsOf = (scene) => (scene?.things && typeof scene.things === 'object' ? Object.keys(scene.things) : []);

/**
 * Returns what puts a page into the scene, as evidence for what a text says of that page.
 *
 * @param {any} scene The scene of the data file, if it has one.
 * @returns {{ form: object }[]} One piece of evidence, or none without a scene.
 */
export function setupOf(scene) {
	if (!scene) {
		return [];
	}

	const { store, set, ready, start } = scene;

	return [{ form: { store, set, ready, start } }];
}

/** Checks values that are each stored or evaluated under a name. */
function checkTexts(check, values, path, max) {
	if (typeof values !== 'object' || values === null || Array.isArray(values)) {
		check.add(path, 'must be an object with a text for each name');

		return;
	}

	for (const [name, text] of Object.entries(values)) {
		check.text(text, `${path}.${name}`, max);
	}
}

/** What to fill in, what the form does not show, and how it is checked. */
export const scene = {
	form: {
		about: '',
		synthetic: true,
		files: [],
		start: '',
		store: {},
		set: '',
		ready: '',
		things: { 'the depot': '' },
		moved: '',
	},
	rules: [
		`\`scene\` puts every page that an artifact opens into one state before the first step, on both commits. Give it when steps act on a picture, such as a canvas, a map or a chart, or when the state is random, saved or slow to reach. Else leave it out. It makes a comparison fair: both commits start from the same state, and each step touches the same thing on both. Open the tests that the pull request changes first, because they often set up its very situation. \`about\` tells the reader what is put in place. \`synthetic\` is true for data that you wrote, which the page then says, and false for what the project's own \`files\` put there. Never put saved data of a person or an account in place. Take the rest from the project's own tests and scripts: \`start\` serves the build or mode with the test hooks, with {port}; \`store\` is saved data by key; \`set\` is a script that puts the same data and view in place and holds them still; \`ready\` is an expression that is true once it is. \`things\` names up to ${MAX_THINGS} targets, each with an expression of its place in the window now, as an element or {x, y} in CSS pixels. A step takes the name as its selector, and a drag also as its value.`,
		'`build` refuses a visual diff, a demo or a performance `page` whose things start in different places, or whose step touches something else on base. It does not compare the starts of a `network` or `bug-fix` page. Give `moved` only when the change itself moves them. When nothing can line the two up, skip that artifact and say why.',
	],
	/** Checks the filled-in scene. */
	async check(check, data, path, { getFile }) {
		check.keys(data, path, Object.keys(scene.form));

		const { store, set, ready, start } = data;

		check.statement(data.about, `${path}.about`, MAX_ABOUT, { beside: setupOf(data) });
		await checkInput(check, data, { synthetic: `${path}.synthetic`, files: `${path}.files` }, getFile);

		if (data.start) {
			checkCommand(check, data.start, `${path}.start`);
		}

		checkTexts(check, data.store ?? {}, `${path}.store`, MAX_STORED);
		checkTexts(check, data.things ?? {}, `${path}.things`, MAX_EXPRESSION);

		for (const [field, max] of [
			['set', MAX_SET],
			['ready', MAX_EXPRESSION],
		]) {
			if (data[field]) {
				check.text(data[field], `${path}.${field}`, max);
			}
		}

		if (data.moved) {
			check.statement(data.moved, `${path}.moved`, MAX_ABOUT);
		}

		const names = thingsOf(data);

		if (names.length > MAX_THINGS) {
			check.add(`${path}.things`, `has ${names.length} names, and up to ${MAX_THINGS} are allowed`);
		}

		for (const name of names) {
			if (!THING_NAME.test(name) || name.length > MAX_NAME) {
				check.add(
					`${path}.things.${name}`,
					`must be named as a reader would say it, with an article and up to ${MAX_NAME} characters, such as "the depot"`,
				);
			}
		}

		if (names.length === 0 && !data.set && Object.keys(data.store ?? {}).length === 0) {
			check.add(path, 'puts nothing in place; give it `store`, `set` or `things`, or leave it out');
		}
	},
};
