// Checks that each scene of a demo shows something that the base commit does not, so that a demo is never a tour.
import { existsSync } from 'node:fs';
import { compareLooks, compareText } from '../browser/compare-scenes.mjs';
import { CliError } from '../core/cli-error.mjs';
import { appDir } from '../project/workspace.mjs';
import { prepareScenes } from './prepare-scenes.mjs';

/** Kinds of scenes that are compared by what they print. */
const PRINTED = ['cli', 'lines'];

/**
 * How a demo keeps and removes files, and stops servers.
 *
 * @typedef {Pick<Parameters<typeof prepareScenes>[3], 'removeLater' | 'sites'> & { keepFiles: (side: string) => () => void }} DemoOptions
 */

/**
 * What the comparison with base found.
 *
 * @typedef {object} Proof
 * @property {string} summary Where each scene first differs, for the person who reviews the demo.
 * @property {string[]} notes What the demo's text says about it.
 */

/** Names a scene as the data file does. */
const nameOf = (scenes, index) => `scene ${index + 1} ("${scenes[index].title}")`;

/** Throws when a scene that has to show the change is the same without it. */
function requireDifferences(scenes, differences) {
	const same = scenes.flatMap((_, index) => (differences.get(index) === null ? [nameOf(scenes, index)] : []));

	if (same.length > 0) {
		throw new CliError(
			`${same.join(', ')} ${same.length === 1 ? 'is' : 'are'} the same on the base commit at every step, so nothing there shows what the pull request changes. Remove ${same.length === 1 ? 'it' : 'them'}, or change the steps so that they reach the difference that \`shows\` names. Only when no still picture or output can show a real change, add "sameBefore" with the reason`,
		);
	}
}

/** Throws when head could not play a scene again, because the comparison then ended before it found anything. */
function requireRepeats(scenes, unproven) {
	const stuck = [...unproven].map(
		([index, where]) => `${nameOf(scenes, index)} cannot be compared with the base commit: ${where}`,
	);

	if (stuck.length > 0) {
		throw new CliError(
			`${stuck.join('. ')}. The step worked when the scene was filmed, so an earlier play used up what it needs, or it does not work every time. Add steps or a command before it that put this back, or show the change with something that can be used again`,
		);
	}
}

/** Throws when several pages only look different, because a viewer who never sees base cannot tell that from a tour. */
function requireUse(scenes, restyled) {
	const pages = [...restyled].filter((index) => scenes[index].kind === 'ui').map((index) => nameOf(scenes, index));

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
 * @property {Awaited<ReturnType<typeof prepareScenes>>} ready The scenes, where one that base cannot show says why.
 * @property {() => ReturnType<typeof prepareScenes>} again Prepares them once more, from the same files as the first time.
 */

/**
 * Gets the scenes of a demo ready on the base commit.
 *
 * @param {import('./live.mjs').Live} live The running application.
 * @param {import('./film-demo.mjs').DemoScene[]} scenes The scenes.
 * @param {DemoOptions} options How to keep and remove files, and stop servers.
 * @returns {Promise<BaseScenes>} The scenes.
 */
export async function prepareBase(live, scenes, options) {
	const orElse = (error) => ({ kind: 'unable', reason: error.message.split('\n')[0] });
	const prepare = () => prepareScenes(live, scenes, 'base', { ...options, orElse });
	const putBack = scenes.some(({ kind }) => kind === 'cli') ? options.keepFiles('base') : () => {};

	return {
		ready: await prepare(),
		again: () => {
			putBack();

			return prepare();
		},
	};
}

/**
 * Plays the scenes of a demo on the base commit as well, and finds where each first differs.
 *
 * @param {import('./live.mjs').Live} live The running application.
 * @param {import('./film-demo.mjs').DemoScene[]} scenes The scenes.
 * @param {{ head: Awaited<ReturnType<typeof prepareScenes>>, base?: BaseScenes }} ready The same scenes, ready on the head
 *     commit, and on base when they are already.
 * @param {DemoOptions} options How to keep and remove files, and stop servers.
 * @param {{ width: number, height: number }} [size] Size that the pages are filmed at.
 * @returns {Promise<Proof>} What was found.
 * @throws {CliError} When a scene that has to show the change is the same on both commits or cannot be played again, or
 *     when several pages only look different.
 */
export async function proveScenes(live, scenes, { head, base }, options, size) {
	const reason = live.failureOf('base');

	if (reason) {
		return {
			summary: `not compared with the base commit, which did not build: ${reason.split('\n')[0]}`,
			notes: ['The scenes were not compared with the code before the pull request, because it did not build.'],
		};
	}

	if (!existsSync(appDir(live.run, 'base'))) {
		return {
			summary: 'not compared with the base commit, which does not have this project',
			notes: [
				'The code before the pull request does not have this project, so there was nothing to compare with.',
			],
		};
	}

	const isCompared = ({ shows, sameBefore }) => Boolean(shows) && !sameBefore;
	const differences = new Map();
	const restyled = new Set();
	const unproven = new Map();
	const { ready, again } = base ?? (await prepareBase(live, scenes, options));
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

		if (before.kind !== after.kind) {
			differences.set(index, `the base commit cannot show it: ${before.reason ?? `it is ${before.kind} there`}`);
		} else if (!PRINTED.includes(after.kind) && after.kind !== 'text') {
			looks.push({ index, base: before, head: after, compared: isCompared(scene) });
		} else if (isCompared(scene)) {
			texts.push({ index, base: before, head: after });
		}
	}

	if (looks.some(({ compared }) => compared)) {
		const found = await compareLooks(live.browser, looks, size);

		looks.forEach(({ index, compared }, place) => {
			differences.set(index, found[place]?.where ?? null);

			if (compared && found[place]?.isRestyled) {
				restyled.add(index);
			}

			if (found[place]?.isUnproven) {
				unproven.set(index, found[place].where);
			}
		});
	}

	// Texts come after the pages, because showing them again makes the files anew that the pages come from.
	for (const { index, base: before, head: after } of texts) {
		differences.set(index, await compareText(before, after, () => showAgain(index)));
	}

	const compared = scenes.flatMap((scene, index) => (isCompared(scene) ? [index] : []));
	const proven = new Map(compared.map((index) => [index, differences.get(index)]));

	requireDifferences(scenes, proven);
	requireRepeats(scenes, unproven);
	requireUse(scenes, restyled);

	return {
		summary: compared.map((index) => `${nameOf(scenes, index)} first differs: ${proven.get(index)}`).join('; '),
		notes: [
			...(compared.length > 0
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
