import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { openTestBrowser, serve } from '../../test-support/browser.mjs';
import { DRAG, THINGS, mapPage } from '../../test-support/map-page.mjs';
import { nameThings } from '../browser/scene-setup.mjs';
import { measurePage } from './measure-page.mjs';

const MEGABYTE = 1_000_000;

let browser;
let server;
let origin;

/** Returns a page whose button makes scripts keep `count` more objects, and asks for data `calls` times. */
const page = (count, calls) => `<!doctype html><h1>Hello</h1><link rel="stylesheet" href="https://example.com/a.css">
	<button onclick="window.kept = Array.from({ length: ${count} }, (_, i) => ({ i }));
		for (let i = 0; i < ${calls}; i += 1) fetch('/data?' + i)">Fill</button>`;

before(async () => {
	browser = await openTestBrowser();
	server = await serve((request, response) => {
		if (request.url.startsWith('/data')) {
			response.end('x'.repeat(100));
		} else if (request.url.endsWith('.js')) {
			response.setHeader('content-type', 'text/javascript');
			response.end('for (const end = performance.now() + 30; performance.now() < end; );');
		} else if (request.url.endsWith('/stored')) {
			const file = request.url.startsWith('/head') ? 'new' : 'old';

			response.setHeader('content-type', 'text/html');
			response.end(
				`<!doctype html><script src="/${file}-1a2b3c4d.js"></script><script src="/both.js"></script><button>Go</button><a href="/both">Next</a>`,
			);
		} else if (request.url.endsWith('/record')) {
			const id = request.url.startsWith('/head') ? 'abcd5678' : 'abcd1234';

			response.setHeader('content-type', 'text/html');
			response.end(`<!doctype html><p>Record</p><script>fetch('/data/${id}')</script>`);
		} else if (request.url.endsWith('/saved')) {
			const script = request.url.startsWith('/head') ? '<script src="/saved.js"></script>' : '';

			response.setHeader('content-type', 'text/html');
			response.end(
				`<!doctype html><p>Saved</p><script>if (localStorage.getItem('seen')) document.write('${script.replace('</', String.raw`<\/`)}')</script>`,
			);
		} else if (request.url.endsWith('/map')) {
			response.setHeader('content-type', 'text/html');
			response.end(mapPage({ camera: request.url.startsWith('/head') ? 60 : 0 }));
		} else {
			const isHead = request.url === '/head/';

			response.setHeader('content-type', 'text/html');
			response.end(isHead ? page(300_000, 1) : page(1, 4));
		}
	});
	origin = server.url;
});

after(() => Promise.all([browser?.close(), server?.stop()]));

