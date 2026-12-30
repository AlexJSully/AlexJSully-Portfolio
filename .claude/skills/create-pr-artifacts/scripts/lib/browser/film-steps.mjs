// Does the steps of a demo the way a person would, so that a viewer sees them: the pointer travels, text is typed letter
// by letter, and scrolling glides. Notes when and where each thing happens, for the stage to point at.
import { around, byCorner } from '../core/rectangles.mjs';
import { clickOn, dragPath, followSteps, pointOf, targetOf } from './capture.mjs';
import { pointerOf } from './pointer.mjs';

/** Pause after a step, for a viewer to see what it did. */
const AFTER_STEP_MS = 600;

/** How long the pointer rests on its target before it presses. */
const REST_MS = 130;

/** How long the pointer travels, by distance. */
const TRAVEL_MS = { least: 380, most: 800, perPixel: 0.7 };

/** How long a drag takes between two of its points. */
const DRAG_MS = 1100;

/** How long one letter takes, and the longest that a whole text may take. */
const LETTER_MS = 55;
const TYPING_LIMIT_MS = 2500;

/** Inputs that take typed letters. Any other gets its value at once. */
const TYPED =
	'textarea, [contenteditable], input:not([type]), input:is([type=text], [type=search], [type=email], [type=url], [type=tel], [type=password], [type=number])';

/** Keys that act on what they move to. Any other can open another page. */
const MOVES_FOCUS = /(?:^|\+)(?:Tab|Arrow\w+)$/;

/** Returns a key as this computer's keyboard names it. */
const keyLabel = (key) => key.replace('ControlOrMeta', process.platform === 'darwin' ? 'Cmd' : 'Ctrl');

/** Returns how far a movement is that starts and ends slowly, for the part of its time that has passed. */
export const ease = (part) => (part < 0.5 ? 4 * part ** 3 : 1 - (-2 * part + 2) ** 3 / 2);

/**
 * What happened while a clip was filmed. Every time is in milliseconds of the system clock.
 *
 * @typedef {object} ActionLog
 * @property {{ at: number, x: number, y: number, down: boolean }[]} pointer Where the pointer was.
 * @property {{ at: number, box: { x: number, y: number, width: number, height: number } | null, column?: { x: number, width: number } }[]} steps
 *     When each step started, what it acts on, and the column of the page that holds it.
 * @property {{ at: number, label: string }[]} keys Keys that were pressed.
 * @property {boolean} [isFinger] Whether the pointer is a finger on a phone, and not a mouse.
 */

/** How far around the points that a step presses the camera keeps in view, in pixels. */
const AROUND_POINT = 70;

/** Returns the box that holds points, with some room around them. */
const boxAround = (points) =>
	around(points.map(({ x, y }) => byCorner({ x, y, width: 2 * AROUND_POINT, height: 2 * AROUND_POINT })));

/** Share of the window kept between an element and its edge when the page scrolls to it, for what is beside the element. */
const SCROLL_MARGIN = 0.25;

/** The widest that a column of a page is, as a share of the window. Anything wider is the page itself. */
const COLUMN = 0.88;

/**
 * Scrolls one document until a part of an element is in view, and waits until it stands still.
 *
 * @param {import('playwright-core').ElementHandle} handle The element.
 * @param {boolean} always Whether to scroll it to the middle although it is in view.
 * @param {{ top: number, right: number, bottom: number, left: number } | null} inside Where the part is in the document that
 *     the element holds, when it is a frame. Without it, the part is the whole element.
 * @returns {Promise<{ top: number, right: number, bottom: number, left: number }>} Where the part is in the window of its
 *     document, without what is outside this window.
 */
