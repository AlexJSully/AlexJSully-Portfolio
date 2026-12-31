import assert from 'node:assert/strict';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { countPages, serve } from '../../test-support/browser.mjs';
import { OPEN, startExample } from '../../test-support/example-site.mjs';
import { DRAG, THINGS, mapPage } from '../../test-support/map-page.mjs';
import { makePage } from '../../test-support/recorded.mjs';
import { pageProblems } from '../core/text/guard.mjs';
import { measureVisualDiff } from './visual-diff.mjs';

const STATE = { covers: ['menu'], title: 'Open menu', summary: 'Turns green.', path: '/', steps: OPEN };

let live;
let sites;
let stop;

before(async () => {
	({ live, sites, stop } = await startExample());
});

after(() => stop());

/** Captures some states, and draws the page. */
const make = (used, form) => makePage('visual-diff', used.run, form, measureVisualDiff(used, form));

/** Serves a page with noise of some size, which no quality makes small, and which is the same in every picture of a commit. */
const serveNoise = (width, height) =>
	serve((request, response) => {
		response.setHeader('content-type', 'text/html');
		response.end(`<!doctype html><meta name="viewport" content="width=device-width"><title>x</title><style>body{margin:0}canvas{display:block}</style><canvas id="noise" width="${width}" height="${height}"></canvas><script>
			const canvas = document.querySelector('canvas').getContext('2d');
			const image = canvas.createImageData(${width}, ${height});
			let seed = ${request.url.startsWith('/base') ? 1 : 2};
			for (let index = 0; index < image.data.length; index += 1) {
				seed = (seed * 48271) % 2147483647;
				image.data[index] = index % 4 === 3 ? 255 : seed % 256;
			}
			canvas.putImageData(image, 0, 0);
		</script>`);
	});

