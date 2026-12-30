// What a change can be about, and what is then worth measuring and showing.
import { NOT_REVIEWED, kindOf } from './applicability.mjs';

/** The most subjects that one change has. */
const MAX_SUBJECTS = 2;

/** The least share of the changed lines that a subject needs to be suggested. */
const LEAST_SHARE = 0.3;

/** What to consider for each subject, by the artifact it is for. */
const ADVICE = {
	game: {
		performance:
			'`page` with `"figures":["frames"]`, for the frame rate, the slowest frames, the work per frame and the memory, while `steps` play the changed part for some seconds. An engine that runs outside a browser reports through a `command` that prints `measure Frame rate: 58 fps`. Without one, say that frames were not measured.',
		demo: 'play the changed part.',
	},
	data: {
		performance:
			'time and peak memory of a `command` of the project on synthetic input, the size of its `outputFiles`, and the rows or bytes it reads.',
		demo: 'the input, the run, and the output opened.',
		architecture:
			'the `data` diagram, with `ends` where something goes in and a result comes out, and `recorded` with a synthetic record that the changed rule lets through, one that it alters, refuses or leaves out, and one that it does not apply to.',
	},
	interface: {
		performance:
			'`page` with the `steps` that use the changed part, and the `figures` it can alter, such as `response` to an action or `shift` of the layout.',
		demo: 'the page in use.',
	},
	service: {
		performance:
			'a `request`, for the time and size of its answer, and the queries that it makes, counted by a local stand-in.',
		network: 'a service that fails, answers late, or is asked twice, where the change says what then happens.',
		demo: 'a request and its answer.',
	},
	tool: {
		performance: 'a `command`, for its time, processor time and peak memory.',
		demo: 'the command as its user types it, and what it makes.',
	},
	build: {
		performance: 'the time of the build `command`, and the size of what it makes.',
		demo: 'often none, when people get the same.',
	},
	ai: {
		performance: 'model calls and tokens, counted by a local stand-in.',
		demo: 'the feature, with a stand-in for the model.',
	},
	other: {},
};

/** Names of the subjects. */
export const SUBJECTS = Object.keys(ADVICE);

/** What the path of a file, or a line that the change adds or removes, says about its subject. */
const SIGNS = {
	game: {
		path: /(?:^|[/_.-])(?:games?|gameplay|levels?|sprites?|enem(?:y|ies)|physics|player|tilemaps?)(?:[/_.-]|$)|\.(?:unity|prefab|gd|tscn|uasset|umap|glsl|wgsl|shader)$/i,
		line: /\b(?:phaser|pixi\.js|babylonjs|deltaTime|FixedUpdate|MonoBehaviour|_physics_process|pygame|spritesheet|game_?(?:state|loop|object|scene|engine|world|over))\b/i,
	},
	data: {
		path: /(?:^|[/_.-])(?:pars(?:e|er|ers|ing)|import(?:er|ers)?|export(?:er|ers)?|load(?:er|ers)?|reader|writer|migrations?|schemas?|etl|pipelines?|transform(?:er|ers|s)?|convert(?:er|ers)?|serializ\w+|archive|dataset)(?:[/_.-]|$)|\.(?:sql|parquet|ipynb)$/i,
		line: /\b(?:JSON\.parse|json\.(?:loads?|Unmarshal|NewDecoder)|read_csv|DataFrame|ALTER TABLE|CREATE TABLE)\b/,
	},
	service: {
		path: /(?:^|[/_.-])(?:api|routes?|routers?|controllers?|handlers?|endpoints?|middleware|servers?|services?)(?:[/_.-]|$)|\.(?:graphql|proto)$/i,
	},
	tool: { path: /(?:^|\/)(?:bin|cli|cmd|commands?|scripts)\/|(?:^|[/_.-])cli(?:[/_.-]|$)/i },
	ai: {
		path: /(?:^|[/_.-])(?:llms?|prompts?|embeddings?|agents?)(?:[/_.-]|$)/i,
		line: /\b(?:openai|anthropic|langchain|max_tokens|system_prompt)\b/i,
	},
};

/** Kinds of files that say their subject by themselves. */
const SUBJECT_OF_KIND = { ui: 'interface', manifest: 'build', lockfile: 'build', infrastructure: 'build' };