function glideInDocument(handle, always, inside) {
	return handle.evaluate(
		async (element, { always, margin, inside }) => {
			const { clientTop, clientLeft } = element;
			const part = inside && {
				top: inside.top + clientTop,
				right: inside.right + clientLeft,
				bottom: inside.bottom + clientTop,
				left: inside.left + clientLeft,
			};
			const box = () => {
				const { top, right, bottom, left } = element.getBoundingClientRect();

				return part
					? {
							top: top + part.top,
							right: left + part.right,
							bottom: top + part.bottom,
							left: left + part.left,
						}
					: { top, right, bottom, left };
			};
			const isInWindow = ({ top, bottom }) => top >= 0 && bottom <= innerHeight;
			/** Whether the middle is there to press, and not scrolled out of a list or behind a header that stays. */
			const isUncovered = ({ top, right, bottom, left }) => {
				const hit = element.getRootNode().elementFromPoint((left + right) / 2, (top + bottom) / 2);

				return (
					element.contains(hit) ||
					Boolean(hit?.contains(element)) ||
					hit?.closest('label')?.control === element
				);
			};
			const isShown = (area) => isInWindow(area) && isUncovered(area);
			const inWindow = () => {
				const { top, right, bottom, left } = box();
				const within = (value, most) => Math.min(Math.max(value, 0), most);

				return {
					top: within(top, innerHeight),
					right: within(right, innerWidth),
					bottom: within(bottom, innerHeight),
					left: within(left, innerWidth),
				};
			};

			const isScrolled = always || !isShown(box());

			// The page can still move with a scroll inside one of its frames.
			if (!isScrolled && !part) {
				return inWindow();
			}

			const { scrollMargin } = element.style;
			const { width, height } = element.getBoundingClientRect();
			const { top, right, bottom, left } = part ?? { top: 0, right: width, bottom: height, left: 0 };

			const untilStill = async () => {
				const started = performance.now();
				const passed = () => performance.now() - started;
				let last = box().top;
				let stillSince = started;

				// A busy page starts to scroll late, so an element that is not shown yet gets longer.
				while (passed() < 3000 && performance.now() - stillSince < (isShown(box()) ? 120 : 500)) {
					await new Promise((done) => requestAnimationFrame(done));

					if (box().top !== last) {
						last = box().top;
						stillSince = performance.now();
					}
				}
			};
			const scroll = async (block, room) => {
				// A margin below zero leaves out what is around the part.
				element.style.scrollMargin = [-top, right - width, bottom - height, -left]
					.map((outside) => `${room + outside}px`)
					.join(' ');

				if (isScrolled) {
					element.scrollIntoView({ behavior: 'smooth', block, inline: 'nearest' });
				}

				await untilStill();
			};

			if (always || !isInWindow(box()) || !isScrolled) {
				await scroll(always ? 'center' : 'nearest', margin * innerHeight);
			}

			// Room around an element is more than a small list has, so the middle of the list is without it.
			if (!always && isScrolled && !isShown(box())) {
				await scroll('center', 0);
			}

			element.style.scrollMargin = scrollMargin;

			return inWindow();
		},
		{ always, margin: SCROLL_MARGIN, inside },
	);
}

/**
 * Scrolls an element into view, also through the frames that hold it, and waits until it stands still. The page moves no
 * further than it has to, so that a control stays in view together with what it controls, unless `always` asks for the
 * element in the middle or something still covers it.
 */
async function glideTo(locator, always = false) {
	let handle = await locator.elementHandle();
	let shown = null;

	while (handle) {
		shown = await glideInDocument(handle, always, shown);

		const frame = await handle.ownerFrame();

		handle = frame?.parentFrame() ? await frame.frameElement() : null;
	}
}

/**
 * Follows steps so that a viewer can see each one.
 *
 * @param {import('playwright-core').Page} page The page.
 * @param {import('./capture.mjs').Step[]} steps The steps.
 * @returns {Promise<{ results: Awaited<ReturnType<typeof followSteps>>, log: ActionLog }>} What happened at each step,
 *     and when and where it happened.
 */
