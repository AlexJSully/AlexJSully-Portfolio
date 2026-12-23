// Covers the email addresses that a page shows, so that no screenshot or video holds one.

/** The function that a page calls for each address it covers. */
const REPORT = 'createPrArtifactsCovered';

/**
 * Covers the email addresses in a page's text and form fields with dots, and keeps covering any that appear later,
 * also in its frames and in the pages it goes to.
 *
 * @param {import('playwright-core').Page} page The page.
 * @returns {Promise<() => number>} Tells how many were covered so far.
 */
export async function coverEmails(page) {
	let count = 0;

	await page.exposeFunction(REPORT, () => {
		count += 1;
	});
	await page.addInitScript(coverPage, REPORT);

	for (const frame of page.frames()) {
		await frame.evaluate(coverPage, REPORT);
	}

	return () => count;
}

/** Covers the addresses of one document. Runs inside the page, so it uses nothing from this file. */
function coverPage(report) {
	const pattern = /[A-Z0-9][A-Z0-9._%+-]*@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,}/gi;
	const fields = new Set();
	const covered = new WeakSet();
	const shadows = new WeakMap();
	const cover = (text) =>
		text.replace(pattern, (address) => {
			void window[report]();

			return '•'.repeat(address.length);
		});

	const coverField = (field) => {
		const isPrivate = field.value.search(pattern) !== -1;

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

	/**
	 * Covers the addresses in neighbouring texts, which an address can be split over. Each part keeps its length.
	 */
	const coverTexts = (texts) => {
		const whole = texts.map(({ data }) => data).join('');
		const shown = whole.includes('@') ? cover(whole) : whole;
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

	// The items of a row are read one by one before they are read together, so that a label beside an address stays.
	const coverRun = (items) => {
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

	/** Returns the closest element around a node that starts a line of its own, since an address can begin before the node. */
	const lineAround = (node) => {
		let around = node;

		while (
			around.parentElement &&
			(around.nodeType === Node.TEXT_NODE || isRow(around.parentElement) || isLine(around))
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

				return line.textContent.includes('@') ? line : node;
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
