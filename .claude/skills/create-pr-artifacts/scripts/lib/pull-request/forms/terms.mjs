// The terms that the pages explain in a glossary, for readers who write code and for those who do not, and their checks.
import { patternOf } from '../../../render/glossary/glossary.mjs';
import { SKILL_TERMS } from '../../../render/glossary/skill-terms.mjs';
import { partsOf, withoutMarkers } from '../../core/text/markers.mjs';
import { listOf } from './checker.mjs';
import { GRAPH_RULE, checkGraph } from './graph.mjs';
import { SAMPLE, checkSamples } from './samples.mjs';

/** The most terms of a run, the most other forms of one, and the most characters of each part. */
const MAX_TERMS = 12;
const MAX_FORMS = 4;
const MAX_NAME = 40;
const MAX_SIMPLE = 240;
const MAX_TECHNICAL = 300;
const MAX_EXAMPLE = 240;

/** The most characters in the title of a drawing and in one of its steps, and how many steps it has. */
const MAX_TITLE = 90;
const MAX_STEP = 200;
const STEPS = { fewest: 2, most: 6 };

/** Returns whether every part of a text names a source. */
const isProved = (text) => partsOf(text).every(({ ids }) => ids.length > 0);

/** Checks that the simple words of a term need no other term, and no code. */
function checkSimple(check, { term, simple }, path, terms) {
	const isForm = (form) => typeof form === 'string' && form.trim() !== '';
	const other = terms
		.filter((each) => each.term !== term && isForm(each.term))
		.find((each) => patternOf({ ...each, also: listOf(each.also).filter(isForm) }).test(simple));

	if (simple.includes('`')) {
		check.add(path, 'holds code, which somebody who writes none cannot read');
	}

	if (other) {
		check.add(path, `uses "${other.term}", which the glossary explains itself; say it without that term`);
	}
}

/** Checks the drawing of an idea, and the steps that light its parts one after the other. */
function checkDiagram(check, diagram, path, about) {
	check.keys(diagram, path, ['title', 'nodes', 'edges', 'groups', 'steps']);
	check.prose(diagram?.title, `${path}.title`, MAX_TITLE);
	checkGraph(check, diagram, path, { node: ['sample'], hasKinds: false });
	checkSamples(check, diagram, path);

	const ids = listOf(diagram?.nodes).map((node) => node?.id);

	check.list(diagram?.steps, `${path}.steps`, STEPS.fewest, STEPS.most).forEach((step, index) => {
		const at = `${path}.steps[${index}]`;

		check.keys(step, at, ['text', 'boxes']);
		check.statement(step.text, `${at}.text`, MAX_STEP, {
			beside: [{ known: 'It has to fit the drawing and the definition.' }],
			about,
		});
		check.list(step.boxes, `${at}.boxes`, 1, ids.length * 2).forEach((id) => {
			if (!ids.includes(id)) {
				check.add(`${at}.boxes`, `"${id}" is not the id of a node`);
			}
		});
	});
}

/** What to fill in, what the form does not show, and how it is checked. */
export const terms = {
	form: [{ term: '', also: [''], simple: '', technical: '', example: '', madeUp: true }],
	rules: [
		`\`terms\` explains each technical word or idea that the texts use and that somebody who writes no code would not know, up to ${MAX_TERMS} for the whole run. Every page lists those that it uses. Write the word as in the middle of a sentence; \`also\` holds other forms of it. \`simple\` explains it as to a five-year-old: everyday words, a comparison where one helps, no code and no other term. \`technical\` is the definition for a developer, and names the sources that a reader can go on with: official documentation as \`docs\`, a page of this project as \`quote\`, or the code where only this project gives the word its meaning. Open the page before you quote it. \`example\` is from this pull request, with a source, or is made up, with "madeUp":true. Leave \`terms\` out where every word is an everyday one. The pages explain these by themselves: ${SKILL_TERMS.map(({ term }) => term).join(', ')}.`,
		`A \`diagram\` in a term is optional. Draw one where words alone do not carry the idea, such as the layout of a file format, a queue, a protocol or something that changes its state: {"title": "", "nodes": [], "edges": [], "groups": [], "steps": [{"text": "", "boxes": ["id"]}]}. Its boxes are as in the other diagrams, without \`kind\`, and can hold a \`sample\` of made-up data, up to ${SAMPLE.lines} lines of ${SAMPLE.characters} characters. Each of the ${STEPS.fewest} to ${STEPS.most} \`steps\` says in up to ${MAX_STEP} characters what happens or what a part is, and lights its \`boxes\`, with the arrow from each to the next, so a box can stand there twice. The page says that it is a drawing of the idea and not of this project.`,
		GRAPH_RULE,
	],
	/** Checks the filled-in terms. */
	check(check, data, path) {
		const known = [...listOf(data).map((item) => item ?? {}), ...SKILL_TERMS];

		check.list(data, path, 0, MAX_TERMS).forEach((item, index) => {
			const at = `${path}[${index}]`;
			const { term, also = [], simple, technical, example, madeUp } = item;

			check.keys(item, at, [...Object.keys(terms.form[0]), 'diagram']);

			if (
				check.prose(term, `${at}.term`, MAX_NAME) &&
				known.filter((other) => String(other.term).toLowerCase() === term.toLowerCase()).length > 1
			) {
				check.add(`${at}.term`, `"${term}" is explained twice`);
			}

			check
				.list(also, `${at}.also`, 0, MAX_FORMS)
				.forEach((form, place) => check.prose(form, `${at}.also[${place}]`, MAX_NAME));

			if (
				check.statement(simple, `${at}.simple`, MAX_SIMPLE, {
					beside: [{ known: 'It is correct when it says the same as the technical definition.' }],
					about: term,
				})
			) {
				checkSimple(check, item, `${at}.simple`, known);
			}

			check.statement(technical, `${at}.technical`, MAX_TECHNICAL, { about: term });

			if (item.diagram !== undefined) {
				checkDiagram(check, item.diagram, `${at}.diagram`, term);
			}

			if (
				!check.statement(example, `${at}.example`, MAX_EXAMPLE, {
					beside: [
						{
							known: 'Without a source it is invented, and the page says so. It has to fit the definition.',
						},
					],
					about: term,
				})
			) {
				return;
			}

			if (madeUp !== true && !isProved(example)) {
				check.add(
					`${at}.example`,
					'has no source: name one after each sentence, or say that it is invented with "madeUp":true',
				);
			} else if (madeUp && withoutMarkers(example) !== example) {
				check.add(`${at}.madeUp`, 'is for an invented example, and this one names a source');
			}
		});
	},
};
