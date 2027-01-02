import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { APP, OPEN, startExample } from '../../test-support/example-site.mjs';
import { FAKE_SECRET } from '../../test-support/fake-secret.mjs';
import { DRAG, THINGS, mapPage } from '../../test-support/map-page.mjs';
import { makePage } from '../../test-support/recorded.mjs';
import { CliError } from '../core/cli-error.mjs';
import { pageProblems } from '../core/text/guard.mjs';
import { describeDoubt, describeOtherCalls, measurePerformance } from './performance.mjs';

const METHOD = { calls: 'The `main` function.', input: 'No data.', perRun: 'Starts once.', leavesOut: 'Nothing.' };

let live;
let stop;

before(async () => {
	({ live, stop } = await startExample());
});

after(() => stop());

/** Measures what a form asks for, and draws the page. */
const make = (used, form) => makePage('performance', used.run, form, measurePerformance(used, form));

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

describe('describeOtherCalls', () => {
	const request = { phase: 'loading', type: 'script', name: '/a.js', base: 0, head: 1 };

	it('names the requests when the page makes more or fewer, or asks for other data', () => {
		const other = { ...request, type: 'fetch', name: '/rates' };

		assert.equal(describeOtherCalls({ pageRequests: [request] }).length, 1);
		assert.equal(
			describeOtherCalls({ pageRequests: [other, { ...other, name: '/v2/rates', base: 1, head: 0 }] }).length,
			2,
		);
	});

	it('asks for nothing when a file only got another name, or nothing was compared', () => {
		const renamed = [request, { ...request, name: '/b.js', base: 1, head: 0 }];

		assert.deepEqual(describeOtherCalls({ pageRequests: renamed }), []);
		assert.deepEqual(describeOtherCalls({}), []);
	});
});

