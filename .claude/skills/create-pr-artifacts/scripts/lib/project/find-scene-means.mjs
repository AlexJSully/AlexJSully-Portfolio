// Finds what a project already has to put its pages into one repeatable state, so that a comparison starts both commits
// from the same scene: test hooks, helpers, fixtures, scripts that set scenes, stories, URL parameters and saved data.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** How much of a project is read. */
const MAX_FILES = 6000;
const MAX_FILE_BYTES = 400_000;

/** How much is named: the most lines, the most names in one, and the characters of a condition. */
const MAX_LINES = 8;
const MOST_NAMED = 6;
const MAX_CONDITION = 110;

/** Folders that hold no code of the project's own. */
const SKIPPED = /^(?:node_modules|vendor|dist|build|out|target|coverage|venv|__pycache__)$|^\./;

const CODE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|html?|py|rb|php|go|rs|java|kt|cs|dart|ex|exs)$/;
const IS_TEST =
	/(?:^|\/)(?:tests?|__tests__|e2e|cypress|spec|integration|playwright)\/|[._-](?:test|spec|cy)\.|_test\.\w+$/i;
const IS_CASE = /[._-](?:test|spec|cy|stories)\.|_test\.\w+$|(?:^|\/)test_[^/]+$/i;
const IS_PAGE_TEST = /(?:^|\/)(?:e2e|cypress|playwright|integration|browser|system|features)\/|\.(?:e2e|cy)\./i;
const IS_STORY = /\.stories\.\w+$/;

/** A file or folder with made-up data. The first group is what to name. */
const FIXTURE =
	/^((?:.*\/)?(?:fixtures?|__fixtures__|seeds?|seeders|factories|testdata|test-data)(?=\/)|(?:.*\/)?seeds?\.\w+$)/i;

/** A script that prepares a scene for a picture or a video. */
const SCENE_SCRIPT =
	/(?:^|\/)(?:scripts?|tools?|bin)\/(?:.*[/._-])?(?:screenshots?|scenes?|captures?|record|demos?|videos?)[._-][^/]*$/i;

/** The name of a function that a file offers to others. */
const EXPORTED =
	/^(?:export\s+(?:default\s+)?(?:async\s+)?(?:function\*?|const|let)\s+|(?:async\s+)?def\s+|func\s+)([A-Za-z]\w*)/gm;

/** What a helper is called that puts a page into a state, or finds a thing in it. */
const SETS_SCENE =
	/seed|hold|still|settle|freeze|fixture|mock|fake|stub|place|screen|view|login|sign|reset|start|open|setup|state/i;

/** The same, for the ones that hold a page still or find a thing in it. */
const HOLDS_SCENE = /seed|hold|still|settle|freeze|fixture|onScreen|place/i;

