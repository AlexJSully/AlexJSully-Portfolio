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

	const coverTree = (root) => {
		const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);

		for (let node = walker.currentNode; node; node = walker.nextNode()) {
			if (node.nodeType === Node.TEXT_NODE && !node.parentElement?.closest('script, style')) {
				const text = cover(node.data);

				if (text !== node.data) {
					node.data = text;
				}
			} else if (node.nodeType === Node.ELEMENT_NODE) {
				if (node.matches('input, textarea')) {
					fields.add(node);
					coverField(node);
				}

				if (node.shadowRoot && !covered.has(node.shadowRoot)) {
					covered.add(node.shadowRoot);
					watch(node.shadowRoot);
				}
			}
		}
	};
	const observer = new MutationObserver((changes) => {
		for (const { type, target, addedNodes } of changes) {
			(type === 'characterData' ? [target] : addedNodes).forEach(coverTree);
		}
	});
	const watch = (root) => {
		observer.observe(root, { subtree: true, childList: true, characterData: true });
		coverTree(root);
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
	requestAnimationFrame(coverFields);
}