describe('measurePerformance', () => {
	const none = { ...APP, kind: 'none' };

	it('measures sizes, speed and memory of a page, and notes what it could not measure', async () => {
		const timing = [
			{ name: 'Fail', command: 'node -e "process.exit(3)"', ...METHOD },
			{ name: 'Answer', request: '/', ...METHOD },
		];
		const page = { path: '/', steps: OPEN, input: 'One menu.', leavesOut: 'The canvas.' };
		const { text, summary } = await make(live, { note: 'Adds a link.', page, timing });

		assert.deepEqual(pageProblems(text), []);
		assert.match(text, /First load of <code translate="no">\/<\/code>/);
		assert.match(
			summary,
			/^Answer: Response time .*, Response size .*; The page `\/`: Largest contentful paint .*, JavaScript memory .*; compressed built files .*; compressed first load /,
		);
		assert.match(text, /Click <code translate="no">button<\/code>/);
		assert.match(text, /One menu\.[\s\S]*5 runs of each commit/);
		assert.match(text, /Up to 10 <code translate="no">GET \/<\/code> requests/);
		assert.match(text, /&quot;Fail&quot; was not measured: .* exited with code 3 on the base commit/);
	});

	it('gives up at the first error after everything was stopped, and blames no command for it', async () => {
		const run = { ...live.run, app: none };
		const timing = [
			{ name: 'Count', command: 'node -p 1', ...METHOD },
			{ name: 'Fail', command: 'node -e "process.exit(3)"', ...METHOD },
		];

		await assert.rejects(
			measurePerformance({ ...live, run, isStopped: () => true }, { note: 'x', timing }),
			/exited with code 3/,
		);
	});

	it('keeps the output of a program out of the page when it served nothing', async () => {
		const urlOf = async () => {
			throw new CliError('`npm start` did not serve a page on the base commit:\nFailed for record 42');
		};
		const timing = [
			{ name: 'Count', command: 'node -p "process.cwd()"', ...METHOD },
			{ name: 'Ask', request: '/', ...METHOD },
		];
		const { text, summary } = await make({ ...live, urlOf }, { note: 'x', timing });

		assert.match(text, /No page was measured: .* did not serve a page on the base commit\./);
		assert.ok(!text.includes('record 42'));
		assert.match(summary, /No page was measured/);
	});

	it('hides a secret variable of the application in what a command printed', async () => {
		const run = { ...live.run, app: { ...none, env: { DB_TOKEN: FAKE_SECRET } } };
		const timing = [{ name: 'Connect', command: `node -p "'with ' + process.env.DB_TOKEN"`, ...METHOD }];
		const { text } = await make({ ...live, run }, { note: 'x', timing });

		assert.match(text, /Both commits:<\/p><pre class="block"[^>]*>with \[REDACTED\]<\/pre>/);
		assert.ok(!text.includes(FAKE_SECRET));
	});

	it('measures no page and serves nothing when the change asks only for a command', async () => {
		const print = "console.log('measure Queries: ' + (process.cwd().endsWith('base') ? 9 : 1) + ' count')";
		const timing = [{ name: 'Report', command: `node -e "${print}"`, ...METHOD }];
		const urlOf = () => assert.fail('nothing should be served');
		const { text, summary } = await make({ ...live, urlOf }, { note: 'x', timing });

		assert.match(summary, /^Report: Queries 9 → 1 \(89% less\); compressed built files /);
		assert.ok(!text.includes('First load') && !text.includes('contentful paint'));
	});

	it('returns the behaviours that it measured, without those of a command that failed', async () => {
		const timing = [
			{ name: 'Many', command: 'node -e 0', ...METHOD, covers: ['batch'] },
			{ name: 'Fail', command: 'node -e "process.exit(3)"', ...METHOD, covers: ['lost'] },
		];

		assert.deepEqual((await make(live, { note: 'x', timing })).covers, ['batch']);
	});

	it('measures the first page when nothing else is asked for', async () => {
		const { text, summary } = await make(live, { note: 'x', timing: [] });

		assert.match(text, /First load of <code translate="no">\/<\/code>/);
		assert.match(summary, /The page `\/`: Largest contentful paint /);
	});

	it('measures the page on the screen that the change is shown on, and says so', async () => {
		const run = { ...live.run, screen: { show: 'phone', reason: 'x', isOnly: false } };
		const { text } = await make({ ...live, run }, { note: 'x', timing: [] });

		assert.match(text, /empty cache, at 390 by 844, as on a phone/);
		assert.match(text, /headless browser at 390 by 844, as on a phone\./);
		assert.doesNotMatch(text, /1280 by 800/);
	});

	it('says that stored values are there before the page loads, and not as a step after it', async () => {
		const page = { path: '/', steps: [{ action: 'store', value: 'seen=1' }, ...OPEN], ...METHOD };
		const { text } = await make(live, { note: 'x', page, timing: [] });

		assert.match(
			text,
			/The page starts from synthetic saved data \(<code translate="no">seen<\/code>\)[^.]*\. The page that shows them is\. Click /,
		);
		assert.doesNotMatch(text, /load the page again/);
	});

	it('leaves out sizes that are the same when something else was measured', async () => {
		const run = { ...live.run, app: { ...APP, kind: 'node', outputDir: 'media' } };
		const timing = [{ name: 'Start', command: 'node -e 0', ...METHOD }];

		for (const side of ['base', 'head']) {
			mkdirSync(join(live.run.dir, side, 'media'), { recursive: true });
			writeFileSync(join(live.run.dir, side, 'media', 'a.js'), 'x');
		}

		const { text, summary } = await make({ ...live, run }, { note: 'x', timing });

		assert.ok(!text.includes('Built files') && !summary.includes('built files'));
	});

	it('misses no built files in a project that builds nothing, once a command was measured', async () => {
		const timing = [{ name: 'Start', command: 'node -e 0', ...METHOD }];
		const summaryOf = async (build) => {
			const app = { ...APP, kind: 'node', outputDir: 'nowhere', build };

			return (await make({ ...live, run: { ...live.run, app } }, { note: 'x', timing })).summary;
		};

		assert.doesNotMatch(await summaryOf(null), /No folder of built files/);
		assert.match(await summaryOf('make'), /No folder of built files/);
	});

	it('still measures what was asked for once the run has used its time, with the fewest runs', async () => {
		const late = { ...live, mayContinue: () => false };
		const { text } = await make(late, {
			note: 'x',
			timing: [{ name: 'Start', command: 'node -e 0', ...METHOD }],
		});

		assert.match(text, /<h3>Start<\/h3>[\s\S]*5 runs of each commit/);
	});

	it('measures the commands of a project without a page, and serves nothing', async () => {
		const run = { ...live.run, app: none };
		const urlOf = () => assert.fail('nothing should be served');
		const timing = [
			{ name: 'Count', command: 'node -p "process.cwd()"', ...METHOD, inputFiles: ['index.html', 'no.json'] },
			{ name: 'Ask', request: '/', ...METHOD },
		];
		const { text, summary } = await make({ ...live, run, urlOf }, { note: 'x', timing });

		assert.match(summary, /^Count: Time /);
		assert.match(text, /index\.html<\/code><\/a>, [\d.]+ k?B before, [\d.]+ k?B after/);
		assert.match(text, /no\.json<\/code><\/a>, absent/);
		assert.match(text, /Both commits:<\/p><pre class="block"[^>]*>\.<\/pre>/);
		assert.ok(!text.includes('First load') && !text.includes('level 9'));
		assert.match(text, /&quot;Ask&quot; was not measured, because the project started no server/);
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
			await make(own, { note: 'x', page }),
			await make(unserved, { note: 'x', page, timing }),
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

		await assert.rejects(make({ ...live, run }, { note: 'x', page, timing }), /do not start from the same view/);
	});

	it('lists the requests that a page makes on one commit only, beside the figures', async () => {
		writeFileSync(join(live.run.dir, 'base', 'files.html'), '<h1>Same</h1>');
		writeFileSync(join(live.run.dir, 'head', 'files.html'), '<h1>Same</h1><script src="/more.js"></script>');
		writeFileSync(join(live.run.dir, 'head', 'more.js'), '1');

		const page = { path: '/files.html', input: 'None.', leavesOut: 'The menu.' };
		const { text, summary } = await make(live, { note: 'x', page });

		assert.deepEqual(pageProblems(text), []);
		assert.match(text, /Requests that differ[\s\S]*\/more\.js<\/code><\/th><td>script<\/td>/);
		assert.match(summary, /loading: script \/more\.js, 0 before and 1 after/);
	});

	it('compares no development server with built files, even beside a command that was measured', async () => {
		writeFileSync(join(live.run.dir, 'base', 'served.html'), '<script type="module" src="/@vite/client"></script>');
		writeFileSync(join(live.run.dir, 'head', 'served.html'), '<h1>Built</h1>');

		const page = { path: '/served.html', input: 'None.', leavesOut: 'The menu.' };
		const timing = [{ name: 'Count', command: 'node -e 0', ...METHOD }];

		await assert.rejects(
			make(live, { note: 'x', page, timing }),
			({ message, isUnfair }) =>
				isUnfair && /development server serves the base commit[\s\S]*"serve"/.test(message),
		);
	});

	it('makes no page when nothing could be measured, and says why', async () => {
		const run = { ...live.run, app: none };
		const timing = [{ name: 'Fail', command: 'node -e "process.exit(3)"', ...METHOD }];

		await assert.rejects(
			make({ ...live, run }, { note: 'x', timing }),
			/nothing was timed\. "Fail" was not measured: .* exited with code 3 on the base commit/,
		);
	});
});
