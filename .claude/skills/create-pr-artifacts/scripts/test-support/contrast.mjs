// Measures the contrast of everything on a page against the pixels that are drawn behind it, in both themes and while it is
// pointed at and pressed, for the tests of each kind of page. The limits are those of WCAG 2.2, level AA.
import assert from 'node:assert/strict';
import { contrast } from '../lib/core/colour/colour.mjs';
import { lookStyle } from '../render/colours/look.mjs';
import { addStyle, mountAsGitHub, openTestBrowser } from './browser.mjs';

/** Looks of synthetic projects: one without colours, one with a pale accent, and one whose lines and greys are faint. */
const LOOKS = {
	standard: null,
	pale: {
		light: { page: '#f4f1ea', fg: '#1c1f24', accent: '#f4b555', card: null, muted: null, line: null },
		dark: { page: '#14171b', fg: '#eceef1', accent: '#f4b555', card: '#23272e', muted: null, line: null },
	},
	faint: {
		light: { page: '#ffffff', fg: '#666666', accent: '#ff9ecb', card: null, muted: '#c8c8c8', line: '#eeeeee' },
		dark: { page: '#2b2b33', fg: '#b0b0b0', accent: '#5b3df5', card: null, muted: '#77777f', line: '#33333b' },
	},
};

/** What is pointed at and pressed. */
const CONTROLS = 'a,button,label,summary,input,[tabindex="0"]';

/**
 * Lists the texts, the edges of controls and the marks that can be seen. Runs in the page.
 */
function listParts() {
	const pen = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
	const channelsOf = (colour) => {
		pen.clearRect(0, 0, 1, 1);
		pen.fillStyle = colour;
		pen.fillRect(0, 0, 1, 1);

		return [...pen.getImageData(0, 0, 1, 1).data];
	};
	const strengthOf = (element) =>
		element ? Number(getComputedStyle(element).opacity) * strengthOf(element.parentElement) : 1;
	const nameOf = (element) =>
		[element.parentElement, element]
			.filter(Boolean)
			.map((item) => [item.localName, ...item.classList].slice(0, 3).join('.'))
			.join(' > ');
	const isSeen = (element) =>
		element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
		!element.closest('.sr,:disabled,img,defs,option,[data-line]:empty');
	// What a frame that scrolls has cut off is not drawn.
	const areaOf = (element, box) => {
		let { left, top, right, bottom } = box;

		for (let frame = element.parentElement; frame && frame !== document.body; frame = frame.parentElement) {
			if (getComputedStyle(frame).overflow !== 'visible') {
				const view = frame.getBoundingClientRect();

				[left, top] = [Math.max(left, view.left), Math.max(top, view.top)];
				[right, bottom] = [Math.min(right, view.right), Math.min(bottom, view.bottom)];
			}
		}

		return right - left > 2 && bottom - top > 1
			? { x: left + scrollX, y: top + scrollY, width: right - left, height: bottom - top }
			: null;
	};
	const parts = [];
	const add = (element, box, colour, about) => {
		const area = areaOf(element, box);
		const [red, green, blue, alpha] = channelsOf(colour);

		if (area && alpha > 0) {
			parts.push({
				...about,
				...area,
				name: nameOf(element),
				colour: [red, green, blue],
				strength: (alpha / 255) * strengthOf(element),
			});
		}
	};
	const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);

	while (texts.nextNode()) {
		const { data, parentElement: element } = texts.currentNode;

		if (data.trim() && isSeen(element)) {
			const style = getComputedStyle(element);
			const range = document.createRange();
			const [size, weight] = [parseFloat(style.fontSize), Number(style.fontWeight)];

			range.selectNodeContents(texts.currentNode);
			[...range.getClientRects()].slice(0, 2).forEach((box) =>
				add(element, box, element.closest('svg') ? style.fill : style.color, {
					type: 'text',
					size,
					least: size >= 24 || (size >= 18.66 && weight >= 700) ? 3 : 4.5,
				}),
			);
		}
	}

	for (const element of document.querySelectorAll('body *')) {
		if (!isSeen(element)) {
			continue;
		}

		const style = getComputedStyle(element);
		const box = element.getBoundingClientRect();
		const isDrawn = element.matches('svg :is(path,line,rect,circle,ellipse,polyline,polygon)');

		if (isDrawn && !element.matches('.paper,.words rect,.frame-name rect')) {
			const hasLine = style.stroke !== 'none' && parseFloat(style.strokeWidth) > 0;

			add(element, box, hasLine ? style.stroke : style.fill, { type: 'mark', least: 3 });
		} else if (
			element.matches('button,label,input:not([type=range]),.press') &&
			parseFloat(style.borderTopWidth) > 0
		) {
			add(element, box, style.borderTopColor, { type: 'edge', least: 3 });
		} else if (!element.firstChild && !element.matches('input,svg *')) {
			const hasEdge = parseFloat(style.borderTopWidth) > 0;

			add(element, box, hasEdge ? style.borderTopColor : style.backgroundColor, { type: 'mark', least: 3 });
		}
	}

	return parts;
}

