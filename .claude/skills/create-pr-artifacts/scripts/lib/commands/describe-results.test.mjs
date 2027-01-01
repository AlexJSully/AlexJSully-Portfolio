import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { DATA, RUNNING, auditWith, buildWith, newRun } from '../../test-support/build-run.mjs';
import { describeResults } from './describe-results.mjs';

let run;

beforeEach(() => {
	run = newRun();
});

afterEach(() => rmSync(run.dir, { recursive: true, force: true }));

describe('describeResults', () => {
	it('says which artifacts show each behaviour, and which behaviour none shows', async () => {
		await buildWith(run, DATA);

		assert.match(
			describeResults(run),
			/What shows each behaviour:\n- menu: code-tour, architecture\n- close: no artifact shows it\. Add it to one, or tell the user why none can\n/,
		);
		run.results.performance = { status: 'stopped', reason: 'only 1.0 GB of memory is free' };
		assert.doesNotMatch(describeResults(run), /What shows each behaviour/);
	});

	it('asks once why a change lacks what its subject usually has, and refuses nothing', async () => {
		const about = (title) => ({
			...DATA,
			change: { ...DATA.change, about: ['data'] },
			architecture: { ...DATA.architecture, title },
		});

		assert.equal((await buildWith(run, about('One'))).architecture.status, 'draft');
		assert.match(describeResults(run), /Answer these once, for yourself:\n- The change is about data, and/);
		await buildWith(run, about('Two'));
		assert.doesNotMatch(describeResults(run), /Answer these once/);
	});

	it('says which screen was chosen and why, when an artifact opens a page', async () => {
		const page = { covers: ['menu'], path: '/', input: 'No data.', synthetic: null, leavesOut: 'Nothing.' };
		const withPage = { ...DATA, performance: { chosen: 'asked', note: 'x[^parser]', page } };
		const asked = { ...DATA.change, screen: { show: 'phone', reason: 'The user asked for it.' } };
		const shownFor = async (data, isMobileApp) => {
			run.isMobileApp = isMobileApp;
			await buildWith(run, data);

			return /\nShown on a [^\n]*/.exec(describeResults(run))?.[0].trim();
		};

		assert.equal(await shownFor(DATA, true), undefined);
		assert.match(await shownFor(withPage), /^Shown on a desktop: nothing says .*"screen":\{"show":"phone"/);
		assert.match(await shownFor(withPage, true), /^Shown on a phone: the application is a mobile app\./);
		assert.match(await shownFor({ ...withPage, change: asked }), /^Shown on a phone: The user asked for it\. If/);
	});

	it('makes a contract without running code, and says why there is none when nothing that others use changes', async () => {
		run.verdicts.contract = { applies: true, reason: 'x' };

		const entry = {
			covers: ['close'],
			notice: 'build',
			where: 'The module',
			find: 'one',
			use: 'two',
			calls: { before: 'one', after: 'two' },
			affects: 'Code that imports it.[^parser]',
			action: 'Rename it.[^parser]',
			ifNothing: 'The build fails.[^parser]',
			outcome: { notRun: 'It needs a licence.' },
			what: 'Names the second line.[^parser]',
			after: { name: 'two', signature: 'two', file: 'a.ts', lines: [2, 2] },
		};
		const contract = { chosen: 'asked', summary: 'One is new.[^parser]', entries: [entry] };
		const naming = (publicChanges) => ({ ...DATA.change, publicChanges });

		await assert.rejects(buildWith(run, { ...DATA, change: naming(['two']) }), /contract: is missing/);

		const { contract: made } = await buildWith(run, { ...DATA, change: naming(['two']), contract });

		assert.deepEqual(
			[made.status, made.reason, made.covers],
			['draft', 'Breaking: 1 edit in your code', ['close']],
		);
		await buildWith(run, { ...DATA, change: naming([]) });
		assert.match(describeResults(run), /Not offered:\n- contract: nothing that others call, set or read changes\n/);
	});

	it('says before anything else that a change with an architecture to show has none', async () => {
		run.verdicts.architecture = { applies: true, reason: 'x' };
		await buildWith(run, { ...DATA, architecture: { skip: 'Same parts.' } });

		assert.match(
			describeResults(run),
			/^Begin your final message with this: there is no architecture artifact, because: Same parts\.\n/,
		);
	});

	it('says why an artifact was never offered', async () => {
		run.verdicts['visual-diff'] = { applies: false, reason: 'no file of the interface changes' };
		await buildWith(run, DATA);

		assert.match(describeResults(run), /Not offered:\n- visual-diff: no file of the interface changes\n/);
	});

	it('names first what the user asked for and did not get, and what they ruled out', async () => {
		run.verdicts = {
			performance: { applies: true, asked: true },
			architecture: { applies: true },
			demo: { applies: false, ruledOut: true },
		};
		await buildWith(run, { ...DATA, architecture: { skip: 'Same parts.' } });

		assert.match(
			describeResults(run),
			/You asked for this, but it was not made:\n- performance: the user has not approved[^\n]*\n\nSkipped, as the data says:\n- architecture: Same parts\.\n\nLeft out, as you asked: demo\./,
		);
		await assert.rejects(buildWith(run, { ...DATA, demo: { skip: 'x' } }), /demo: was ruled out by the user/);
	});

	it('holds back the drafts, says how to audit them, and lists the files once that is done', async () => {
		await buildWith(run, { ...DATA, demo: { skip: 'Nothing to show.' } });

		const before = describeResults(run);

		assert.match(before, /^Drafts \(2\), which nobody may see before their audit:\n- code-tour: 3 statements\n/);
		assert.match(before, /10 statements wait for an answer\. Read .*audit\.md, write .*audit\.json as it says/);
		assert.match(before, /\nReady \(0\):\n- nothing\n/);
		assert.ok(!before.includes('code-tour.html'));

		await auditWith(run);

		const after = describeResults(run);

		assert.match(after, /^Ready \(2\):\n- code-tour: .*code-tour\.html \(\d+ kB\)/);
		assert.match(after, /Skipped, as the data says:[\s\S]*- demo: Nothing to show\./);

		run.results.demo.chosen = false;
		assert.match(describeResults(run), /Could not be made:[\s\S]*- demo/);
	});

	it('names each picture to look at once, and the size of a video', async () => {
		const [picture, video] = ['x.jpg', 'demo.mp4'].map((name) => join(run.dir, name));

		await buildWith(run, DATA);
		await auditWith(run);
		writeFileSync(video, 'x'.repeat(1500));
		Object.assign(run.results['code-tour'], { review: [picture, '/tmp/y.jpg'], video });

		assert.match(describeResults(run), /code-tour\.html \(\d+ kB, with demo\.mp4 \(2 kB\)\)/);
		assert.ok(describeResults(run).includes(`Look at each of these once:\n- ${picture}\n- /tmp/y.jpg`));

		for (const state of ['reused', 'isRedrawn']) {
			run.results['code-tour'][state] = true;
			assert.ok(!describeResults(run).includes('x.jpg'));
			run.results['code-tour'][state] = false;
		}
	});

	it('prints all of what the project said when something could not be measured', async () => {
		await buildWith(run, DATA);
		run.results['code-tour'].failures = ['"Load" was not measured: npm ERR! one\nnpm ERR! two'];

		assert.match(
			describeResults(run),
			/\nNot measured, with all that was printed:\n- code-tour: "Load" was not measured: npm ERR! one\nnpm ERR! two\n/,
		);
	});

	it('says what to do when memory ran low', async () => {
		await buildWith(run, DATA);
		run.memory = { peak: 3 * 2 ** 30, available: 2 ** 30 };
		run.results.performance = { status: 'stopped', reason: 'only 1.0 GB of memory is free' };

		const low = describeResults(run);

		assert.match(
			low,
			/Stopped, because memory is low:\n- performance: only 1\.0 GB of memory is free\n.*Tell the user/,
		);
		assert.match(low, /Memory: this build used about 3\.0 GB at most, and 1\.0 GB was free when it ended\./);
	});

	it('names the command that asks the user, also when the request said to publish, and the safety rules after it', async () => {
		await buildWith(run, DATA);
		run.workedMs = 60 * 60_000;
		assert.doesNotMatch(describeResults(run), /publish --run|whether to go on/);

		const { text } = await auditWith(run);

		assert.match(text, /run: publish --run "[^"]+"\nIt changes nothing yet, and prints what to ask the user\.\n/);

		run.publish = true;

		const asked = describeResults(run);

		assert.match(asked, /\nThe user wants these on the pull request\. Once every picture is right/);
		assert.doesNotMatch(asked, /--yes|without asking/);
		assert.match(asked, /never look for or ask for a signed-in one\. Never control the desktop[^\n]*$/);

		run.results.performance = { status: 'stopped', reason: 'only 1.0 GB of memory is free' };
		assert.doesNotMatch(describeResults(run), /publish --run/);
	});

	it('says that a mistake in these scripts is one', async () => {
		run.trusted = true;

		const openBrowser = () => Promise.reject(new TypeError('x is not a function'));

		await buildWith(run, DATA, { ...RUNNING, openBrowser });
		assert.match(
			describeResults(run),
			/a fault in this skill:\n- performance: TypeError: x is not a function\n +at /,
		);
	});
});
