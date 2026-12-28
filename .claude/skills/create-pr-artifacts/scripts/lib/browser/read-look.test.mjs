import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { openTestBrowser, serve } from '../../test-support/browser.mjs';
import { combineLooks, readPageLook } from './read-look.mjs';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

const PAGES = {
	'/both': `<!doctype html><meta name="application-name" content="Shop"><link rel="icon" href="/mark.png">
		<style>body{background:#fafafa;color:#222;font-family:Barlow,sans-serif}a{color:#0a58ca}
		section{background:#fff;border:1px solid #ddd;border-radius:10px;height:200px}button{background:#c2185b;color:#fff;border:1px solid #c2185b}
		@media(prefers-color-scheme:dark){body{background:oklch(0.2 0 0);color:#eee}section{background:#222;border-color:#444}}</style>
		<section><p>Everything that the shop sells</p><button>Buy</button> <button>Sell</button></section><a href="/">Home</a>`,
	'/dark': '<!doctype html><style>body{background:#131518;color:#fff;font-family:Inter}</style><p>Hello there</p>',
	'/plain': '<!doctype html><h1>Results</h1><a href="/">Back</a>',
	'/broken': null,
};

describe('readPageLook', () => {
	let browser;
	let site;

	before(async () => {
		browser = await openTestBrowser();
		site = await serve((request, response) => {
			const page = PAGES[request.url];

			response.statusCode = page || request.url === '/mark.png' ? 200 : 404;
			response.end(request.url === '/mark.png' ? PNG : page);
		});
	});

	after(async () => {
		await browser.close();
		await site.stop();
	});

	it('reads both themes, the font, the corners, the icon and the name', async () => {
		const look = await readPageLook(browser, `${site.url}/both`);

		assert.deepEqual(look.light, {
			page: '#fafafa',
			card: '#ffffff',
			fg: '#222222',
			muted: null,
			accent: '#c2185b',
			line: '#dddddd',
		});
		assert.equal(look.dark.page, '#161616');
		assert.equal(look.dark.card, '#222222');
		assert.deepEqual([look.radius, look.font, look.name], ['10px', 'Barlow, sans-serif', 'Shop']);
		assert.match(look.icon, /^data:image\/png;base64,/);
	});

	it('finds the one theme of a page that has no other, and uses the colour of its text without another colour', async () => {
		const look = await readPageLook(browser, `${site.url}/dark`);

		assert.equal(look.light, null);
		assert.deepEqual([look.dark.page, look.dark.accent, look.icon], ['#131518', '#ffffff', null]);
	});

	it('finds none on a page with only the styles of the browser, and on one that does not exist', async () => {
		assert.equal(await readPageLook(browser, `${site.url}/plain`), null);
		assert.equal(await readPageLook(browser, `${site.url}/broken`), null);
	});
});

describe('combineLooks', () => {
	const theme = (page, accent) => ({ page, card: null, fg: '#111111', muted: null, accent, line: null });
	const page = {
		light: theme('#fffffe', '#aa0000'),
		dark: null,
		radius: '8px',
		font: 'Inter',
		icon: null,
		name: null,
	};
	const files = {
		dir: 'web',
		source: 'its style sheets',
		light: theme('#ffffff', '#0000aa'),
		dark: theme('#000000', '#00aaff'),
		radius: null,
		font: 'var(--x)',
		icon: 'data:image/png;base64,AA==',
		name: 'Shop',
	};

	it('takes the roles from the files where the page confirms them', () => {
		const look = combineLooks(page, files, 'web');

		assert.deepEqual([look.light, look.dark, look.source], [files.light, files.dark, files.source]);
		assert.deepEqual([look.radius, look.font, look.icon, look.name], ['8px', 'Inter', files.icon, 'Shop']);
	});

	it('takes the colours of the page where the files say something else', () => {
		const look = combineLooks(page, { ...files, light: theme('#ffeecc', '#0000aa') }, 'web');

		assert.deepEqual([look.light, look.dark, look.source], [page.light, null, 'its running page']);
	});

	it('keeps what the files say without a page', () => {
		assert.equal(combineLooks(null, files, 'web'), files);
		assert.equal(combineLooks(page, null, 'web').light, page.light);
	});
});
