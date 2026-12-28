// Checks that each scene of a demo shows something that the base commit does not, so that a demo is never a tour.
import { compareLooks, compareText, playOnce } from '../browser/compare-scenes.mjs';
import { CliError } from '../core/cli-error.mjs';
import { prepareScenes } from './prepare-scenes.mjs';

/** Kinds of scenes that are compared by what they print. */
const PRINTED = ['cli', 'lines'];

/** Kinds of scenes that lead to the change, and are the same on both commits. */
const LEADS_IN = ['text', 'input'];

/**
 * How a demo keeps and removes files, and stops servers.
 *
 * @typedef {Pick<Parameters<typeof prepareScenes>[3], 'removeLater' | 'sites' | 'offCamera'> & { reset: (side: string) => void }} DemoOptions
 */

/**
 * What the comparison with base found.
 *
 * @typedef {object} Proof
 * @property {string} summary Where each scene first differs, for the person who reviews the demo.
 * @property {string[]} notes What the demo's text says about it.
 */

const firstLine = (text) => text.split('\n')[0];

/** Names a scene as the data file does. */
const nameOf = (scenes, index) => `scene ${index + 1} ("${scenes[index].title}")`;

/** Names the scenes whose result passes a test. A result is `null` when base shows the same. */
const namesWith = (scenes, results, test) =>
	[...results].filter(([index, result]) => test(result, scenes[index])).map(([index]) => nameOf(scenes, index));

/**
 * Takes a command that prints the same on base for shown when a file that it made differs, since what the change alters
 * is then in the file. Of several commands that wrote the file, only the last one counts.
 */
function creditCommands(scenes, results, head) {
	for (const [index, result] of results) {
		const { kind, file } = scenes[index];

		if (kind === 'file' && result && !result.isUnproven) {
			const maker = head.slice(0, index).findLastIndex(({ made }) => made?.includes(file));

			if (results.get(maker) === null) {
				results.set(maker, { where: 'in the file that it makes' });
			}
		}
	}
}

/** Throws when a scene that has to show the change is the same without it. */
function requireDifferences(scenes, results) {
	const same = namesWith(scenes, results, (result) => result === null);

	if (same.length > 0) {
		throw new CliError(
			`${same.join(', ')} ${same.length === 1 ? 'is' : 'are'} the same on the base commit at every step, so nothing there shows what the pull request changes. Remove ${same.length === 1 ? 'it' : 'them'}, or change the steps so that they reach the difference that \`shows\` names. Only when no still picture or output can show a real change, add "sameBefore" with the reason`,
		);
	}
}

/** Throws when the input that a scene shows is another one on base, because what base prints then differs for that reason. */
function requireSameInput(scenes, base, head) {
	const other = head.findIndex(
		({ kind, opened }, index) => kind === 'input' && JSON.stringify(opened) !== JSON.stringify(base[index].opened),
	);

	if (other !== -1) {
		throw new CliError(
			`${nameOf(scenes, other)} shows files that are not the same on the base commit, so a difference after it says nothing about the change. Give the demo its own copy of the input in \`files\`, in a folder that neither commit has`,
		);
	}
}

/** Throws when head could not play a scene again, because the comparison then ended before it found anything. */
function requireRepeats(scenes, results) {
	const stuck = [...results]
		.filter(([, { isUnproven }]) => isUnproven)
		.map(([index, { where }]) => `${nameOf(scenes, index)} cannot be compared with the base commit: ${where}`);

	if (stuck.length > 0) {
		throw new CliError(
			`${stuck.join('. ')}. The step worked when the scene was filmed, so an earlier play used up what it needs, or it does not work every time. Add steps or a command before it that put this back, or show the change with something that can be used again`,
		);
	}
}

/** Throws when several pages only look different, because a viewer who never sees base cannot tell that from a tour. */
function requireUse(scenes, results) {
	const pages = namesWith(scenes, results, ({ isRestyled }, { kind }) => isRestyled && kind === 'ui');

	if (pages.length > 1) {
		throw new CliError(
			`${pages.join(', ')} only look different: every step does the same on the base commit, so they are a tour in which nobody sees what changed. Remove them and leave the looks to the visual diff, or make the demo of the one that shows the change best, with "compare":true to play base beside head`,
		);
	}
}

/**
 * The scenes on the base commit.
 *
 * @typedef {object} BaseScenes
 * @property {Awaited<ReturnType<typeof prepareScenes>>} ready The scenes, where a file that base does not make says why.
 * @property {() => ReturnType<typeof prepareScenes>} again Prepares them once more, from the same files as the first time.
 */

/**
 * Gets the scenes of a demo ready on the base commit.
 *
 * @param {import('./live.mjs').Live} live The running application.
 * @param {import('./film-demo.mjs').DemoScene[]} scenes The scenes.
 * @param {DemoOptions} options How to keep and remove files, and stop servers.
 * @returns {Promise<BaseScenes>} The scenes.
 * @throws {CliError} When base cannot run a command, or serve a page.
 */