describe('measurePage', () => {
	it('measures paint, work, network calls, and the memory that is left after the steps', async () => {
		const origins = { base: `${origin}/base`, head: `${origin}/head` };
		const steps = [{ action: 'click', selector: 'button' }];
		const { series, requests, notes } = await measurePage(browser, origins, { path: '/', steps });
		const memory = series.at(-1);

		assert.deepEqual(
			series.map(({ name }) => name),
			[
				'Largest contentful paint',
				'Main-thread work, loading',
				'Main-thread work, using the page',
				'Network calls, loading',
				'Network calls, using the page',
				'Data calls, using the page',
				'Received, using the page',
				'JavaScript memory',
			],
		);
		assert.ok(series.every(({ group }) => group === 'The page `/`'));
		assert.ok(series.every(({ base, head }) => base.length === 5 && head.length === 5));
		assert.deepEqual(
			series.slice(3, 7).map(({ base, head }) => [base[0], head[0]]),
			[
				[2, 2],
				[4, 1],
				[4, 1],
				[400, 100],
			],
		);
		assert.deepEqual(
			requests.filter(({ type }) => type !== 'document'),
			[{ phase: 'using', type: 'fetch', name: '/data', base: 4, head: 1 }],
		);
		assert.deepEqual(notes, []);
		assert.ok(Math.min(...memory.head) > Math.max(...memory.base) + 3 * MEGABYTE);
	});

	it('leaves out what the steps cost when there are none', async () => {
		const { series } = await measurePage(browser, { base: origin, head: origin }, { path: '/', steps: [] });

		assert.ok(series.every(({ name }) => !name.includes('using the page') && !name.startsWith('Data calls')));
	});

	it('measures only the figures that are asked for, even where nothing differs', async () => {
		const steps = [
			{ action: 'click', selector: 'button' },
			{ action: 'wait', value: '1200' },
		];
		const figures = ['frames', 'response', 'shift'];
		const { series } = await measurePage(browser, { base: origin, head: origin }, { path: '/', steps, figures });

		assert.deepEqual(
			series.map(({ name, unit }) => `${name}, ${unit}`),
			[
				'Frame rate, fps',
				'Slowest frames, ms',
				'Work per frame, ms',
				'Most memory while playing, bytes',
				'Slowest response to an action, ms',
				'Layout shift, score',
			],
		);
		assert.equal(series[0].better, 'more');
	});

	it('measures the same drag on both commits, from one view, and refuses to measure two', async () => {
		const setup = { about: 'one map', things: THINGS, set: 'game.look(30)' };
		const measure = (scene) =>
			measurePage(
				browser,
				{ base: `${origin}/base`, head: `${origin}/head` },
				{
					path: '/map',
					steps: nameThings([DRAG], THINGS),
					figures: ['response'],
					setups: { base: { ...scene, side: 'base' }, head: { ...scene, side: 'head' } },
				},
			);

		assert.equal((await measure(setup)).series[0].base.length > 0, true);
		await assert.rejects(measure({ ...setup, set: undefined }), ({ isUnfair }) => isUnfair);
	});

	it('keeps the scene when a step stores a value, and counts neither as use of the page', async () => {
		const setup = { about: 'x', set: "document.body.insertAdjacentHTML('beforeend', '<i>made</i>')" };
		const steps = [
			{ action: 'store', value: 'seen=1' },
			{ action: 'click', selector: 'i' },
		];
		const { series } = await measurePage(
			browser,
			{ base: origin, head: origin },
			{ path: '/', steps, figures: ['network'], setups: { base: setup, head: setup } },
		);

		assert.deepEqual(
			series.map(({ name }) => name),
			['Network calls, loading'],
		);
	});

	it('counts no file twice and gives no impossible time when a step stores a value without a scene', async () => {
		const steps = [
			{ action: 'store', value: 'seen=1' },
			{ action: 'click', selector: 'button' },
		];
		const { series, requests } = await measurePage(
			browser,
			{ base: `${origin}/base`, head: `${origin}/head` },
			{ path: '/stored', steps, figures: ['work', 'network'] },
		);

		assert.deepEqual(
			series.map(({ name }) => name),
			['Main-thread work, loading', 'Main-thread work, using the page', 'Network calls, loading'],
		);
		assert.ok(series.every(({ base, head }) => [...base, ...head].every((value) => value >= 0)));
		// The two sites of this test have addresses of their own, so their documents differ as well.
		assert.deepEqual(
			requests.filter(({ type }) => type !== 'document'),
			[
				{ phase: 'loading', type: 'script', name: '/new-*.js', base: 0, head: 1 },
				{ phase: 'loading', type: 'script', name: '/old-*.js', base: 1, head: 0 },
			],
		);
	});

	it('counts what the page loads only for a value that a step or the scene stored before', async () => {
		const scene = { about: 'x', store: { seen: '1' } };

		for (const target of [
			{ steps: [{ action: 'store', value: 'seen=1' }] },
			{ steps: [], setups: { base: scene, head: scene } },
		]) {
			const { series, requests } = await measurePage(
				browser,
				{ base: `${origin}/base`, head: `${origin}/head` },
				{ path: '/saved', figures: ['network'], ...target },
			);

			assert.deepEqual(
				series.map(({ name, base, head }) => [name, Math.max(...base), Math.min(...head)]),
				[['Network calls, loading', 1, 2]],
			);
			assert.deepEqual(
				requests.filter(({ type }) => type !== 'document'),
				[{ phase: 'loading', type: 'script', name: '/saved.js', base: 0, head: 1 }],
			);
		}
	});

	it('tells requests for two records apart, whose numbers look like the hash of a build', async () => {
		const { requests } = await measurePage(
			browser,
			{ base: `${origin}/base`, head: `${origin}/head` },
			{ path: '/record', steps: [], figures: ['network'] },
		);

		assert.deepEqual(
			requests.filter(({ type }) => type === 'fetch'),
			[
				{ phase: 'loading', type: 'fetch', name: '/data/abcd1234', base: 1, head: 0 },
				{ phase: 'loading', type: 'fetch', name: '/data/abcd5678', base: 0, head: 1 },
			],
		);
	});

	it('leaves out the work of steps that open another page, and says why', async () => {
		const { series, notes } = await measurePage(
			browser,
			{ base: origin, head: origin },
			{ path: '/stored', steps: [{ action: 'click', selector: 'a' }], figures: ['work'] },
		);

		assert.deepEqual(
			series.map(({ name }) => name),
			['Main-thread work, loading'],
		);
		assert.match(notes[0], /a step opens another page/);
	});

	it('says which step failed', async () => {
		const steps = [{ action: 'press', value: 'NoSuchKey' }];

		await assert.rejects(
			measurePage(browser, { base: origin, head: origin }, { path: '/', steps }),
			/`press "NoSuchKey"` failed: .* on the base commit/,
		);
	});
});
