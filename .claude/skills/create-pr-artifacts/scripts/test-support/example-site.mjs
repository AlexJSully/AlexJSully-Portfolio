// A small site with a base and a head version, served for the tests that need a running application.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openBrowser } from '../lib/browser/browser.mjs';
import { serveFolder } from '../lib/project/workspace.mjs';

/** Settings of a static site at the root of its repository. */
export const APP = {
	kind: 'static',
	dir: '',
	installDir: '',
	install: null,
	build: null,
	start: null,
	outputDir: null,
	path: '/',
	env: {},
};

/** A page whose button and size differ between the commits, and with noise from the clock that changes by itself. */
const page = (
	colour,
	extra,
) => `<!doctype html><title>x</title><style>body{margin:0}button{width:200px;height:60px;border:0}
	.open{background:${colour}}#noise{position:absolute;top:300px;left:0}</style>
	<button onclick="this.classList.toggle('open')">Menu</button>${extra}
	<canvas id="noise" width="96" height="40"></canvas><script>
		const context = noise.getContext('2d');
		const image = context.createImageData(96, 40);
		let seed = Math.round(performance.timeOrigin * 1000) % 2147483647;
		image.data.forEach((_, index) => {
			seed = (seed * 16807) % 2147483647;
			image.data[index] = index % 4 === 3 ? 255 : seed & 255;
		});
		context.putImageData(image, 0, 0);
	</script>`;

/** A step that opens the menu of the site. */
export const OPEN = [{ action: 'click', selector: 'button' }];

/** Steps that use a page with a button enough for a demo. */
export const USE = [...OPEN, ...OPEN, ...OPEN];

/**
 * Serves both versions and opens the browser.
 *
 * @returns {Promise<{ live: import('../lib/builders/live.mjs').Live, sites: Record<string, { url: string }>, stop: () => Promise<void> }>}
 *     What a builder takes, the two sites, and how to end both.
 */
export async function startExample() {
	const dir = mkdtempSync(join(tmpdir(), 'live-'));

	for (const folder of ['base', 'head', 'media', 'out', 'review']) {
		mkdirSync(join(dir, folder));
	}

	writeFileSync(join(dir, 'base', 'index.html'), page('red', ''));
	writeFileSync(join(dir, 'head', 'index.html'), page('green', '<a id="new" href="/x">New</a>'));

	const browser = await openBrowser();

	assert.ok(browser, 'run `create-pr-artifacts.mjs setup --yes` before these tests');
	const sites = { base: await serveFolder(join(dir, 'base')), head: await serveFolder(join(dir, 'head')) };

	const run = {
		dir,
		app: APP,
		repo: 'o/r',
		number: 7,
		title: 'x',
		baseRef: 'main',
		headRef: 'f',
		baseSha: 'a'.repeat(40),
		headSha: 'b'.repeat(40),
		files: [],
	};

	const live = { run, browser, urlOf: async (side) => sites[side].url, mayContinue: () => true };

	const stop = async () => {
		await Promise.all([browser.close(), sites.base.stop(), sites.head.stop()]);
		rmSync(dir, { recursive: true, force: true });
	};

	return { live, sites, stop };
}
