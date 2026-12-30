// Reads what an application looks like from its running page, where every style sheet has already been combined.
import { BRAND_COLOUR, LEAST_PAIR, colourfulness, contrast, hexOf, isDark } from '../core/colour/colour.mjs';
import { code } from '../core/text/code-span.mjs';
import { iconAddress, nameToShow } from '../project/find-look.mjs';
import { sortGroupTokens } from '../project/read-group-tokens.mjs';
import { openPage } from './browser.mjs';
import { VIEWPORTS, visit } from './capture.mjs';

/** The most by which two readings of one colour differ, in any channel. */
const SAME_COLOUR = 6;

/** How long an icon may take to load, and how much of its address a message shows. */
const ICON_TIMEOUT_MS = 3000;
const MAX_ADDRESS = 60;

/** Collects the styles of what a visitor sees. Runs inside the page, so it uses nothing from this file. */
function readStyles() {
	const canvas = Object.assign(document.createElement('canvas'), { width: 1, height: 1 });
	const context = canvas.getContext('2d', { willReadFrequently: true });
	const totals = { text: {}, accent: {}, surface: {}, line: {}, radius: {} };
	const unstyled = document.createElement('a');
	const plain = document.createElement('span');

	/** Returns red, green and blue, or null for a colour that shows what is behind it. */
	const read = (colour) => {
		context.clearRect(0, 0, 1, 1);
		context.fillStyle = colour;
		context.fillRect(0, 0, 1, 1);

		const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;

		return alpha < 250 ? null : [red, green, blue];
	};
	const add = (role, value, weight) => {
		if (value) {
			totals[role][value] = (totals[role][value] ?? 0) + weight;
		}
	};
	const most = (role) =>
		Object.entries(totals[role])
			.sort((a, b) => b[1] - a[1])
			.map(([value]) => JSON.parse(value));

	plain.style.all = 'initial';
	unstyled.style.all = 'revert';
	unstyled.href = '#';
	document.body.append(plain, unstyled);

	const defaults = {
		font: getComputedStyle(plain).fontFamily,
		link: JSON.stringify(read(getComputedStyle(unstyled).color)),
	};

	plain.remove();
	unstyled.remove();

	const behind = [document.body, document.documentElement]
		.map((element) => read(getComputedStyle(element).backgroundColor))
		.find(Boolean);
	const isDarkCanvas =
		matchMedia('(prefers-color-scheme: dark)').matches &&
		getComputedStyle(document.documentElement).colorScheme.includes('dark');
	const page = JSON.stringify(behind ?? (isDarkCanvas ? [18, 18, 18] : [255, 255, 255]));

	for (const element of document.body.querySelectorAll('*')) {
		const box = element.getBoundingClientRect();

		if (
			box.width < 4 ||
			box.height < 4 ||
			box.top > innerHeight ||
			!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
		) {
			continue;
		}

		const style = getComputedStyle(element);
		const own = [...element.childNodes]
			.filter(({ nodeType }) => nodeType === 3)
			.map(({ data }) => data.trim())
			.join('');
		const isControl = element.matches('button, [role=button], input[type=submit], a[href]');
		const background = JSON.stringify(read(style.backgroundColor));
		const colour = JSON.stringify(read(style.color));

		if (own) {
			add(
				isControl && colour !== defaults.link ? 'accent' : 'text',
				colour === 'null' ? null : colour,
				own.length,
			);
		}

		if (background !== 'null' && background !== page) {
			// A filled control is where a design shows its colour most.
			add(isControl ? 'accent' : 'surface', background, isControl ? 40 : box.width * box.height);
		}

		const hasBorder = Number.parseFloat(style.borderTopWidth) > 0 && style.borderTopStyle !== 'none';

		// The border of a button is in the colour of the brand, and never shows how a card is framed.
		if (hasBorder && !isControl) {
			const line = JSON.stringify(read(style.borderTopColor));

			add('line', line === 'null' ? null : line, 1);
		}

		// Only what has an edge to see shows how round the corners of the design are.
		if (
			!isControl &&
			(hasBorder || (background !== 'null' && background !== page)) &&
			/^[\d.]+px$/.test(style.borderRadius)
		) {
			add('radius', JSON.stringify(style.borderRadius), box.width * box.height);
		}
	}

	const text = (selector) => document.querySelector(selector)?.content ?? null;
	const font = getComputedStyle(document.body).fontFamily;

	return {
		isStyled: font !== defaults.font || Boolean(behind),
		page: JSON.parse(page),
		text: most('text'),
		accent: most('accent'),
		surface: most('surface'),
		line: most('line'),
		radius: most('radius')[0] ?? null,
		font: font === defaults.font ? null : font,
		icons: [...document.querySelectorAll('link[rel~=icon]')].map(({ href }) => href),
		// A style sheet of another site cannot be read, but what it sets for the page can.
		properties: [...document.documentElement.computedStyleMap()]
			.filter(([name]) => name.startsWith('--'))
			.slice(0, 3000)
			.map(([name, values]) => [name, values.join('').trim()]),
		names: [text('meta[name=application-name]'), text('meta[property="og:site_name"]')],
	};
}

/** Returns the colours that one reading of a page shows, or `null` when they do not make a readable page. */
function coloursOf({ page, text, accent, surface, line }) {
	const fg = text.find((colour) => contrast(page, colour) >= LEAST_PAIR);
	const brand = [...accent, ...text].find((colour) => colourfulness(colour) >= BRAND_COLOUR);

	if (!fg) {
		return null;
	}

	const orNull = (colour) => (colour ? hexOf(colour) : null);

	return {
		page: hexOf(page),
		card: orNull(
			surface.find((colour) => isDark(colour) === isDark(page) && colourfulness(colour) < BRAND_COLOUR * 2),
		),
		fg: hexOf(fg),
		muted: null,
		// A design without any colour shows its links and buttons in the colour of its text.
		accent: hexOf(brand ?? fg),
		line: orNull(line[0]),
	};
}