/** Reads the colours behind each part from a picture of the page without its text. Runs in the page. */
async function readBehind([picture, parts]) {
	const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${picture}`)).blob());
	const pen = new OffscreenCanvas(image.width, image.height).getContext('2d', { willReadFrequently: true });

	pen.drawImage(image, 0, 0);

	return parts.map(({ type, x, y, width, height }) => {
		const across = (share) => x + width * share;
		const down = (share) => y + height * share;
		const points =
			type === 'text'
				? [0.05, 0.3, 0.5, 0.7, 0.95].flatMap((share) =>
						[0.25, 0.5, 0.75].map((row) => [across(share), down(row)]),
					)
				: [
						[x - 3, down(0.5)],
						[x + width + 3, down(0.5)],
						[across(0.5), y - 3],
						[across(0.5), y + height + 3],
						[x - 2, y - 2],
						[x + width + 2, y + height + 2],
						// An edge can also be told from what it surrounds.
						...(type === 'edge' ? [[x + 4, down(0.5)]] : []),
					];

		return points
			.filter(([left, top]) => left >= 0 && top >= 0 && left < image.width && top < image.height)
			.map(([left, top]) => [...pen.getImageData(left, top, 1, 1).data.slice(0, 3)]);
	});
}

const WITHOUT_TEXT =
	'*,*::before,*::after{color:transparent!important;text-decoration-color:transparent!important;text-shadow:none!important}svg text{fill:transparent!important}';

/**
 * Measures what an open page shows.
 *
 * @param {import('playwright-core').Page} page The page.
 * @returns {Promise<{ found: string[], texts: number, marks: number }>} Each part that is too faint or too small, and how
 *     many were measured.
 */
async function measureClarity(page) {
	// The ring around what has the focus is measured with the palette, and would hide the edge of a control here. A bar that
	// sticks to the top covers what is under it on a page that is scrolled.
	await page.evaluate(() => {
		document.activeElement?.blur();
		scrollTo({ top: 0, behavior: 'instant' });
	});

	const parts = await page.evaluate(listParts);
	const style = await addStyle(page, WITHOUT_TEXT);
	const picture = await page.screenshot({ fullPage: true, animations: 'disabled' });

	await style.evaluate((element) => element.remove());

	const behind = await page.evaluate(readBehind, [picture.toString('base64'), parts]);
	const found = parts.flatMap(({ type, name, colour, strength, size, least, x, y }, index) => {
		const ratios = behind[index]
			.map((back) =>
				contrast(
					colour.map((channel, place) => channel * strength + back[place] * (1 - strength)),
					back,
				),
			)
			.sort((one, other) => one - other);
		// A text has to be readable on all of its background. A mark may touch another one at some of its sides.
		const ratio = type === 'text' ? ratios[0] : ratios.at(-1);

		return [
			...(ratio < least - 0.005
				? [`${type} ${name}: ${ratio.toFixed(2)} is under ${least}, at ${Math.round(x)}, ${Math.round(y)}`]
				: []),
			...(size < 12 ? [`${type} ${name}: ${size} px is small`] : []),
		];
	});

	return {
		found: [...new Set(found)],
		texts: parts.filter(({ type }) => type === 'text').length,
		marks: parts.filter(({ type }) => type !== 'text').length,
	};
}

/** Shows every control of a page as one that is pointed at or pressed, or lets go of them. */
async function force(page, states) {
	const client = await page.context().newCDPSession(page);

	await client.send('DOM.enable');
	await client.send('CSS.enable');

	const { root } = await client.send('DOM.getDocument');
	const { nodeIds } = await client.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: CONTROLS });

	await Promise.all(
		nodeIds.map((nodeId) => client.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: states })),
	);

	return client;
}

/**
 * Checks that everything on a page can be seen, in both themes, with several looks, and in every state of its controls.
 *
 * @param {string} html The page.
 * @param {(page: import('playwright-core').Page) => Promise<unknown>} [act] What a reader does first.
 */
export async function assertClear(html, act = async () => {}) {
	const browser = await openTestBrowser();

	try {
		const looks = Object.entries(LOOKS).flatMap(([name, look]) =>
			['light', 'dark'].map((theme) => [name, look, theme]),
		);
		const results = await Promise.all(
			looks.map(async ([name, look, colorScheme]) => {
				const page = await browser.newPage({
					viewport: { width: 1200, height: 900 },
					colorScheme,
					reducedMotion: 'reduce',
					bypassCSP: true,
				});

				await mountAsGitHub(page, html);
				await addStyle(page, `${lookStyle(look)}*{transition:none!important}`);
				await page.evaluate(() => document.querySelectorAll('details').forEach((item) => (item.open = true)));
				await act(page);

				const found = [];

				for (const states of [[], ['hover'], ['hover', 'active']]) {
					const client = await force(page, states);
					const measured = await measureClarity(page);

					assert.ok(measured.texts > 0);
					found.push(
						...measured.found.map((fault) => `${name} ${colorScheme} ${states.at(-1) ?? ''} ${fault}`),
					);
					await client.detach();
				}

				return found;
			}),
		);

		assert.deepEqual(results.flat(), []);
	} finally {
		await browser.close();
	}
}
