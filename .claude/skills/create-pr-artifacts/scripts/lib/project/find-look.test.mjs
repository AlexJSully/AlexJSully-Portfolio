import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAX_ICON_BYTES, findLook, findLooks, iconAddress } from './find-look.mjs';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const SVG = Buffer.from('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"/>');
const LIGHT = ':root{--bg:#ffffff;--text:#111111;--accent:#0055cc}';
const DARK = ':root{--bg:#101418;--text:#eceef1;--accent:#f4b555}';

/** Returns a repository that holds these files. */
const repository = (files) => ({
	paths: Object.keys(files),
	readText: async (path) => (path in files ? String(files[path]) : null),
	readBytes: async (path) => (path in files ? Buffer.from(files[path]) : null),
});

/** Two applications with different looks, a design system, and a library without a look. */
const MONOREPO = {
	'package.json': '{}',
	'apps/shop/package.json': '{"displayName":"Shop"}',
	'apps/shop/src/theme.css': LIGHT,
	'apps/shop/public/favicon.png': PNG,
	'apps/admin/package.json': '{}',
	'apps/admin/src/theme.css': DARK,
	'packages/design/package.json': '{}',
	'packages/design/tokens.css': LIGHT.replace('#0055cc', '#aa2200'),
	'libs/parser/go.mod': 'module parser',
	'libs/parser/parse.go': '',
	'libs/parser/e2e/page/style.css': DARK,
};

const looksFor = (changed, appDir = null, files = MONOREPO) => findLooks({ ...repository(files), changed, appDir });

describe('findLooks', () => {
	it('takes the look of the one project that changes, and not of a project beside it', async () => {
		const { app, change } = await looksFor(
			['apps/admin/src/list.ts', 'package-lock.json', 'package.json'],
			'apps/admin',
		);

		assert.equal(change.dir, 'apps/admin');
		assert.equal(change.dark.accent, '#f4b555');
		assert.equal(change.light, null);
		assert.deepEqual(app, change);
	});

	it('keeps the look of the application on screen when several projects change, and gives none to the change', async () => {
		const { app, change } = await looksFor(['apps/shop/src/cart.ts', 'packages/design/tokens.css'], 'apps/shop');

		assert.equal(app.light.accent, '#0055cc');
		assert.equal(app.name, 'Shop');
		assert.match(app.icon, /^data:image\/png;base64,/);
		assert.equal(change, null);
	});

	it('finds none for a library without one, whose only styles belong to a test', async () => {
		assert.deepEqual(await looksFor(['libs/parser/parse.go', 'README.md']), {
			app: null,
			change: null,
			changeDir: 'libs/parser',
		});
	});

	it('finds none for a change to nothing but documentation', async () => {
		assert.equal((await looksFor(['README.md'])).change, null);
	});
});

describe('findLook', () => {
	it('uses no style of an example, a tool, a component, or another project inside', async () => {
		const files = {
			'package.json': '{}',
			'examples/theme.css': DARK,
			'.storybook/theme.css': DARK,
			'src/button.module.css': DARK,
			'site/package.json': '{}',
			'site/theme.css': DARK,
		};

		assert.equal(await findLook('', repository(files)), null);
	});

	it('reads the icon, the name and the colours of a web manifest', async () => {
		const manifest = {
			short_name: 'Diver',
			background_color: '#001020',
			theme_color: '#22aaff',
			icons: [
				{ src: '/icon/512.png', sizes: '512x512' },
				{ src: '/icon/16.png', sizes: '16x16' },
				{ src: '/icon/192.png', sizes: '192x192' },
				{ src: '/icon/mask.png', sizes: '96x96', purpose: 'maskable' },
			],
		};
		const read = [];
		const files = repository({
			'public/icon/manifest.json': JSON.stringify(manifest),
			'public/icon/192.png': PNG,
			'public/icon/512.png': PNG,
		});
		const look = await findLook('', { ...files, readBytes: (path) => read.push(path) && files.readBytes(path) });

		assert.deepEqual(
			[look.name, look.dark.page, look.dark.accent, look.light],
			['Diver', '#001020', '#22aaff', null],
		);
		assert.deepEqual(read, ['public/icon/192.png']);
	});

	it('takes no colours from a manifest whose colour is a grey', async () => {
		const files = { 'manifest.json': '{"background_color":"#fff","theme_color":"#131518"}', 'favicon.svg': SVG };
		const look = await findLook('', repository(files));

		assert.deepEqual([look.light, look.dark, look.source], [null, null, null]);
		assert.match(look.icon, /^data:image\/svg/);
	});

	it('takes the icon that an extension of an editor names', async () => {
		const files = { 'package.json': '{"displayName":"Diver","icon":"media/mark.png"}', 'media/mark.png': PNG };
		const look = await findLook('', repository(files));

		assert.match(look.icon, /^data:image\/png/);
		assert.equal(look.name, 'Diver');
	});

	it('leaves out a name that is filled in later', async () => {
		const files = { 'package.json': '{"displayName":"%name%"}', 'icon.svg': SVG };

		assert.equal((await findLook('', repository(files))).name, null);
	});
});

describe('iconAddress', () => {
	it('goes by what a file holds, and refuses anything but a small image', () => {
		assert.match(iconAddress(PNG), /^data:image\/png;base64,/);
		assert.equal(iconAddress(Buffer.from('<html><script>1</script><svg></svg>')), null);
		assert.equal(iconAddress(Buffer.concat([PNG, Buffer.alloc(MAX_ICON_BYTES)])), null);
		assert.equal(iconAddress(null), null);
	});
});
