import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { OPEN, startExample } from '../../test-support/example-site.mjs';
import { buildDemo } from './demo.mjs';

let live;

let stop;

before(async () => {
	({ live, stop } = await startExample());
});

after(() => stop());

describe('buildDemo', () => {
	it('shows head alone, without the values it stores first', async () => {
		const { markdown } = await buildDemo(live, {
			title: 'Menu',
			summary: 'It opens.',
			kind: 'ui',
			path: '/',
			steps: [{ action: 'store', value: 'seen=1' }, ...OPEN],
		});

		assert.match(markdown, /Recorded with this pull request applied/);
		assert.match(markdown, /What happens\n\n1\. `click button`\n/);
		assert.match(markdown, /made-up saved data \(`seen`\)/);
	});

	it('shows head alone when base cannot follow the steps', async () => {
		const { markdown, video, review } = await buildDemo(live, {
			compare: true,
			title: 'New link',
			summary: 'The link is new.',
			kind: 'ui',
			path: '/',
			steps: [{ action: 'hover', selector: '#new' }],
		});

		assert.match(markdown, /The code before the pull request is not shown, because it could not do `hover #new`/);
		assert.match(markdown, /Recorded with this pull request applied/);
		assert.ok(readFileSync(video).length > 1000);
		assert.ok(readFileSync(review).length > 1000);
	});

	it('replays a command on both commits when asked to compare', async () => {
		const command = `node -p "require('fs').readFileSync('index.html','utf8').length"`;
		const { markdown } = await buildDemo(live, {
			title: 'Count',
			summary: 'Head is longer.',
			kind: 'cli',
			compare: true,
			command,
		});

		assert.match(markdown, /exits with code 0 before and 0 after/);
		assert.match(markdown, /replays the output it printed/);
	});
});
