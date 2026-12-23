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
