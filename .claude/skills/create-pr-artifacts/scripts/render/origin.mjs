// Says how an artifact was made: by which skill, with which AI model, and from what.
import { shortSha } from '../lib/core/short-sha.mjs';

const SOURCE = 'https://github.com/AlexJSully/AlexJSully-Portfolio';
const SKILL = `${SOURCE}/tree/main/.claude/skills/create-pr-artifacts`;

/** What each kind of artifact is called in a sentence, and what the model and the scripts each did. */
const KINDS = {
	'Visual diff': {
		noun: 'visual diff',
		shares: 'The model chose the states and wrote the text. Scripts ran both commits and took the screenshots.',
	},
	'Code tour': {
		noun: 'code tour',
		shares: 'The model chose the lines and wrote the text and any diagram. Scripts copied the code from GitHub.',
	},
	Architecture: {
		noun: 'architecture diagram',
		shares: 'The model wrote the text and chose the boxes and arrows. Scripts drew them.',
	},
	Contract: {
		noun: 'contract',
		shares: 'The model listed the changes and wrote the text. Scripts checked each name and signature against the code of its commit.',
	},
	Performance: {
		noun: 'performance report',
		shares: 'The model chose what to measure and wrote the text. Scripts ran the code and took every figure.',
	},
	'Network calls': {
		noun: 'network comparison',
		shares: 'The model chose the situations, made up the answers of the services and wrote the text. Scripts ran the code and recorded every call.',
	},
	'Bug fix': {
		noun: 'bug fix',
		shares: 'The model chose the situations, said what is right and wrote the text. Scripts ran both commits and checked what came out.',
	},
	'Data flow': {
		noun: 'data flow',
		shares: 'The model chose the stages, made up the records and wrote the text. Scripts ran both commits and compared every record.',
	},
	Demo: {
		noun: 'demo',
		shares: 'The model chose the steps and wrote the text. Scripts ran the code and recorded the video.',
	},
};

/**
 * Describes how an artifact was made.
 *
 * @param {import('./page.mjs').PullRequest} pr The pull request, with the model that filled in the data.
 * @param {keyof typeof KINDS} kind What the artifact is.
 * @param {{ link: (text: string, url: string) => string, text: (value: string) => string }} format Writes a link and
 *     escapes a value, in the language of the artifact.
 * @returns {string[]} Two paragraphs: how it was made, and the commit it is for.
 */
export function describeOrigin(pr, kind, { link, text }) {
	const { model = 'unknown', tool, effort } = pr.madeWith ?? {};
	const named = model.toLowerCase() === 'unknown' ? 'an AI model that did not give its name' : text(model);
	const compare = `https://github.com/${pr.repo}/compare/${pr.baseSha}...${pr.headSha}`;
	const { noun, shares } = KINDS[kind];

	return [
		[
			`Made with AI by the ${link('create-pr-artifacts', SKILL)} skill from ${link('AlexJSully/AlexJSully-Portfolio', SOURCE)}, using ${named}${tool ? ` in ${text(tool)}` : ''}${effort ? ` (${text(effort)} thinking effort)` : ''}.`,
			`This ${noun} covers pull request ${link(`${text(pr.repo)} #${pr.number}`, `https://github.com/${pr.repo}/pull/${pr.number}`)}, from commit ${link(`${shortSha(pr.baseSha)} to ${shortSha(pr.headSha)}`, compare)}.`,
			shares,
			'The text can hold mistakes, so check it against the code.',
		].join(' '),
		`Made for commit ${pr.headSha}. A later push needs a new one.`,
	];
}