/** Kinds of files that say nothing about what a change is about. */
const SILENT = [...NOT_REVIEWED.filter((kind) => kind !== 'lockfile'), 'test', 'docs', 'tooling'];

/** Returns the lines that a patch adds or removes. */
const changedText = (patch = '') =>
	patch
		.split('\n')
		.filter((line) => /^[+-]/.test(line))
		.join('\n');

/** Returns the subjects that one file speaks for. */
function subjectsOf({ path, patch }, kind) {
	const text = changedText(patch);
	const signs = Object.entries(SIGNS)
		.filter(([, { path: named, line }]) => named.test(path) || line?.test(text))
		.map(([subject]) => subject);

	return [...signs, ...(SUBJECT_OF_KIND[kind] ? [SUBJECT_OF_KIND[kind]] : [])];
}

/**
 * Guesses what a change is about from the names and the changed lines of its files. The reader of the diff decides.
 *
 * @param {import('./github.mjs').ChangedFile[]} files The changed files.
 * @returns {string[]} One or two names of {@link SUBJECTS}, the one with the most changed lines first.
 */
export function suggestSubjects(files) {
	const lines = {};
	let all = 0;

	for (const file of files) {
		const kind = kindOf(file.path);

		if (SILENT.includes(kind)) {
			continue;
		}

		// The size of a lockfile says nothing about how much of the change it is.
		const weight = kind === 'lockfile' ? 1 : file.additions + file.deletions;

		all += weight;
		subjectsOf(file, kind).forEach((subject) => (lines[subject] = (lines[subject] ?? 0) + weight));
	}

	const found = Object.entries(lines)
		.filter(([, count]) => count > 0 && count >= all * LEAST_SHARE)
		.sort(([, a], [, b]) => b - a)
		.map(([subject]) => subject);

	return found.length > 0 ? found.slice(0, MAX_SUBJECTS) : ['other'];
}

/**
 * Checks what a change is said to be about.
 *
 * @param {import('./forms/checker.mjs').Checker} check Collects the problems.
 * @param {unknown} about The names.
 * @param {string} path Their path in the data.
 */
export function checkSubjects(check, about, path) {
	check.list(about, path, 1, MAX_SUBJECTS).forEach((subject, index) => {
		if (!SUBJECTS.includes(subject)) {
			check.add(`${path}[${index}]`, `must be one of ${SUBJECTS.join(', ')}`);
		}
	});
}

/**
 * Returns what is worth considering for a change, for the artifacts that could apply.
 *
 * @param {string[]} about What the change is about.
 * @param {string[]} applies The artifacts.
 * @returns {string[]} Lines to print, or none.
 */
export function adviceFor(about, applies) {
	const lines = about.flatMap((subject) =>
		Object.entries(ADVICE[subject])
			.filter(([name]) => applies.includes(name))
			.map(([name, text]) => `- ${subject}, ${name}: ${text}`),
	);

	return lines.length > 0
		? [
				`The change is about ${about.join(' and ')}. A menu, not a checklist: take only what a behaviour above can change, and keep it when both commits come out the same.`,
				...lines,
			]
		: [];
}

/**
 * Returns what to ask about artifacts that lack what their subject usually has. Each has good answers, so nothing is refused.
 *
 * @param {Record<string, any>} data The data file, without a mistake.
 * @returns {string[]} The questions, or none.
 */
export function questionsAbout({ change, architecture, performance }) {
	const { about } = change;
	const isMade = (form) => Boolean(form) && !form.skip;
	const hasFrames = (form) => form.page?.figures?.includes('frames') || /\bfps\b/.test(JSON.stringify(form));
	const questions = [];

	if (about.includes('game') && isMade(performance) && !hasFrames(performance)) {
		questions.push(
			'The change is about a game, and no frame rate was measured. Can the change alter what happens in a frame? If so, add `"figures":["frames"]` to `page`. If not, leave it.',
		);
	}

	if (about.includes('data') && isMade(architecture) && architecture.data.skip) {
		questions.push(
			'The change is about data, and the architecture has no data diagram. Is the data the same at every place, for the input that the change treats differently? If not, add the diagram.',
		);
	}

	return questions;
}
