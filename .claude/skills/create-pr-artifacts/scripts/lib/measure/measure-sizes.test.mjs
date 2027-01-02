import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { arch, cpus, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { openTestBrowser, serve } from '../../test-support/browser.mjs';
import { serveFolder } from '../project/workspace.mjs';
import {
	describeSystem,
	describeTools,
	findOutput,
	measureFolder,
	measurePageLoad,
	stableName,
} from './measure-sizes.mjs';

let root;

before(() => {
	root = mkdtempSync(join(tmpdir(), 'measure-'));

	for (const [path, contents] of Object.entries({
		'site/index.html': '<link rel="stylesheet" href="a.css"><script src="app-1a2b3c4d.js"></script>',
		'site/a.css': 'a{}',
		'site/app-1a2b3c4d.js': `'${'x'.repeat(998)}'`,
		'site/app-1a2b3c4d.js.map': '{}',
		'site/.hidden/secret.js': '1',
		'site/node_modules/x/index.js': '1',
	})) {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), contents);
	}
});

after(() => rmSync(root, { recursive: true, force: true }));

describe('stableName', () => {
	for (const [path, expected] of [
		['assets/index-BdK3f9Qa.js', 'assets/index-*.js'],
		['chunks/0a1b2c3d4e5f6a7b.js', 'chunks/*.js'],
		['main.8f3a9c21.css', 'main.*.css'],
		['js/ConsentGate.RFb_g5CH.js', 'js/ConsentGate.*.js'],
		['js/link-icon-service.CbkMYO-e.js', 'js/link-icon-service.*.js'],
		['js/page.MyWidget.js', 'js/page.MyWidget.js'],
		['js/245.89266350.chunk.js', 'js/245.*.chunk.js'],
		['js/Report2A.min.js', 'js/Report2A.min.js'],
		['x7Kd92LmQpT4sWv1/_buildManifest.js', '*/_buildManifest.js'],
		['media/inter-latin.woff2', 'media/inter-latin.woff2'],
		['images/background-photo.png', 'images/background-photo.png'],
	]) {
		it(`turns ${path} into ${expected}`, () => assert.equal(stableName(path), expected));
	}
});

describe('measureFolder', () => {
	it('adds up what ships, leaving out source maps, packages and hidden files', () => {
		const { groups, files } = measureFolder(join(root, 'site'));

		assert.deepEqual(Object.keys(groups).sort(), ['CSS', 'HTML', 'JavaScript']);
		assert.equal(groups.JavaScript.raw, 1000);
		assert.ok(groups.JavaScript.gzip < 100);
		assert.deepEqual(Object.keys(files).sort(), ['a.css', 'app-*.js', 'index.html']);
	});
});

describe('findOutput', () => {
	it('prefers the folder it is told about, then a usual one', () => {
		mkdirSync(join(root, 'app/dist'), { recursive: true });
		mkdirSync(join(root, 'app/web'), { recursive: true });

		assert.equal(findOutput(join(root, 'app'), { kind: 'node', outputDir: null }), 'dist');
		assert.equal(findOutput(join(root, 'app'), { kind: 'node', outputDir: 'web' }), 'web');
		assert.equal(findOutput(join(root, 'site'), { kind: 'node', outputDir: null }), null);
		assert.equal(findOutput(join(root, 'site'), { kind: 'static' }), '');
	});

	it('takes a usual folder of a project without a page only when it is built', () => {
		assert.equal(findOutput(join(root, 'app'), { kind: 'none', build: null }), null);
		assert.equal(findOutput(join(root, 'app'), { kind: 'none', build: 'make' }), 'dist');
	});
});

describe('describeSystem', () => {
	it('names the system and the version of Node.js, and nothing else of the computer', () => {
		const [{ model }] = cpus();

		assert.match(describeSystem(true), /^(?:macOS|Windows|Linux|\w+), Node\.js \d+\.\d+\.\d+$/);
		assert.match(describeSystem(false), /^\w+$/);
		assert.ok(![model.trim(), arch(), 'core'].some((word) => describeSystem(true).includes(word)));
	});
});

