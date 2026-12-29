import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { APP, OPEN, startExample } from '../../test-support/example-site.mjs';
import { FAKE_SECRET } from '../../test-support/fake-secret.mjs';
import { DRAG, THINGS, mapPage } from '../../test-support/map-page.mjs';
import { CliError } from '../core/cli-error.mjs';
import { pageProblems } from '../core/guard.mjs';
import { buildPerformance, describeDoubt } from './performance.mjs';

const METHOD = { calls: 'The `main` function.', input: 'No data.', perRun: 'Starts once.', leavesOut: 'Nothing.' };

let live;
let stop;

before(async () => {
	({ live, stop } = await startExample());
});

after(() => stop());

describe('describeDoubt', () => {
	const same = { base: [5, 6, 7], head: [6, 7, 8] };
	const less = { base: [5, 6, 7], head: [1, 2, 3] };

	it('doubts the input of a measurement that covers a behaviour when none of its figures differs', () => {
		assert.match(
			describeDoubt({ name: 'Many', covers: ['batch'] }, [same])[0],
			/^"Many" shows no clear difference for batch: check/,
		);
		assert.deepEqual(describeDoubt({ name: 'Many', covers: ['batch'] }, [same, less]), []);
	});

	it('expects no difference in a control', () =>
		assert.deepEqual(describeDoubt({ name: 'One', control: 'Costs the same.' }, [same]), []));
});

