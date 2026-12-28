// Plays scenes of a demo on another screen, or in a smaller window, to find where a change that they do not show does show.
import { nameSize } from '../browser/capture.mjs';
import { compareLooks } from '../browser/compare-scenes.mjs';
import { PANE } from '../browser/record-scenes.mjs';
import { isElsewhere, otherScreen } from '../pull-request/screen.mjs';

/**
 * A scene, prepared on both commits.
 *
 * @typedef {{ index: number, scene: import('./film-demo.mjs').DemoScene, base: import('../browser/record-scenes.mjs').Scene, head: import('../browser/record-scenes.mjs').Scene }} Look
 */

/** Lists the screens and windows to try, in order. */
function placesFor({ show, isOnly }, size) {
	const places = [{ show, at: size, isChosen: true, hint: `in a window of ${nameSize(size)}` }];

	if (show === 'phone') {
		places[0].hint = 'on a phone';
	} else if (size.width > PANE.width) {
		places.push({
			show,
			at: PANE,
			isChosen: true,
			hint: `in a window of ${nameSize(PANE)}, which "compare":true gives a demo of that one scene`,
		});
	}

	if (!isOnly) {
		const other = otherScreen(show);

		places.push({ show: other, at: size, isChosen: false, hint: `on a ${other}, with "size":"${other}"` });
	}

	return places;
}

/**
 * Finds where else the change shows, for scenes that are the same on both commits, or that are on another screen than the
 * pull request. The latter are tried only on the screen of the pull request.
 *
 * @param {import('playwright-core').Browser} browser The browser.
 * @param {Look[]} looks Every scene that opens something, in order, since a later one can depend on an earlier one.
 * @param {number[]} doubtful The `index` of each scene to try.
 * @param {import('../pull-request/screen.mjs').Screen} screen The screen of the pull request.
 * @param {{ width: number, height: number }} size Size of the window on a desktop.
 * @returns {Promise<Map<number, string>>} For each scene that differs somewhere, by `index`, how to show it there.
 */
export async function findElsewhere(browser, looks, doubtful, screen, size) {
	const found = new Map();

	for (const { show, at, isChosen, hint } of placesFor(screen, size)) {
		const isTried = ({ index, scene }) => {
			const wasThere = isChosen && at === size && !isElsewhere(scene, screen);

			return (
				doubtful.includes(index) && !found.has(index) && !wasThere && (isChosen || !isElsewhere(scene, screen))
			);
		};

		if (!looks.some(isTried)) {
			continue;
		}

		const moved = looks.map((look) => {
			const place = (shown) => (look.scene.kind === 'ui' ? { ...shown, size: show } : shown);

			return { base: place(look.base), head: place(look.head), compared: isTried(look) };
		});
		const differences = await compareLooks(browser, moved, at);

		differences.forEach((difference, place) => {
			if (difference && !difference.isUnproven) {
				found.set(looks[place].index, hint);
			}
		});
	}

	return found;
}
