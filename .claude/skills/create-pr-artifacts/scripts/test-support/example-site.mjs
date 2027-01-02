// A small site with a base and a head version, served for the tests that need a running application.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLive } from '../lib/builders/live.mjs';
import { canConfine } from '../lib/project/confine.mjs';
import { serveSide } from '../lib/project/workspace.mjs';
import { openTestBrowser } from './browser.mjs';
import { commitsOf } from './commits.mjs';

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

/** Returns a command that writes a file, and prints `made`. */
export const writes = (file, text) =>
	`node -e "require('fs').writeFileSync('${file}', '${text}'); console.log('made')"`;

/**
 * Serves both versions and opens the browser.
 *
 * @returns {Promise<{ live: import('../lib/builders/live.mjs').Live, sites: Record<string, { url: string }>, stop: () => Promise<void> }>}
 *     What a builder takes, the two sites, and how to end both.
 */
export async function startExample() {
	const dir = mkdtempSync(join(tmpdir(), 'live-'));

	for (const folder of ['base', 'draft', 'head', 'media', 'out', 'records', 'review']) {
		mkdirSync(join(dir, folder));
	}

	writeFileSync(join(dir, 'base', 'index.html'), page('red', ''));
	writeFileSync(join(dir, 'head', 'index.html'), page('green', '<a id="new" href="/x">New</a>'));

	const run = {
		dir,
		app: APP,
		repo: 'o/r',
		number: 7,
		title: 'x',
		baseRef: 'main',
		baseSha: 'a'.repeat(40),
		headSha: 'b'.repeat(40),
		files: [],
		madeWith: { model: 'unknown' },
		sources: {},
		terms: [],
		trusted: true,
		// Where the computer has no limits, the tests agree to run their own code without them.
		unconfined: !canConfine(),
		screen: { show: 'desktop', reason: 'x', isOnly: false },
		workedMs: 0,
		lastActiveAt: Date.now(),
	};
	const ready = { state: 'ready' };
	const example = createLive(run, {
		openBrowser: openTestBrowser,
		commits: commitsOf({}),
		ensurePrepared: async () => ({ base: ready, head: ready }),
		serveSide,
	});
	const live = await example.get();
	const sites = { base: { url: await live.urlOf('base') }, head: { url: await live.urlOf('head') } };

	const stop = async () => {
		await example.stop();
		rmSync(dir, { recursive: true, force: true });
	};

	return { live, sites, stop };
}
