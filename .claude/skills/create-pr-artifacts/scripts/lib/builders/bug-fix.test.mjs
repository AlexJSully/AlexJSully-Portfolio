import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { startExample } from '../../test-support/example-site.mjs';
import { SERVICE } from '../../test-support/forms.mjs';
import { makePage } from '../../test-support/recorded.mjs';
import { measureBugFix } from './bug-fix.mjs';

const PLACE = { text: 'x', file: 'a.js', lines: [1, 1] };

describe('measureBugFix', () => {
	let example;

	before(async () => {
		example = await startExample();
		writeFileSync(join(example.live.run.dir, 'base', 'a.cjs'), "console.log('total 10, name Sam')");
		writeFileSync(join(example.live.run.dir, 'head', 'a.cjs'), "console.log('total 15, name Sam')");
	});
	after(() => example.stop());

	const command = 'node a.cjs';
	const make = (cases, more = {}) => {
		const form = { title: 'Wrong total', reported: 'x', cause: PLACE, fix: PLACE, guard: PLACE, cases, ...more };
		const live = { ...example.live, mayContinue: () => false };

		return makePage(
			'bug-fix',
			live.run,
			form,
			measureBugFix(live, form, async (side) => `line of ${side}\n`),
		);
	};

	it('proves the fault on the base commit and its repair on the head commit', async () => {
		const { text, summary, review } = await make([
			{ covers: ['a'], title: 'Pay', command, expect: { has: 'total 15' } },
			{ control: 'It stays.', title: 'Name', command, expect: { has: 'name Sam' } },
		]);

		assert.equal(
			summary,
			'"Pay": wrong in 3 of 3 runs before, right in all 3 after; "Name": right on both commits',
		);
		assert.match(text, /line of <mark>base<\/mark>.*line of <mark>head<\/mark>/s);
		assert.deepEqual(review, []);
	});

	it('marks what differs only when the pull request says that both are the same lines', async () => {
		const { run } = example.live;
		const { files } = run;
		const cases = [{ covers: ['a'], title: 'Pay', command, expect: { has: 'total 15' } }];
		const textFor = async (patch, more) => {
			run.files = [{ path: 'a.js', status: 'modified', patch }];

			return (await make(cases, more)).text;
		};
		const replaced = '@@ -1 +1 @@\n-line of base\n+line of head';

		assert.match(await textFor(replaced), /line of <mark>base<\/mark>/);
		assert.doesNotMatch(await textFor(''), /line of <mark>/);
		assert.doesNotMatch(await textFor(replaced, { fix: { ...PLACE, file: 'b.js' } }), /line of <mark>/);

		run.files = files;
	});

	it('refuses a fault that the base commit does not have, or that the head commit still has', async () => {
		const expecting = (expect, rest = { covers: ['a'] }) => make([{ title: 'Pay', command, expect, ...rest }]);

		await assert.rejects(
			expecting({ has: 'Sam' }),
			/right on the base commit too, so it does not show the fault.*total 10/s,
		);
		await assert.rejects(
			expecting({ has: 'total 20' }),
			/wrong on the head commit in 3 of 3 runs.*Not met: Shows `total 20`/s,
		);
		await assert.rejects(
			expecting({ has: 'total 15' }, { control: 'x' }),
			/is a `control`, and was wrong on the base commit/,
		);
	});

	it('refuses a repair that fails in only some runs, and a control that the change breaks', async () => {
		const { dir } = example.live.run;
		// The count is outside both commits, whose files are put back after every run. The first run is not counted.
		const everyOther = `const fs = require('node:fs');
			const runs = fs.existsSync('../home/runs') ? fs.readFileSync('../home/runs', 'utf8') : '';
			fs.writeFileSync('../home/runs', runs + 'x');
			console.log(runs.length === 2 ? 'total 10' : 'total 15');`;

		writeFileSync(join(dir, 'base', 'b.cjs'), "console.log('total 10')");
		writeFileSync(join(dir, 'head', 'b.cjs'), everyOther);

		await assert.rejects(
			make([{ covers: ['a'], title: 'Pay', command: 'node b.cjs', expect: { has: 'total 15' } }]),
			/"Pay" is wrong on the head commit in 1 of 3 runs/,
		);
		await assert.rejects(
			make([{ control: 'It stays.', title: 'Old', command, expect: { has: 'total 10' } }]),
			/"Old" is wrong on the head commit in 3 of 3 runs/,
		);

		writeFileSync(join(dir, 'base', 'c.cjs'), everyOther.replaceAll('../home/runs', '../home/runs-of-base'));
		writeFileSync(join(dir, 'head', 'c.cjs'), "console.log('total 15')");
		await assert.rejects(
			make([{ control: 'It stays.', title: 'Now and then', command: 'node c.cjs', expect: { has: 'total 15' } }]),
			/was wrong on the base commit\..*Not met: Shows `total 15`\. It came to:\ntotal 10/s,
		);
	});

	it('refuses an answer that no call got', async () => {
		const answers = [{ call: 'GET /never', body: {} }];
		const cases = [{ covers: ['a'], title: 'Pay', command, expect: { has: 'total 15' } }];

		await assert.rejects(
			make(cases, { services: [{ ...SERVICE, answers }] }),
			/no call got the answer to `GET \/never`/,
		);
	});

	it('shows a page as two pictures, with one of both for a person to review', async () => {
		const page = { path: '/', steps: [{ action: 'click', selector: 'button' }] };
		const { text, review } = await make([{ covers: ['a'], title: 'Open', page, expect: { shows: '#new' } }]);

		assert.equal(text.match(/src="data:image\/webp/g).length, 2);
		assert.ok(existsSync(review[0]));
	});
});