/** Returns the bytes of a text in which `%` and two digits stand for one, as a browser reads it, also beside a bare `%`. */
const bytesOf = (text) =>
	Buffer.from(
		text.replace(/%([\da-f]{2})/gi, (_, digits) => String.fromCharCode(Number.parseInt(digits, 16))),
		'latin1',
	);

/** Reads one icon that is inline or from the page's own site. Returns `null` when it is not an image of a usable size. */
async function readIcon(page, address) {
	if (address.startsWith('data:image/')) {
		const [, encoding, data] = /^data:[^,]*?(;base64)?,(.*)$/s.exec(address);

		return iconAddress(encoding ? Buffer.from(data, 'base64') : bytesOf(data));
	}

	if (new URL(address).origin !== new URL(page.url()).origin) {
		return null;
	}

	// A redirect can lead to another host, which this request reaches although the page itself cannot.
	const answer = await page.context().request.get(address, { timeout: ICON_TIMEOUT_MS, maxRedirects: 0 });

	return answer.ok() ? iconAddress(await answer.body()) : null;
}

/** Loads the first usable icon of a page, and reports each one before it that could not be read. */
async function loadIcon(page, icons, report) {
	for (const address of [...icons, new URL('/favicon.ico', page.url()).href]) {
		try {
			const icon = await readIcon(page, address);

			if (icon) {
				return icon;
			}
		} catch (error) {
			report(
				`An icon of the running page was left out, with ${address ? `the address ${code(address.slice(0, MAX_ADDRESS))}` : 'an empty address'}: ${error.message.split('\n')[0]}`,
			);
		}
	}

	return null;
}

/**
 * Reads the look of a page, once for a visitor who prefers light and once for one who prefers dark.
 *
 * @param {import('playwright-core').Browser} browser The browser.
 * @param {string} url Address of the page.
 * @param {(line: string) => void} report Receives why an icon could not be read.
 * @returns {Promise<Omit<import('../project/find-look.mjs').Look, 'dir' | 'source'> | null>} Its look, or `null` for a page
 *     that answers with an error, has no styles of its own, or shows no colours that can be read.
 * @throws {import('../core/cli-error.mjs').CliError} When the page does not load.
 */
export async function readPageLook(browser, url, report) {
	const themes = { light: null, dark: null };
	const groups = {};
	let first = null;

	for (const colorScheme of ['light', 'dark']) {
		const { page, close } = await openPage(browser, { viewport: VIEWPORTS.desktop, colorScheme });

		try {
			if ((await visit(page, url)) >= 400) {
				return null;
			}

			const styles = await page.evaluate(readStyles);

			if (!styles.isStyled) {
				return null;
			}

			themes[isDark(styles.page) ? 'dark' : 'light'] ??= coloursOf(styles);
			groups[colorScheme] = sortGroupTokens(styles.properties);
			first ??= {
				radius: styles.radius,
				font: styles.font,
				icon: await loadIcon(page, styles.icons, report),
				name: styles.names.map(nameToShow).find(Boolean) ?? null,
			};
		} finally {
			await close();
		}
	}

	return themes.light || themes.dark
		? { ...themes, ...first, groups: groups.light || groups.dark ? groups : null }
		: null;
}

/** Returns whether two `#rrggbb` colours look the same. */
function isSame(one, other) {
	const channels = (hex) => hex.match(/[\da-f]{2}/g).map((pair) => Number.parseInt(pair, 16));

	return channels(one).every((channel, index) => Math.abs(channel - channels(other)[index]) <= SAME_COLOUR);
}

/** Puts the colours that a running page has before those that its files name, for each theme. */
function joinGroups(shown, written) {
	if (!shown || !written) {
		return shown ?? written ?? null;
	}

	const join = (one, other) =>
		one && other
			? {
					named: { ...other.named, ...one.named },
					palette: [...new Set([...one.palette, ...other.palette])],
					syntax: { ...other.syntax, ...one.syntax },
				}
			: (one ?? other);

	return { light: join(shown.light, written.light), dark: join(shown.dark, written.dark) };
}

/**
 * Combines what a running page shows with what the project's files say. The files name the role of each colour, so they
 * count where the page confirms them.
 *
 * @param {Awaited<ReturnType<typeof readPageLook>>} page What the page shows.
 * @param {import('../project/find-look.mjs').Look | null} files What the files say.
 * @param {string} dir Folder of the application.
 * @returns {import('../project/find-look.mjs').Look | null} The look.
 */
export function combineLooks(page, files, dir) {
	if (!page) {
		return files;
	}

	const confirmed = ['light', 'dark'].some(
		(theme) => page[theme] && files?.[theme] && isSame(page[theme].page, files[theme].page),
	);
	const [best, other] = confirmed ? [files, page] : [page, {}];

	return {
		dir,
		source: confirmed ? files.source : 'its running page',
		light: best.light ?? other.light ?? null,
		dark: best.dark ?? other.dark ?? null,
		groups: joinGroups(page.groups, files?.groups),
		radius: best.radius ?? other.radius ?? null,
		// The page names the font that is in use, where a file can hold a reference to it.
		font: page.font ?? files?.font ?? null,
		icon: page.icon ?? files?.icon ?? null,
		name: page.name ?? files?.name ?? null,
	};
}
