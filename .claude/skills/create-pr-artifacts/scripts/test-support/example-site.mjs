// A small site with a base and a head version, served for the tests that need a running application.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serveFolder, serveSide } from '../lib/project/workspace.mjs';
import { openTestBrowser } from './browser.mjs';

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

	for (const folder of ['base', 'head', 'media', 'out', 'review']) {
		mkdirSync(join(dir, folder));
	}

	writeFileSync(join(dir, 'base', 'index.html'), page('red', ''));
	writeFileSync(join(dir, 'head', 'index.html'), page('green', '<a id="new" href="/x">New</a>'));

	const browser = await openTestBrowser();
	const sites = { base: await serveFolder(join(dir, 'base')), head: await serveFolder(join(dir, 'head')) };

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
	};

	const own = [];
	const live = {
		run,
		browser,
		urlOf: async (side) => sites[side].url,
		failureOf: () => null,
		lacksProject: () => false,
		mayContinue: () => true,
		withOwn({ env = {}, start }) {
			if (Object.keys(env).length === 0 && !start) {
				return this;
			}

			const settings = { ...run, app: { ...APP, env, start: start ?? null } };
			const served = {};

			return {
				...this,
				run: settings,
				usesServiceWorkers: Boolean(start),
				urlOf: async (side) => {
					if (!served[side]) {
						served[side] = serveSide(settings, side);
						own.push(served[side]);
					}

					return (await served[side]).url;
				},
			};
		},
	};

	const stop = async () => {
		const started = await Promise.all(own);

		await Promise.all([browser.close(), ...[...Object.values(sites), ...started].map((site) => site.stop())]);
		rmSync(dir, { recursive: true, force: true });
	};

	return { live, sites, stop };
}
