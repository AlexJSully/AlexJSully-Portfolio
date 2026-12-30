// Covers the email addresses that a page shows, so that no screenshot or video holds one, and finds what else can be about
// a real person or system.
import { eachOnce, findPersonal } from '../core/text/private-data.mjs';

/** The function that a page calls for each address it covers, and with each text that holds numbers. */
const REPORT = 'createPrArtifactsCovered';

/**
 * Covers the email addresses in a page's text and form fields with dots, and keeps covering any that appear later,
 * also in its frames and in the pages it goes to. Everything else that can be about a real person is only found.
 *
 * @param {import('playwright-core').Page} page The page.
 * @returns {Promise<{ emails: () => number, personal: () => import('../core/text/private-data.mjs').Personal[] }>} Tell how
 *     many addresses were covered, and what else was shown, so far.
 */
export async function coverEmails(page) {
	let count = 0;
	const shown = new Set();

	await page.exposeFunction(REPORT, (text) => {
		if (typeof text === 'string') {
			shown.add(text);
		} else {
			count += 1;
		}
	});
	await page.addInitScript(coverPage, REPORT);

	for (const frame of page.frames()) {
		await frame.evaluate(coverPage, REPORT);
	}

	return { emails: () => count, personal: () => findShown([...shown]) };
}

/**
 * Finds what can be about a real person or system in the texts that a page showed. A value at the end of a text that a longer
 * text goes on from was still being typed.
 */
function findShown(texts) {
	const found = texts.flatMap((text) => {
		const isUnfinished = () => texts.some((other) => other.length > text.length && other.startsWith(text));

		return findPersonal(text).filter(({ value }) => !(text.trimEnd().endsWith(value) && isUnfinished()));
	});

	return eachOnce(found);
}

/** Covers the addresses of one document. Runs inside the page, so it uses nothing from this file. */
function coverPage(report) {
	const pattern = /[\p{L}\p{N}_][\p{L}\p{N}._%+-]*(?:@|%40)[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}/gu;
	/** Returns whether a text has the sign of an address, as it is or as a URL writes it. */
	const hasSign = (text) => text.includes('@') || text.includes('%40');
	/** The most characters of a row that is read again for a number when a part of it changes. A page can be one row. */
	const MOST_IN_ROW = 200;
	const fields = new Set();
	const covered = new WeakSet();
	const shadows = new WeakMap();
	const told = new Set();

	/** Hands over a text with enough digits for a number or an address, once. */
	const tell = (text) => {
		if (/(?:\d\D*){4}/.test(text) && !told.has(text)) {
			told.add(text);
			void window[report](text);
		}
	};
	const cover = (text) =>
		text.replace(pattern, (address) => {
			void window[report]();

			return '•'.repeat(address.length);
		});

	const coverField = (field) => {
		const isPrivate = field.value.search(pattern) !== -1;

		tell(field.value);

		if (field.placeholder.search(pattern) !== -1) {
			field.placeholder = cover(field.placeholder);
		}

		// Changing the value would change what the page does with it, so only its look changes.
		if (isPrivate && !covered.has(field)) {
			covered.add(field);
			field.style.setProperty('-webkit-text-security', 'disc', 'important');
			void window[report]();
		} else if (!isPrivate && covered.delete(field)) {
			field.style.removeProperty('-webkit-text-security');
		}
	};

	const join = (texts) => texts.map(({ data }) => data).join('');

	/**
	 * Covers the addresses in neighbouring texts, which an address can be split over. Each part keeps its length.
	 */
	const coverTexts = (texts) => {
		const whole = join(texts);
		const shown = hasSign(whole) ? cover(whole) : whole;
		let start = 0;

		if (shown === whole) {
			return;
		}

		for (const text of texts) {
			const part = shown.slice(start, start + text.data.length);

			start += text.data.length;

			if (part !== text.data) {
				text.data = part;
			}
		}
	};

	// The items of a row are read one by one before they are read together, so that a label beside an address stays. Figures
	// that stand beside each other are separate ones, and a number can be split over two items.
	const coverRun = (items) => {
		const texts = items.map(join).filter((text) => text.trim());

		texts.forEach(tell);
		tell(texts.join(' '));
		items.forEach(coverTexts);
		coverTexts(items.flat());
	};

	const isRow = (element) => element && /flex|grid/.test(getComputedStyle(element).display);
	const isLine = (element) => /^(?:inline|contents|ruby)/.test(getComputedStyle(element).display);

	/** Covers everything inside a node. A run is the text between two breaks, as a list for each item of a row. */
	const coverTree = (root) => {
		let run = [[]];
		const endRun = () => {
			coverRun(run);
			run = [[]];
		};
		const read = (node) => {
			if (node.nodeType === Node.TEXT_NODE) {
				// A row does not show the white space between its items.
				if (node.data.trim() || !isRow(node.parentElement)) {
					run.at(-1).push(node);
				}

				return;
			}

			const isElement = node.nodeType === Node.ELEMENT_NODE;

			if (isElement && node.matches('script, style')) {
				return;
			}

			const isItem =
				isElement && (isRow(node.parentElement) || getComputedStyle(node).display.startsWith('inline-'));
			const isBreak = isElement && (node.matches('br, input, textarea') || !(isItem || isLine(node)));
			const separate = () => (isBreak ? endRun() : isItem && run.push([]));

			separate();

			if (isElement && node.matches('input, textarea')) {
				fields.add(node);
				coverField(node);
			}

			node.childNodes.forEach(read);
			separate();

			const shadow = node.shadowRoot ?? shadows.get(node);

			if (shadow) {
				watch(shadow);
			}
		};

		read(root);
		endRun();
	};

	/**
	 * Returns the closest element around a node that starts a line of its own, since an address can begin before the node. A row
	 * with more characters than `most` does not count.
	 */
	const lineAround = (node, most = Infinity) => {
		let around = node;
		const isInRow = (row) => isRow(row) && row.textContent.length <= most;

		while (
			around.parentElement &&
			(around.nodeType === Node.TEXT_NODE || isLine(around) || isInRow(around.parentElement))
		) {
			around = around.parentElement;
		}

		return around;
	};
	const observer = new MutationObserver((changes) => {
		const changed = changes.flatMap(({ type, target, addedNodes, removedNodes }) =>
			type === 'characterData' || removedNodes.length > 0 ? [target] : [...addedNodes],
		);
		const trees = changed
			.filter(({ isConnected }) => isConnected)
			.map((node) => {
				const line = lineAround(node);

				if (hasSign(line.textContent)) {
					return line;
				}

				const near = lineAround(node, MOST_IN_ROW);

				return /\d\D*\d/.test(near.textContent) ? near : node;
			});

		new Set(trees).forEach(coverTree);
	});
	const watch = (root) => {
		observer.observe(root, { subtree: true, childList: true, characterData: true });
		coverTree(root);
	};
	const { attachShadow } = Element.prototype;

	Element.prototype.attachShadow = function (options) {
		const root = attachShadow.call(this, options);

		shadows.set(this, root);
		watch(root);

		return root;
	};
	// A script can fill in a field without any event, so each one is looked at before every frame is drawn.
	const coverFields = () => {
		for (const field of fields) {
			if (field.isConnected) {
				coverField(field);
			} else {
				fields.delete(field);
			}
		}

		requestAnimationFrame(coverFields);
	};

	watch(document);
	// Styles that load after the text decide which texts share a line.
	addEventListener('load', () => coverTree(document));
	requestAnimationFrame(coverFields);
}
