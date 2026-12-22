import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { OPEN, startExample } from '../../test-support/example-site.mjs';
import { pageProblems } from '../core/guard.mjs';
import { buildVisualDiff } from './visual-diff.mjs';

const STATE = { title: 'Open menu', summary: 'Turns green.', path: '/', steps: OPEN };

let live;
let sites;
let stop;

before(async () => {
	({ live, sites, stop } = await startExample());
});

after(() => stop());

describe('buildVisualDiff', () => {
	it('pins what the change did and ignores what moves by itself', async () => {
		const { html, review } = await buildVisualDiff(live, { states: [STATE] });

		assert.deepEqual(pageProblems(html), []);
		assert.match(html, /title="button &quot;Menu&quot;"/);
		assert.ok(existsSync(review[0]));
		assert.match(html, /change by themselves/);
	});

	it('makes no page when head cannot reach the state', async () => {
		const steps = [{ action: 'waitFor', selector: '#never' }];

		await assert.rejects(
			buildVisualDiff(live, { states: [{ ...STATE, steps }] }),
			/"Open menu": head could not do `waitFor #never`/,
		);
	});

	it('leaves out a state that cannot be shown, and says so', async () => {
		const lost = { ...STATE, title: 'Lost', steps: [{ action: 'waitFor', selector: '#never' }] };
		const { html, review, summary } = await buildVisualDiff(live, { states: [lost, STATE] });

		assert.ok(html.includes('Open menu') && !html.includes('Lost'));
		assert.equal(review.length, 1);
		assert.match(summary, /^shows "Open menu"; left out "Lost": head could not do/);
	});

	it('makes no page when nothing changed', async () => {
		const same = { ...live, urlOf: async () => sites.head.url };

		await assert.rejects(
			buildVisualDiff(same, { states: [STATE] }),
			(error) => /no pixel changed/.test(error.message) && existsSync(error.review[0]),
		);
	});
});