describe('describeTools', () => {
	it('names the version of a tool that a command uses, and leaves out one that is unknown or missing', async () => {
		const folder = join(root, 'tools');

		mkdirSync(folder);
		writeFileSync(join(folder, 'go'), '#!/bin/sh\necho go version go1.2.3 x/y\n', { mode: 0o755 });

		const options = { cwd: root, env: { PATH: `${folder}:/bin:/nowhere` } };

		assert.deepEqual(await describeTools([null, 'cd a && go build', 'cargo test', 'make'], options), ['Go 1.2.3']);
	});
});

describe('measurePageLoad', () => {
	it('leaves out a stream that stays open', async () => {
		const browser = await openTestBrowser();
		const site = await serve((request, response) => {
			response.setHeader('content-type', request.url === '/' ? 'text/html' : 'text/event-stream');
			response.write(request.url === '/' ? '<script>new EventSource("/live")</script>' : 'data: 1\n\n');

			if (request.url === '/') {
				response.end();
			}
		});

		try {
			const { groups } = await measurePageLoad(browser, site.url, '/');

			assert.deepEqual(Object.keys(groups), ['HTML']);
		} finally {
			await Promise.all([browser.close(), site.stop()]);
		}
	});

	it('counts what a page downloaded before it went on to another one', async () => {
		const browser = await openTestBrowser();
		const site = await serve((request, response) => {
			const [type, body] = {
				'/': [
					'text/html',
					'<script src="/a.js"></script><script>onload = () => setTimeout(() => (location.href = "/next"), 300)</script>',
				],
				'/a.js': ['text/javascript', `'${'x'.repeat(998)}'`],
			}[request.url] ?? ['text/html', '<h1>Next</h1>'];

			response.writeHead(200, { 'content-type': type }).end(body);
		});

		try {
			assert.equal((await measurePageLoad(browser, site.url, '/')).groups.JavaScript.raw, 1000);
		} finally {
			await Promise.all([browser.close(), site.stop()]);
		}
	});

	it('tells a development server from one that serves built files', async () => {
		const browser = await openTestBrowser();
		const site = await serve((request, response) => {
			const script = request.url === '/dev' ? '/@vite/client' : '/app.js';
			const isPage = !/client|js$/.test(request.url);

			response.setHeader('content-type', isPage ? 'text/html' : 'text/javascript');
			response.end(isPage ? `<script type="module" src="${script}"></script>` : 'export {}');
		});

		try {
			assert.equal((await measurePageLoad(browser, site.url, '/dev')).isDevelopment, true);
			assert.equal((await measurePageLoad(browser, site.url, '/built')).isDevelopment, false);
		} finally {
			await Promise.all([browser.close(), site.stop()]);
		}
	});

	it('adds up what one page downloads', async () => {
		const browser = await openTestBrowser();

		const site = await serveFolder(join(root, 'site'));

		try {
			const { groups, requests } = await measurePageLoad(browser, site.url, '/');

			assert.equal(groups.JavaScript.raw, 1000);
			assert.equal(groups.CSS.raw, 3);
			assert.ok(requests >= 3);
			await assert.rejects(measurePageLoad(browser, site.url, '/none'), /`\/none` answered with status 404/);

			writeFileSync(
				join(root, 'site', 'small.html'),
				'<!doctype html><meta name="viewport" content="width=device-width"><script>if (innerWidth < 500) fetch("/small.html?phone")</script>',
			);

			const at = async (size) => (await measurePageLoad(browser, site.url, '/small.html', size)).requests;

			assert.ok((await at('mobile')) > (await at('desktop')));
		} finally {
			await Promise.all([browser.close(), site.stop()]);
		}
	});
});