describe('buildPerformance', () => {
	const none = { ...APP, kind: 'none' };

	it('measures sizes, speed and memory of a page, and notes what it could not measure', async () => {
		const timing = [
			{ name: 'Fail', command: 'node -e "process.exit(3)"', ...METHOD },
			{ name: 'Answer', request: '/', ...METHOD },
		];
		const page = { path: '/', steps: OPEN, input: 'One menu.', leavesOut: 'The canvas.' };
		const { html, summary } = await buildPerformance(live, { note: 'Adds a link.', page, timing });

		assert.deepEqual(pageProblems(html), []);
		assert.match(html, /First load of <code translate="no">\/<\/code>/);
		assert.match(
			summary,
			/^Answer: Response time .*, Response size .*; The page `\/`: Largest contentful paint .*, JavaScript memory .*; compressed built files .*; compressed first load /,
		);
		assert.match(html, /Click <code translate="no">button<\/code>/);
		assert.match(html, /One menu\.[\s\S]*5 runs of each commit/);
		assert.match(html, /headless Chromium \d+/);
		assert.match(html, /Up to 10 <code translate="no">GET \/<\/code> requests/);
		assert.match(html, /&quot;Fail&quot; was not measured: .* exited with code 3 on the base commit/);
	});

	it('keeps the output of a program out of the page when it served nothing', async () => {
		const urlOf = async () => {
			throw new CliError('`npm start` did not serve a page on the base commit:\nFailed for record 42');
		};
		const timing = [
			{ name: 'Count', command: 'node -p "process.cwd()"', ...METHOD },
			{ name: 'Ask', request: '/', ...METHOD },
		];
		const { html, summary } = await buildPerformance({ ...live, urlOf }, { note: 'x', timing });

		assert.match(html, /No page was measured: .* did not serve a page on the base commit\./);
		assert.ok(!html.includes('record 42'));
		assert.match(summary, /No page was measured/);
	});

	it('hides a secret variable of the application in what a command printed', async () => {
		const run = { ...live.run, app: { ...none, env: { DB_TOKEN: FAKE_SECRET } } };
		const timing = [{ name: 'Connect', command: `node -p "'with ' + process.env.DB_TOKEN"`, ...METHOD }];
		const { html } = await buildPerformance({ ...live, run }, { note: 'x', timing });

		assert.match(html, /Both commits:<\/p><pre class="block" translate="no">with \[REDACTED\]<\/pre>/);
		assert.ok(!html.includes(FAKE_SECRET));
	});

	it('measures no page and serves nothing when the change asks only for a command', async () => {
		const print = "console.log('measure Queries: ' + (process.cwd().endsWith('base') ? 9 : 1) + ' count')";
		const timing = [{ name: 'Report', command: `node -e "${print}"`, ...METHOD }];
		const urlOf = () => assert.fail('nothing should be served');
		const { html, summary } = await buildPerformance({ ...live, urlOf }, { note: 'x', timing });

		assert.match(summary, /^Report: Queries 9 → 1; compressed built files /);
		assert.ok(!html.includes('First load') && !html.includes('contentful paint'));
	});

	it('returns the behaviours that it measured, without those of a command that failed', async () => {
		const timing = [
			{ name: 'Many', command: 'node -e 0', ...METHOD, covers: ['batch'] },
			{ name: 'Fail', command: 'node -e "process.exit(3)"', ...METHOD, covers: ['lost'] },
		];

		assert.deepEqual((await buildPerformance(live, { note: 'x', timing })).covers, ['batch']);
	});

	it('measures the first page when nothing else is asked for', async () => {
		const { html, summary } = await buildPerformance(live, { note: 'x', timing: [] });

		assert.match(html, /First load of <code translate="no">\/<\/code>/);
		assert.match(summary, /The page `\/`: Largest contentful paint /);
	});

	it('measures the page on the screen that the change is shown on, and says so', async () => {
		const run = { ...live.run, screen: { show: 'phone', reason: 'x', isOnly: false } };
		const { html } = await buildPerformance({ ...live, run }, { note: 'x', timing: [] });

		assert.match(html, /empty cache, at 390 by 844, as on a phone/);
		assert.match(html, /headless browser at 390 by 844, as on a phone\./);
		assert.doesNotMatch(html, /1280 by 800/);
	});

	it('leaves out sizes that are the same when something else was measured', async () => {
		const run = { ...live.run, app: { ...APP, kind: 'node', outputDir: 'media' } };
		const timing = [{ name: 'Start', command: 'node -e 0', ...METHOD }];

		for (const side of ['base', 'head']) {
			mkdirSync(join(live.run.dir, side, 'media'), { recursive: true });
			writeFileSync(join(live.run.dir, side, 'media', 'a.js'), 'x');
		}

		const { html, summary } = await buildPerformance({ ...live, run }, { note: 'x', timing });

		assert.ok(!html.includes('Built files') && !summary.includes('built files'));
	});

	it('misses no built files in a project that builds nothing, once a command was measured', async () => {
		const timing = [{ name: 'Start', command: 'node -e 0', ...METHOD }];
		const summaryOf = async (build) => {
			const app = { ...APP, kind: 'node', outputDir: 'nowhere', build };

			return (await buildPerformance({ ...live, run: { ...live.run, app } }, { note: 'x', timing })).summary;
		};

		assert.doesNotMatch(await summaryOf(null), /No folder of built files/);
		assert.match(await summaryOf('make'), /No folder of built files/);
	});

	it('still measures what was asked for once the run has used its time, with the fewest runs', async () => {
		const late = { ...live, mayContinue: () => false };
		const { html } = await buildPerformance(late, {
			note: 'x',
			timing: [{ name: 'Start', command: 'node -e 0', ...METHOD }],
		});

		assert.match(html, /<h3>Start<\/h3>[\s\S]*5 runs of each commit/);
	});

	it('measures the commands of a project without a page, and serves nothing', async () => {
		const run = { ...live.run, app: none };
		const urlOf = () => assert.fail('nothing should be served');
		const timing = [
			{ name: 'Count', command: 'node -p "process.cwd()"', ...METHOD, inputFiles: ['index.html', 'no.json'] },
			{ name: 'Ask', request: '/', ...METHOD },
		];
		const { html, summary } = await buildPerformance({ ...live, run, urlOf }, { note: 'x', timing });

		assert.match(summary, /^Count: Time /);
		assert.match(html, /index\.html<\/code><\/a>, [\d.]+ k?B before, [\d.]+ k?B after/);
		assert.match(html, /no\.json<\/code><\/a>, absent/);
		assert.match(html, /Both commits:<\/p><pre class="block" translate="no">\.<\/pre>/);
		assert.ok(!html.includes('First load') && !html.includes('level 9'));
		assert.match(html, /&quot;Ask&quot; was not measured, because the project started no server/);
	});

	it('measures a page that only the scene serves, and says when nothing serves the page it is asked for', async () => {
		const page = { path: '/', input: 'One menu.', leavesOut: 'The canvas.' };
		const own = {
			...live,
			urlOf: () => assert.fail('the application has no server'),
			sceneUrlOf: live.urlOf,
			run: { ...live.run, app: none, scene: { about: 'x', start: 'npm run hooks', set: '1' } },
		};
		const timing = [{ name: 'Count', command: 'node -e 0', ...METHOD }];
		const unserved = { ...live, run: { ...live.run, app: none } };
		const [measured, missed] = [
			await buildPerformance(own, { note: 'x', page }),
			await buildPerformance(unserved, { note: 'x', page, timing }),
		];

		assert.match(measured.summary, /The page `\/`: Largest contentful paint /);
		assert.match(missed.summary, /The page `\/` was not measured, because the project starts no server\./);
	});

	it('makes no page when the commits start from other views, even beside a command that was measured', async () => {
		writeFileSync(join(live.run.dir, 'base', 'map.html'), mapPage());
		writeFileSync(join(live.run.dir, 'head', 'map.html'), mapPage({ camera: 60 }));

		const run = { ...live.run, scene: { about: 'one map', things: THINGS } };
		const page = { path: '/map.html', steps: [DRAG], input: 'One map.', leavesOut: 'The menu.' };
		const timing = [{ name: 'Count', command: 'node -e 0', ...METHOD }];

		await assert.rejects(
			buildPerformance({ ...live, run }, { note: 'x', page, timing }),
			/do not start from the same view/,
		);
	});

	it('makes no page when nothing could be measured, and says why', async () => {
		const run = { ...live.run, app: none };
		const timing = [{ name: 'Fail', command: 'node -e "process.exit(3)"', ...METHOD }];

		await assert.rejects(
			buildPerformance({ ...live, run }, { note: 'x', timing }),
			/nothing was timed\. "Fail" was not measured: .* exited with code 3 on the base commit/,
		);
	});
});
