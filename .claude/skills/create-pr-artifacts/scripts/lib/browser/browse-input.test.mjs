import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { openTestBrowser } from '../../test-support/browser.mjs';
import { drawInput } from './browse-input.mjs';
import { slideshowProblem } from './measure-motion.mjs';
import { filmScenes } from './record-scenes.mjs';
import { makeVideo } from './stage.mjs';

const INPUT = {
	path: 'demo/<guide>',
	rows: [
		{ path: 'drafts', name: 'drafts', depth: 0, isFolder: true },
		{ path: 'drafts/a.json', name: 'a.json', depth: 1, isFolder: false },
		{ path: 'package.json', name: 'package.json', depth: 0, isFolder: false },
	],
	more: 1,
	opened: [
		{ file: 'package.json', from: 1, lines: ['{', '  "name": "clinic"', '}'], look: 1 },
		{ file: 'drafts/a.json', from: 7, lines: ['{', '  "status": "draft"', '}'], look: 1 },
	],
};

describe('drawInput', () => {
	it('shows every row, marks the ones that open, and says how many are missing', () => {
		const html = drawInput(INPUT);

		assert.match(html, /<header>demo\/&lt;guide&gt;<\/header>/);
		assert.match(html, /class="row file" data-open="1" style="margin-left:26px"><i><\/i>a\.json/);
		assert.match(html, /class="row file" data-open="0" style="margin-left:0px"><i><\/i>package\.json/);
		assert.match(html, /and 1 more file</);
	});
});

describe('browseInput', () => {
	let browser;

	before(async () => {
		browser = await openTestBrowser();
	});

	after(() => browser?.close());

	it('opens each file and points at its line, with enough going on for a demo', async () => {
		const { clips } = await filmScenes(browser, [{ kind: 'input', title: 'The guide', ...INPUT }]);
		const [{ log, length, follow }] = clips;

		assert.equal(follow, false);
		assert.deepEqual(
			log.steps.map(({ box }) => Boolean(box)),
			[true, true, true, true],
		);
		assert.ok(length < 14_000, `${length} ms`);

		const { stillness } = await makeVideo(browser, [clips]);

		assert.equal(slideshowProblem(stillness), null);
	});
});