describe('measureVisualDiff', () => {
	for (const [where, shownOn] of [
		['both commits', ['base', 'head']],
		['the commit before alone', ['base']],
		['the commit after alone', ['head']],
	]) {
		it(`keeps no picture of a page that shows what can be about a real person on ${where}`, () =>
			keepsNone(shownOn));
	}

	/** Checks that no picture is kept when a page shows a phone number on some commits. */
	async function keepsNone(shownOn) {
		const site = await serve((request, response) => {
			const isShown = shownOn.some((side) => request.url.startsWith(`/${side}`));

			response.setHeader('content-type', 'text/html');
			response.end(`<!doctype html><title>x</title><p>${isShown ? '555-234-5678' : 'nobody'}</p>`);
		});
		const review = join(live.run.dir, 'review', 'state-1.jpg');

		rmSync(review, { force: true });

		try {
			await assert.rejects(
				make({ ...live, urlOf: async (side) => `${site.url}/${side}` }, { states: [{ ...STATE, steps: [] }] }),
				({ message }) => {
					assert.match(message, /the page at `\/` holds a phone number/);
					assert.doesNotMatch(message, /234-5678/);

					return true;
				},
			);
			assert.ok(!existsSync(review));
		} finally {
			await site.stop();
		}
	}

	it('pins what the change did and ignores what moves by itself', async () => {
		const { text, review } = await make(live, { states: [STATE] });

		assert.deepEqual(pageProblems(text), []);
		assert.match(text, /data-tip="button &quot;Menu&quot;"/);
		assert.ok(existsSync(review[0]));
		assert.match(text, /change by themselves/);
		assert.doesNotMatch(text, /title="canvas#noise"/);
	});

	it('makes no page when head cannot reach the state', async () => {
		const steps = [{ action: 'waitFor', selector: '#never' }];

		await assert.rejects(
			make(live, { states: [{ ...STATE, steps }] }),
			/"Open menu": head could not do `waitFor #never`/,
		);
	});

	it('leaves out a state that cannot be shown, and says so', async () => {
		const lost = { ...STATE, covers: ['lost'], title: 'Lost', steps: [{ action: 'waitFor', selector: '#never' }] };
		const { text, review, summary, covers } = await make(live, { states: [lost, STATE] });

		assert.ok(text.includes('Open menu') && !text.includes('Lost'));
		assert.equal(review.length, 1);
		assert.deepEqual(covers, ['menu']);
		assert.match(summary, /^shows "Open menu"; left out "Lost": head could not do/);
	});

	it('opens at most three pages at once, one of them its own', async () => {
		const pages = countPages(live.browser);

		try {
			await make(live, { states: [STATE] });

			assert.equal(pages.most(), 3);
			assert.equal(pages.open(), 0);
		} finally {
			pages.stop();
		}
	});

	it('leaves no page open when one of its captures fails', async () => {
		const pages = countPages(live.browser);
		// Nothing can answer on this port, so head fails while base is still loading.
		const halfGone = {
			...live,
			urlOf: async (side) => (side === 'head' ? 'http://localhost:9' : live.urlOf(side)),
		};

		try {
			await assert.rejects(make(halfGone, { states: [STATE] }), /did not load/);
			assert.equal(pages.open(), 0);
		} finally {
			pages.stop();
		}
	});

	it('shows a page that only head has, and says how base answered', async () => {
		writeFileSync(join(live.run.dir, 'head', 'new.html'), '<h1>New</h1>');

		const { text } = await make(live, { states: [{ ...STATE, path: '/new.html', steps: [] }] });

		assert.match(text, /<li>The page answered with status 404 on base, and its screenshot shows that/);
	});

	it('makes no page of a server error on head', async () => {
		const broken = await serve((_, response) => response.writeHead(500).end('Oh no'));
		const failing = { ...live, urlOf: async (side) => (side === 'head' ? broken.url : sites.base.url) };

		try {
			await assert.rejects(
				make(failing, { states: [{ ...STATE, steps: [] }] }),
				/"Open menu": head answered with status 500 on (?:desktop|mobile)/,
			);
		} finally {
			await broken.stop();
		}
	});

	it('captures a mobile app on a phone alone', async () => {
		const run = { ...live.run, screen: { show: 'phone', reason: 'x', isOnly: true } };
		const { text } = await make({ ...live, run }, { states: [STATE] });

		assert.ok(text.includes('class="size size--mobile"') && !text.includes('class="size size--desktop"'));
	});

	it('starts both commits from one scene, and names a change in a picture after what it is beside', async () => {
		const map = { ...STATE, title: 'Road', path: '/map.html', steps: [DRAG] };
		const withScene = (scene) => ({
			...live,
			run: { ...live.run, scene: { about: 'one map', things: THINGS, ...scene } },
		});

		writeFileSync(join(live.run.dir, 'base', 'map.html'), mapPage());
		writeFileSync(join(live.run.dir, 'head', 'map.html'), mapPage({ camera: 60, builds: true }));

		await assert.rejects(make(withScene({}), { states: [map] }), /"Road": .*the depot/s);

		const { text } = await make(withScene({ set: 'game.look(30)' }), { states: [map] });

		assert.match(text, /data-tip="(?:At|Beside) the (?:depot|home)"/);
		assert.match(text, /Drag from the depot to the home/);
		// The drag moves the map on base, and builds a road on head.
		assert.match(text, /the view at different places: the (?:depot|home) is \d+ pixels away/);
		assert.match(text, /one map/);
	});

	it('says how large a page would be that has too many pictures, and which states to leave out', async () => {
		const site = await serveNoise(1280, 800);
		const states = ['One', 'Two', 'Three'].map((title) => ({ ...STATE, title, steps: [] }));

		try {
			await assert.rejects(
				measureVisualDiff({ ...live, urlOf: async (side) => `${site.url}/${side}` }, { states }),
				({ message, review }) => {
					assert.match(
						message,
						/^the page of 3 states has \d\.\d\d MB at the lowest quality, and 0\.95 MB is the most: leave out the states that show the least$/,
					);
					assert.equal(review.length, 3);

					return true;
				},
			);
		} finally {
			await site.stop();
		}
	});

	it('keeps every state on a page that gets too large, and leaves out pictures on a phone from the last one on', async () => {
		const site = await serveNoise(390, 300);
		const titles = ['One', 'Two', 'Three', 'Four'];
		const states = titles.map((title) => ({ ...STATE, title, steps: [] }));

		try {
			const used = { ...live, urlOf: async (side) => `${site.url}/${side}` };
			const { text, summary } = await make(used, { states });

			assert.ok(Buffer.byteLength(text) <= 1_048_576);
			assert.deepEqual(pageProblems(text), []);

			for (const title of titles) {
				assert.ok(text.includes(`>${title}<`), title);
			}

			assert.match(
				summary,
				/^shows "One", "Two", "Three", "Four"; left out the pictures on a phone of .*"Four", because the page/,
			);
			assert.doesNotMatch(summary, /phone of "One"/);
			assert.match(text, /Its pictures are left out, because GitHub takes no larger page/);
		} finally {
			await site.stop();
		}
	});

	it('makes no page when nothing changed', async () => {
		const same = { ...live, urlOf: async () => sites.head.url };

		await assert.rejects(
			make(same, { states: [STATE] }),
			(error) => /no pixel changed/.test(error.message) && existsSync(error.review[0]),
		);
	});
});
