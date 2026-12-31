import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { startExample } from '../../test-support/example-site.mjs';
import { recordOutcomes } from './outcomes.mjs';

const PROGRAM = "console.log(JSON.stringify(require('../api.cjs').count(process.argv[2])));";
const FILES = [{ path: 'demo/run.cjs', text: PROGRAM }];
const API = {
	base: "exports.count = (text) => { if (!text) throw new Error('no text'); return text.length; };",
	head: "exports.count = (text = '') => text.length * 2;",
};
const entry = (notice, outcome) => ({ notice, find: 'count', calls: { before: "count('abc')" }, outcome });
const run = (text = '') => ({ command: `node demo/run.cjs ${text}`.trim() });

let example;

before(async () => {
	example = await startExample();

	for (const [side, text] of Object.entries(API)) {
		const dir = join(example.live.run.dir, side);

		mkdirSync(join(dir, 'demo'), { recursive: true });
		writeFileSync(join(dir, 'api.cjs'), text);
		writeFileSync(join(dir, 'demo/run.cjs'), PROGRAM);
	}
});
after(() => example.stop());

const record = (entries, more = {}) => recordOutcomes(example.live, { entries, files: FILES, ...more });

describe('recordOutcomes', () => {
	it('keeps one place for each entry, and none of the calls', async () => {
		const outcomes = await record([
			entry('result', { notRun: 'It needs a licence.' }),
			entry('silent', { unchanged: run('abc'), edited: run('abcd') }),
			entry('safe'),
		]);

		assert.deepEqual(outcomes, [
			null,
			{
				before: { text: '3', exit: 0 },
				after: { text: '6', exit: 0 },
				edited: { text: '8', exit: 0 },
				runs: 3,
			},
			null,
		]);
	});

	it('takes an error on the base commit only for a result, which can be that it now works', async () => {
		const [{ before: was, after: now }] = await record([entry('result', { unchanged: run() })]);

		assert.equal(was.exit, 1);
		assert.deepEqual(now, { text: '0', exit: 0 });
		await assert.rejects(
			record([entry('silent', { unchanged: run() })]),
			/entries\[0\]\.outcome: the unchanged code ends with an error on the base commit.*no text/s,
		);
	});

	it('refuses an answer that no run asks for', async () => {
		const services = [{ name: 'Prices', env: 'PRICES_URL', answers: [{ call: 'GET /price', status: 200 }] }];

		await assert.rejects(record([entry('result', { unchanged: run('abc') })], { services }), /GET \/price/);
	});
});
