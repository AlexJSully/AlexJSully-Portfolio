// Reads the pages of documentation that sources quote, each once for a run, so that a page never sends its reader to an
// address that is gone or to words that nobody saw there.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** The most bytes of a page, the longest wait for one, in milliseconds, and the most times that it may lead elsewhere. */
const LIMIT = { bytes: 8 * 1024 * 1024, wait: 20_000, moves: 5 };

/** Names the scripts, and nothing about the project or the person who runs them. */
const HEADERS = {
	accept: 'text/html,text/plain;q=0.9',
	'accept-language': 'en',
	'user-agent': 'Mozilla/5.0 (compatible; create-pr-artifacts)',
};

/** The characters that pages write by name, other than those that are also in every text. */
const NAMED = {
	amp: '&',
	apos: "'",
	copy: '©',
	gt: '>',
	hellip: '…',
	ldquo: '“',
	lsquo: '‘',
	lt: '<',
	mdash: '\u2014',
	middot: '·',
	nbsp: ' ',
	ndash: '\u2013',
	quot: '"',
	rarr: '→',
	rdquo: '”',
	rsquo: '’',
	times: '×',
};

/** Characters that a page sets in place of the ones that a keyboard has. */
const PLAIN = {
	'\u2010': '-',
	'\u2011': '-',
	'\u2013': '-',
	'\u2014': '-',
	'‘': "'",
	'’': "'",
	'“': '"',
	'”': '"',
	'…': '...',
};

/** Elements whose content no reader sees, and those that stand on lines of their own. */
const UNSEEN = /<(script|style|template|noscript|svg|head)\b[\s\S]*?<\/\1\s*>/gi;
const BLOCK =
	/<\/?(?:address|article|aside|blockquote|br|dd|div|dl|dt|figcaption|footer|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|table|td|th|tr|ul)\b[^>]*>/gi;

/** The most characters of a title. */
const MAX_TITLE = 90;

/**
 * A page of documentation as it was when the scripts read it.
 *
 * @typedef {object} Doc
 * @property {string} url Its address, after every move.
 * @property {string} title Its own title.
 * @property {string} text All its text.
 * @property {string[]} places The names of the places in it, which an address can lead to.
 * @property {string} date The day on which it was read.
 */

/** Returns text with each character that a page writes by name or number as itself. */
const decode = (text) =>
	text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]+));/gi, (whole, number, hex, name) => {
		const code = number ? Number(number) : Number.parseInt(hex, 16);

		if (name) {
			return Object.hasOwn(NAMED, name) ? NAMED[name] : whole;
		}

		return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
	});

/** Returns the text of a page of HTML, with a new line at each block. */
const textOf = (html) =>
	decode(
		html
			.replace(/<!--[\s\S]*?-->/g, '')
			.replace(UNSEEN, ' ')
			.replace(BLOCK, '\n')
			.replace(/<[^>]*>/g, ''),
	)
		.replace(/[^\S\n]+/g, ' ')
		.replace(/ ?\n[ \n]*/g, '\n')
		.trim();

/** Returns the title of a page, or its address where it has none. */
function titleOf(html, url) {
	const title = textOf(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '').replace(/\s+/g, ' ');

	return title.length > MAX_TITLE ? `${title.slice(0, MAX_TITLE - 3).trimEnd()}...` : title || url;
}

/** Returns the place that an address leads to, in the one form in which addresses write it. */
const placeOf = (place) => new URL(`https://page.invalid/#${place}`).hash;

/** Reads the body of an answer, and stops at one that is too large. Returns `null` for that. */
async function bodyOf(response) {
	const decoder = new TextDecoder();
	let text = '';
	let size = 0;

	for await (const chunk of response.body ?? []) {
		size += chunk.length;

		if (size > LIMIT.bytes) {
			return null;
		}

		text += decoder.decode(chunk, { stream: true });
	}

	return text + decoder.decode();
}

/** Asks for a page, and follows it to where it is by now. Returns its address and its answer, or what is wrong. */
async function ask(address, allows, request) {
	let url = address;

	for (let moves = 0; moves <= LIMIT.moves; moves += 1) {
		const response = await request(url, {
			redirect: 'manual',
			credentials: 'omit',
			headers: HEADERS,
			signal: AbortSignal.timeout(LIMIT.wait),
		});
		const next = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null;

		if (!next) {
			return { url, response };
		}

		await response.body?.cancel();
		url = new URL(next, url).href;

		if (!url.startsWith('https://') || !(await allows(url))) {
			return `leads to ${url} by now, which is no documentation that the scripts know`;
		}
	}

	return 'leads from one address to the next without an end';
}