export async function followVisibly(page, steps) {
	const { width, height } = page.viewportSize();
	const pointer = pointerOf(page);
	/** @type {ActionLog} */
	const log = { pointer: [], steps: [], keys: [], isFinger: pointer.isFinger };
	let down = false;
	// The pointer comes in from below.
	let position = { x: width * 0.6, y: height + 40 };

	const note = () => log.pointer.push({ at: Date.now(), ...position, down });
	const travel = async (to, ms) => {
		const from = position;
		const started = performance.now();

		for (let part = 0; part < 1;) {
			part = Math.min(1, (performance.now() - started) / ms);
			position = {
				x: from.x + (to.x - from.x) * ease(part),
				y: from.y + (to.y - from.y) * ease(part),
			};

			if (down || !pointer.isFinger) {
				await pointer.move(position);
			}

			note();
			await page.waitForTimeout(8);
		}
	};
	const goTo = (to) => {
		const distance = Math.hypot(to.x - position.x, to.y - position.y);

		return travel(to, Math.min(TRAVEL_MS.most, TRAVEL_MS.least + distance * TRAVEL_MS.perPixel));
	};
	const press = async (act) => {
		await page.waitForTimeout(REST_MS);
		down = true;
		note();
		await act();
		down = false;
		note();
	};
	const target = (step) => targetOf(page, step);
	const typingPause = (text) => Math.min(LETTER_MS, TYPING_LIMIT_MS / text.length);

	/** Notes where an element is, and the column of the page that holds it. */
	const measure = async (step, locator) => {
		step.box = await locator.boundingBox();

		const column = await locator.evaluate((element, most) => {
			let column = element;

			while (column.parentElement?.getBoundingClientRect().width < most * innerWidth) {
				column = column.parentElement;
			}

			const { x, width } = column.getBoundingClientRect();

			return { fromElement: x - element.getBoundingClientRect().x, width };
		}, COLUMN);

		// An element in a frame measures from the frame's edge, and its box from the edge of the page.
		step.column = step.box && { x: step.box.x + column.fromElement, width: column.width };
	};
	const begin = async (locator) => {
		const step = { at: Date.now(), box: null };

		log.steps.push(step);

		if (locator) {
			await locator.waitFor();
			await glideTo(locator);
			await measure(step, locator);
		}

		return step.box;
	};
	/** Starts a step that presses places of the page, and not elements of it. */
	const beginAt = (points) => log.steps.push({ at: Date.now(), box: boxAround(points) });
	const point = async (step) => {
		if (step.at) {
			const place = await pointOf(page, step);

			beginAt([place]);
			await goTo(place);

			return;
		}

		const { x, y, width: across, height: tall } = await begin(target(step));

		await goTo({ x: x + across / 2, y: y + tall / 2 });
	};
	const shown = (act) => async (_, step) => {
		await act(step);
		await page.waitForTimeout(AFTER_STEP_MS);
	};

	const results = await followSteps(page, steps, {
		click: shown(async (step) => {
			await point(step);
			await press(() => clickOn(page, step));
		}),
		doubleClick: shown(async (step) => {
			await point(step);
			await press(() => clickOn(page, step, { clicks: 2 }));
		}),
		rightClick: shown(async (step) => {
			await point(step);
			await press(() => clickOn(page, step, { button: 'right' }));
		}),
		hover: shown(async (step) => {
			await point(step);

			if (!step.at) {
				await target(step).hover();
			}
		}),
		hold: shown(async (step) => {
			await point(step);

			const place = await pointOf(page, step);

			await press(async () => {
				await pointer.down(place);
				await page.waitForTimeout(Number(step.value));
				await pointer.up();
			});
		}),
		select: shown(async (step) => {
			await point(step);
			await press(() => target(step).selectOption(step.value));
		}),
		fill: shown(async (step) => {
			const field = target(step);

			await point(step);

			if (await field.evaluate((element, typed) => element.matches(typed), TYPED)) {
				await press(() => clickOn(page, step));
				await field.fill('');

				for (const [index, line] of step.value.split('\n').entries()) {
					// The key Enter sends a message in many fields, where filling one in does not.
					if (index > 0) {
						await page.keyboard.insertText('\n');
					}

					await field.pressSequentially(line, { delay: typingPause(step.value) });
				}
			} else {
				await field.fill(step.value);
			}
		}),
		type: shown(async (step) => {
			await begin(null);
			await page.keyboard.type(step.value, { delay: typingPause(step.value) });
		}),
		drag: shown(async (step) => {
			if (!step.at) {
				await begin(target(step));
			}

			const [first, ...others] = await dragPath(page, step);

			if (step.at) {
				beginAt([first, ...others]);
			}

			await goTo(first);
			await press(async () => {
				await pointer.down(first);

				for (const next of others) {
					await travel(next, DRAG_MS);
				}

				await pointer.up();
			});
		}),
		focus: shown(async (step) => {
			await begin(target(step));
			await target(step).focus();
		}),
		press: shown(async (step) => {
			await begin(step.selector ? target(step) : null);

			const noted = log.steps.at(-1);

			log.keys.push({ at: Date.now(), label: keyLabel(step.value) });
			await (step.selector ? target(step).press(step.value) : page.keyboard.press(step.value));

			const focused = page.locator(':focus');

			if (!step.selector && MOVES_FOCUS.test(step.value) && (await focused.count()) > 0) {
				await measure(noted, focused.first());
			}
		}),
		scrollTo: shown(async (step) => {
			log.steps.push({ at: Date.now(), box: null });
			await target(step).waitFor({ state: 'attached' });
			await glideTo(target(step), true);
		}),
	});

	return { results, log };
}