/** An object that a page offers to its tests, such as `window.__STORE = store`. */
const HOOK = /\b(?:window|globalThis)(?:\.|\[['"])(__\w+|\w*(?:test|debug|e2e)\w*)(?:['"]\])?\s*=(?!=)/gi;

const PARAMETER =
	/(?:searchParams|URLSearchParams\([^)\n]*\)|[pP]arams|query|request\.args|request\.GET)\.(?:get|has)\(\s*['"]([\w:.-]+)['"]/g;
const SAVED = /\b(?:localStorage|sessionStorage)\.(?:getItem|setItem)\(\s*['"`]([\w:.-]+)['"`]/g;

/** Lists the paths of the files under a folder that may hold code of the project's own. */
function listFiles(root) {
	const paths = [];
	const waiting = [''];

	while (waiting.length > 0 && paths.length < MAX_FILES) {
		const folder = waiting.shift();

		for (const entry of readdirSync(join(root, folder), { withFileTypes: true })) {
			const path = folder ? `${folder}/${entry.name}` : entry.name;

			if (entry.isDirectory() && !SKIPPED.test(entry.name)) {
				waiting.push(path);
			} else if (entry.isFile()) {
				paths.push(path);
			}
		}
	}

	return paths;
}

/** Returns the items that pass a test before the others, each group in its order. */
const first = (items, test) => [...items.filter(test), ...items.filter((item) => !test(item))];

/** Returns names without repeats, and how many more there are than are named. */
function some(names) {
	const each = [...new Set(names)];
	const more = each.length - MOST_NAMED;

	return `${each.slice(0, MOST_NAMED).join(', ')}${more > 0 ? ` and ${more} more` : ''}`;
}

/** Returns the condition around a line, such as the flag that turns a test hook on, or an empty text. */
function conditionAt(text, index) {
	const before = text.slice(0, index).split('\n').slice(-6);
	const line = before.findLast((each) => /\bif\s*\(/.test(each));
	const condition = line && /\bif\s*\((.*)\)\s*\{?/.exec(line)?.[1];

	return condition && /\benv\b|DEV|MODE|debug|test|e2e/i.test(condition) ? condition.slice(0, MAX_CONDITION) : '';
}

/** Collects the first group of every match, in code that is no test. */
const collect = (sources, pattern) =>
	sources.flatMap(({ text }) => [...text.matchAll(pattern)].map(([, name]) => name));

/** Names the test hooks of the pages, with where one is and what turns them on. */
function findHooks(sources) {
	const hooks = sources.flatMap(({ path, text }) =>
		[...text.matchAll(HOOK)].map((match) => ({
			name: `window.${match[1]}`,
			path,
			condition: conditionAt(text, match.index),
		})),
	);

	if (hooks.length === 0) {
		return [];
	}

	const switched = hooks.filter(({ condition }) => condition);
	const shown = switched.length > 0 ? switched : hooks;
	const [{ condition }] = shown;

	return [
		`Test hooks: ${some(shown.map(({ name }) => name))} in ${some(shown.map(({ path }) => path))}${condition ? `, only when \`${condition}\`` : ''}`,
	];
}

/** Names the functions that tests share, those that set a scene first. */
function findHelpers(root, paths) {
	return paths
		.filter((path) => IS_TEST.test(path) && !IS_CASE.test(path) && CODE.test(path) && !FIXTURE.test(path))
		.map((path) => {
			const names = [...readFileSync(join(root, path), 'utf8').matchAll(EXPORTED)].map(([, name]) => name);

			const setting = names.filter((name) => SETS_SCENE.test(name) && /[a-z]/.test(name));

			return { path, names: first(setting, (name) => HOLDS_SCENE.test(name)) };
		})
		.filter(({ names }) => names.length > 0)
		.sort((one, other) => other.names.length - one.names.length)
		.slice(0, 2)
		.map(({ path, names }) => `Test helpers in ${path}: ${some(names)}`);
}

/**
 * Finds what a project has to put a page into one state again and again.
 *
 * @param {string} root The folder with the project's code.
 * @param {string[]} changed Paths of the files that the pull request changes, the ones that matter most first.
 * @returns {string[]} Up to eight lines, each with one sort of means and where it is. Empty when there are none.
 */
export function findSceneMeans(root, changed) {
	if (!existsSync(root)) {
		return [];
	}

	const paths = listFiles(root);
	const sources = paths
		.filter((path) => CODE.test(path) && !IS_TEST.test(path) && statSync(join(root, path)).size <= MAX_FILE_BYTES)
		.map((path) => ({ path, text: readFileSync(join(root, path), 'utf8') }));
	const line = (sort, names) => (names.length > 0 ? [`${sort}: ${some(names)}`] : []);

	return [
		...line(
			'Tests of a page that the pull request changes',
			changed.filter((path) => IS_CASE.test(path) && IS_PAGE_TEST.test(path) && paths.includes(path)),
		),
		...findHooks(sources),
		...findHelpers(root, paths),
		...line(
			'Scripts that set scenes',
			paths.filter((path) => SCENE_SCRIPT.test(path) && CODE.test(path)),
		),
		...line('Made-up data', paths.map((path) => FIXTURE.exec(path)?.[1]).filter(Boolean)),
		...line(
			'Stories',
			first(
				paths.filter((path) => IS_STORY.test(path)),
				(path) => changed.includes(path),
			),
		),
		...line('URL parameters', collect(sources, PARAMETER)),
		...line('Saved data', collect(sources, SAVED)),
	].slice(0, MAX_LINES);
}