/** Reads a page from its site. Returns what is wrong in words that follow its address. */
async function download(address, allows, request, today) {
	try {
		const found = await ask(address, allows, request);

		if (typeof found === 'string') {
			return found;
		}

		const { url, response } = found;
		const type = response.headers.get('content-type') ?? '';

		if (!response.ok) {
			await response.body?.cancel();

			return `answers with ${response.status}`;
		}

		if (!/^(?:text\/|application\/xhtml)/.test(type)) {
			await response.body?.cancel();

			return `is ${type || 'of an unknown type'}, and only a page of text can be quoted`;
		}

		const body = await bodyOf(response);

		if (body === null) {
			return `is larger than ${LIMIT.bytes / 1024 / 1024} MB; name a page about this subject alone`;
		}

		const isHtml = /html/.test(type);
		const places = [...body.matchAll(/\s(?:id|name)\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'>]+))/gi)];

		return {
			url,
			title: titleOf(isHtml ? body : '', url),
			text: isHtml ? textOf(body) : body,
			places: isHtml
				? [...new Set(places.map(([, double, single, bare]) => decode(double ?? single ?? bare)))]
				: [],
			date: today,
		};
	} catch (error) {
		return `could not be read (${[error.message, error.cause?.code ?? error.cause?.message].filter(Boolean).join(', ')}); run build again, or quote another page`;
	}
}

/**
 * Opens the documentation of a run. A page that was read before is taken from the folder of the run.
 *
 * @param {{ dir: string }} run The run.
 * @param {object} [services] Replacements for what asks a site, and for the day.
 * @param {typeof fetch} [services.request] Asks for an address.
 * @param {string} [services.today] The day.
 * @returns {{ read: (address: string, allows: (url: string) => Promise<boolean>) => Promise<Doc | string> }} Reads the
 *     page at an address whose site is allowed, as every site that it moved to has to be. Returns what is wrong with it in
 *     words that follow its address.
 */
export function openDocs({ dir }, { request = fetch, today = new Date().toISOString().slice(0, 10) } = {}) {
	const kept = new Map();

	/** Reads a page once. */
	const page = async (address, allows) => {
		const file = join(dir, 'docs', `${createHash('sha256').update(address).digest('hex').slice(0, 16)}.json`);

		if (existsSync(file)) {
			return JSON.parse(readFileSync(file, 'utf8'));
		}

		const doc = await download(address, allows, request, today);

		if (typeof doc !== 'string') {
			mkdirSync(join(dir, 'docs'), { recursive: true });
			writeFileSync(file, JSON.stringify(doc));
		}

		return doc;
	};

	return {
		async read(address, allows) {
			const [plain, place] = address.split('#');

			if (!kept.has(plain)) {
				kept.set(plain, page(plain, allows));
			}

			const doc = await kept.get(plain);

			if (typeof doc === 'string') {
				return doc;
			}

			if (place && !doc.places.some((name) => placeOf(name) === placeOf(place))) {
				return `has no place "#${place}"; leave that part out, or copy it from the page`;
			}

			return place ? { ...doc, url: `${doc.url.split('#')[0]}#${place}` } : doc;
		},
	};
}

/** Returns the characters of a text without its spaces, each as a keyboard has it, and where each one is in the text. */
function lettersOf(text) {
	let letters = '';
	const places = [];

	for (let index = 0; index < text.length; index += 1) {
		const character = text[index];

		if (!/[\s\u200b-\u200d\ufeff]/.test(character)) {
			for (const letter of PLAIN[character] ?? character) {
				letters += letter;
				places.push(index);
			}
		}
	}

	return { letters, places };
}

/**
 * Finds words in the text of a page. Spaces, and the forms of quotation marks and hyphens, may differ.
 *
 * @param {string} text The text of the page.
 * @param {string} words The words.
 * @returns {{ start: number, end: number } | null} Where they start and end, or `null` when the page does not hold them.
 */
export function findWords(text, words) {
	const { letters, places } = lettersOf(text);
	const wanted = lettersOf(words).letters;
	const first = wanted ? letters.indexOf(wanted) : -1;

	return first === -1 ? null : { start: places[first], end: places[first + wanted.length - 1] + 1 };
}