export async function prepareBase(live, scenes, options) {
	const orElse = (error) => ({ kind: 'unable', reason: firstLine(error.message) });
	const prepare = () => prepareScenes(live, scenes, 'base', { ...options, orElse });

	return {
		ready: await prepare(),
		again: () => {
			options.reset('base');

			return prepare();
		},
	};
}

/** Says that nothing was compared: `about` describes base to the reviewer, and `note` explains it in the demo's text. */
const notCompared = (about, note) => ({ summary: `not compared with the base commit, which ${about}`, notes: [note] });

/** The same for a base commit that could not be used, with the first line of the reason. */
const notUsable = (what, reason) =>
	notCompared(
		`${what}: ${firstLine(reason)}`,
		`The scenes were not compared with the code before the pull request, because it ${what}.`,
	);

/**
 * Plays the scenes of a demo on the base commit as well, and finds where each first differs.
 *
 * @param {import('./live.mjs').Live} live The running application.
 * @param {import('./film-demo.mjs').DemoScene[]} scenes The scenes.
 * @param {{ head: Awaited<ReturnType<typeof prepareScenes>>, base?: BaseScenes, wasFilmed?: boolean }} ready The same scenes,
 *     ready on the head commit, on base when they are already, and whether they were filmed on head alone. Base then plays
 *     them once as well, so that both servers have seen the same.
 * @param {DemoOptions} options How to keep and remove files, and stop servers.
 * @param {{ width: number, height: number }} [size] Size that the pages are filmed at.
 * @returns {Promise<Proof>} What was found.
 * @throws {CliError} When a scene that has to show the change is the same on both commits or cannot be played again, when
 *     several pages only look different, or when base cannot be prepared.
 */
export async function proveScenes(live, scenes, { head, base, wasFilmed = false }, options, size) {
	if (live.lacksProject('base')) {
		return notCompared(
			'does not have this project',
			'The code before the pull request does not have this project, so there was nothing to compare with.',
		);
	}

	const failure = live.failureOf('base');

	if (failure) {
		return notUsable('did not build', failure);
	}

	let prepared = base;

	try {
		prepared ??= await prepareBase(live, scenes, options);
	} catch (error) {
		if (!(error instanceof CliError) || error.isPreparation) {
			throw error;
		}

		return notUsable('did not run', error.message);
	}

	const { ready, again } = prepared;

	requireSameInput(scenes, ready, head);

	const isCompared = ({ shows, sameBefore }) => Boolean(shows) && !sameBefore;
	const found = new Map();
	let repeated;
	const showAgain = async (index) => {
		repeated ??= again();

		const { [index]: shown } = await repeated;

		if (shown.kind !== ready[index].kind) {
			throw new CliError(
				`${nameOf(scenes, index)} cannot be compared: the base commit could not show it a second time: ${shown.reason}. Let its commands do the same every time they run`,
			);
		}

		return shown;
	};
	const looks = [];
	const texts = [];

	for (const [index, scene] of scenes.entries()) {
		const [before, after] = [ready[index], head[index]];
		const compared = isCompared(scene);

		if (before.kind !== after.kind) {
			if (compared) {
				found.set(index, { where: `the base commit cannot show it: ${before.reason}` });
			}
		} else if (!PRINTED.includes(after.kind) && !LEADS_IN.includes(after.kind)) {
			looks.push({ index, base: before, head: after, compared });
		} else if (compared) {
			texts.push({ index, base: before, head: after });
		}
	}

	if (looks.some(({ compared }) => compared)) {
		if (wasFilmed) {
			await playOnce(
				live.browser,
				looks.map((look) => look.base),
				size,
			);
		}

		const differences = await compareLooks(live.browser, looks, size);

		looks.forEach(({ index, compared }, place) => compared && found.set(index, differences[place]));
	}

	// Texts come after the pages, because showing them again makes the files anew that the pages come from.
	for (const { index, base: before, head: after } of texts) {
		const where = await compareText(before, after, () => showAgain(index));

		found.set(index, where && { where });
	}

	const results = new Map([...found].sort(([first], [second]) => first - second));

	creditCommands(scenes, results, head);
	requireDifferences(scenes, results);
	requireRepeats(scenes, results);
	requireUse(scenes, results);

	return {
		summary: [...results]
			.map(([index, { where }]) => `${nameOf(scenes, index)} first differs: ${where}`)
			.join('; '),
		notes: [
			...(results.size > 0
				? [
						'The same scenes were also played on the code before the pull request, to check that they show a difference.',
					]
				: []),
			...scenes
				.filter(({ sameBefore }) => sameBefore)
				.map(({ title, sameBefore }) => `"${title}" looks the same before the pull request: ${sameBefore}`),
		],
	};
}
