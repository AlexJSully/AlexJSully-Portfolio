import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { startExample } from '../../test-support/example-site.mjs';
import { buildBugFix } from './bug-fix.mjs';

const PLACE = { text: 'x', file: 'a.js', lines: [1, 1] };

describe('buildBugFix', () => {
	let example;

	before(async () => {
		example = await startExample();
		writeFileSync(join(example.live.run.dir, 'base', 'a.cjs'), "console.log('total 10, name Sam')");
		writeFileSync(join(example.live.run.dir, 'head', 'a.cjs'), "console.log('total 15, name Sam')");
	});
	after(() => example.stop());

	const command = 'node a.cjs';
	const make = (cases) =>
		buildBugFix(
			{ ...example.live, mayContinue: () => false },
			{ title: 'Wrong total', reported: 'x', cause: PLACE, fix: PLACE, guard: PLACE, cases },
			async (side) => `line of ${side}\n`,
		);

	it('proves the fault on the base commit and its repair on the head commit', async () => {
		const { html, summary, review } = await make([
			{ covers: ['a'], title: 'Pay', command, expect: { has: 'total 15' } },
			{ control: 'It stays.', title: 'Name', command, expect: { has: 'name Sam' } },
		]);

		assert.equal(
			summary,
			'"Pay": wrong in 2 of 2 runs before, right in all 2 after; "Name": right on both commits',
		);
		assert.match(html, /line of <mark>base<\/mark>.*line of <mark>head<\/mark>/s);
		assert.deepEqual(review, []);
	});

	it('refuses a fault that the base commit does not have, or that the head commit still has', async () => {
		const expecting = (expect, rest = { covers: ['a'] }) => make([{ title: 'Pay', command, expect, ...rest }]);

		await assert.rejects(
			expecting({ has: 'Sam' }),
			/right on the base commit too, so it does not show the fault.*total 10/s,
		);
		await assert.rejects(
			expecting({ has: 'total 20' }),
			/wrong on the head commit in 2 of 2 runs.*Not met: Shows `total 20`/s,
		);
		await assert.rejects(
			expecting({ has: 'total 15' }, { control: 'x' }),
			/is a `control`, and was wrong on the base commit/,
		);
	});

	it('shows a page as two pictures, with one of both for a person to review', async () => {
		const page = { path: '/', steps: [{ action: 'click', selector: 'button' }] };
		const { html, review } = await make([{ covers: ['a'], title: 'Open', page, expect: { shows: '#new' } }]);

		assert.equal(html.match(/src="data:image\/webp/g).length, 2);
		assert.ok(existsSync(review[0]));
	});
});
