// Starts what tests need from outside: the installed browser, and a server on a free port.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { openBrowser } from '../lib/browser/browser.mjs';

/** Opens the installed browser, and fails with what to run when there is none. */
export async function openTestBrowser() {
	const browser = await openBrowser();

	assert.ok(browser, 'run `create-pr-artifacts.mjs setup --yes` before these tests');

	return browser;
}

/**
 * Answers requests on a free port of localhost.
 *
 * @param {import('node:http').RequestListener} answer Answers one request.
 * @returns {Promise<{ url: string, stop: () => Promise<void> }>} The address and how to stop it.
 */
export async function serve(answer) {
	const server = createServer(answer);

	await new Promise((done) => server.listen(0, '127.0.0.1', done));

	return {
		url: `http://localhost:${server.address().port}`,
		stop: () =>
			new Promise((done) => {
				server.close(done);
				server.closeAllConnections();
			}),
	};
}

/**
 * Counts the pages of a browser from now on. Every page here has a context of its own.
 *
 * @param {import('playwright-core').Browser} browser The browser.
 * @param {{ failing?: number }} [options] Which page from now on cannot open, counted from 1.
 * @returns {{ open: () => number, most: () => number, stop: () => void }} How many are open, the most that were open at
 *     once, and how to stop counting.
 */
export function countPages(browser, { failing } = {}) {
	const { newContext } = browser;
	const open = () => browser.contexts().length;
	let most = open();
	let asked = 0;

	browser.newContext = async (options) => {
		asked += 1;

		if (asked === failing) {
			throw new Error('no room for another page');
		}

		const context = await newContext.call(browser, options);

		most = Math.max(most, open());

		return context;
	};

	return {
		open,
		most: () => most,
		stop: () => {
			browser.newContext = newContext;
		},
	};
}
