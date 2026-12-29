import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { openTestBrowser, serve } from '../../test-support/browser.mjs';
import { CliError } from '../core/cli-error.mjs';
import { describeLooks, findArtifactLooks } from './looks.mjs';

const theme = (page, accent) => ({ page, card: null, fg: '#111111', muted: null, accent, line: null });
const lookOf = (dir, accent) => ({
	dir,
	source: 'its style sheets',
	light: theme('#ffffff', accent),
	dark: null,
	radius: null,
	font: null,
	icon: null,
	name: null,
});
const SHOP = lookOf('shop', '#0055cc');
const DESIGN = lookOf('design', '#aa2200');
const APP = { kind: 'node', dir: 'shop', start: 'serve', path: '/', env: {} };
const SETTINGS = { dir: '/none', app: APP, trusted: false };
const NEVER = { get: () => assert.fail('the application must not start') };
const TOUR = { 'code-tour': {}, architecture: {} };

/** Returns the folder of the look of each artifact in the data. */
async function dirsOf(looks, data, settings = SETTINGS) {
	const lookFor = await findArtifactLooks({ looks }, settings, data, NEVER, () => {});

	return Object.fromEntries(Object.keys(data).map((name) => [name, lookFor(name)?.dir ?? null]));
}

describe('findArtifactLooks', () => {
	it('gives what runs the look of the application, and what shows code that of the project that changes', async () => {
		const data = { ...TOUR, 'visual-diff': {}, demo: {}, performance: { page: {} } };

		assert.deepEqual(await dirsOf({ app: SHOP, change: DESIGN, changeDir: 'design' }, data), {
			'code-tour': 'design',
			architecture: 'design',
			'visual-diff': 'shop',
			demo: 'shop',
			performance: 'shop',
		});
	});

	it('gives a situation that is played on a page the look of the application, and any other that of the project', async () => {
		const page = { cases: [{ page: { path: '/' } }] };
		const data = { network: { cases: [{ command: 'x' }] }, 'bug-fix': page };

		assert.deepEqual(await dirsOf({ app: SHOP, change: DESIGN, changeDir: 'design' }, data), {
			network: 'design',
			'bug-fix': 'shop',
		});
	});

	it('gives code of several projects, and the time of a command among them, the standard look', async () => {
		const data = { ...TOUR, 'visual-diff': {}, performance: { timing: [{}] } };

		assert.deepEqual(await dirsOf({ app: SHOP, change: null, changeDir: null }, data), {
			'code-tour': null,
			architecture: null,
			'visual-diff': 'shop',
			performance: null,
		});
	});

	it('gives none when the data turns the look off, and none to what is skipped', async () => {
		const looks = { app: SHOP, change: SHOP, changeDir: 'shop' };

		assert.deepEqual(await dirsOf(looks, { ...TOUR, look: { skip: 'Another design.' } }), {
			'code-tour': null,
			architecture: null,
			look: null,
		});
		assert.deepEqual(await dirsOf(looks, { 'code-tour': { skip: 'x' } }), { 'code-tour': null });
	});

	it('uses no look of a folder that the data replaces with another application', async () => {
		const settings = { ...SETTINGS, app: { ...APP, dir: 'admin' } };

		assert.deepEqual(await dirsOf({ app: SHOP, change: null, changeDir: null }, { demo: {} }, settings), {
			demo: null,
		});
	});

	describe('with a running application', () => {
		let browser;
		let site;

		before(async () => {
			browser = await openTestBrowser();
			site = await serve((_request, response) =>
				response.end(
					'<style>body{background:#101418;color:#eee}button{background:#e91e63}</style><p>Hello</p><button>Go</button>',
				),
			);
		});

		after(async () => {
			await browser.close();
			await site.stop();
		});

		it('reads the look of its page once, for its code as well', async () => {
			const run = { looks: { app: null, change: null, changeDir: 'shop' } };
			const settings = { ...SETTINGS, trusted: true };
			const data = { ...TOUR, demo: {} };
			const live = { get: async () => ({ browser, urlOf: async () => site.url }) };
			const lookFor = await findArtifactLooks(run, settings, data, live, () => {});

			assert.equal(lookFor('demo').dark.accent, '#e91e63');
			assert.equal(lookFor('code-tour'), lookFor('demo'));

			const again = await findArtifactLooks(run, settings, data, NEVER, () => {});

			assert.deepEqual(again('demo'), lookFor('demo'));
		});
	});

	it('says why the page was not read, and goes on with what the files say', async () => {
		const lines = [];
		const run = { looks: { app: SHOP, change: SHOP, changeDir: 'shop' } };
		const live = { get: () => Promise.reject(new CliError('`npm run build` failed')) };
		const lookFor = await findArtifactLooks(run, { ...SETTINGS, trusted: true }, { demo: {} }, live, (line) =>
			lines.push(line),
		);

		assert.deepEqual(lookFor('demo'), SHOP);
		assert.deepEqual(lines, ['The look of the running page was not read: `npm run build` failed']);
	});
});

describe('describeLooks', () => {
	it('names each design once, with its artifacts, and says nothing without one', () => {
		assert.match(
			describeLooks({ architecture: DESIGN, 'visual-diff': SHOP, demo: SHOP, performance: null }),
			/^Look: that of `design` \(colours from its style sheets\) for architecture\. Its tags for made, .+ have standard colours\. that of `shop` \([^)]*\) for visual-diff, demo\. /,
		);
		assert.equal(describeLooks({ demo: null }), null);
	});
});
