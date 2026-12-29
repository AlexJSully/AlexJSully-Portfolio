import assert from 'node:assert/strict';
import { readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { DATA, GITHUB, auditWith, buildWith, newRun } from '../../test-support/build-run.mjs';
import { auditFiles } from '../audit/questions.mjs';
import { EXIT } from '../core/cli-error.mjs';
import { audit } from './audit.mjs';

let run;

beforeEach(async () => {
	run = newRun();
	await buildWith(run, DATA);
});

afterEach(() => rmSync(run.dir, { recursive: true, force: true }));

const inOut = () => readdirSync(join(run.dir, 'out'));
const questions = () => readFileSync(auditFiles(run.dir).questions, 'utf8');

describe('audit', () => {
	it('finishes the pages when every statement holds and every decoy was found', async () => {
		const { text, isDone } = await auditWith(run);

		assert.equal(isDone, true);
		assert.match(
			text,
			/^9 of 9 statements hold\. All 2 with evidence that is not theirs were found\.\n\nReady \(2\):/,
		);
		assert.deepEqual(inOut().toSorted(), ['architecture.html', 'code-tour.html']);
	});

	it('approves nothing when one decoy was approved, and asks again with other questions', async () => {
		const before = questions();

		await assert.rejects(
			auditWith(run, () => 'yes'),
			({ exitCode, message }) => {
				assert.equal(exitCode, EXIT.needsAudit);
				assert.match(message, /^Nothing was approved\. The evidence beside \d+, \d+ is about something else/);

				return true;
			},
		);
		assert.deepEqual(inOut(), []);
		assert.equal(run.approved, undefined);
		assert.notEqual(questions(), before);
		await assert.rejects(audit(run, GITHUB), { exitCode: EXIT.needsAudit, message: /^Answer \S+ first/ });
		assert.equal((await auditWith(run)).isDone, true);
	});

	it('names each statement that does not hold, finishes the other pages, and asks only about the rest', async () => {
		const { text, isDone } = await auditWith(run, ({ statement, isDecoy }) =>
			isDecoy || statement.path === 'architecture.summary' ? 'no: the code only splits a line' : 'yes',
		);

		assert.equal(isDone, false);
		assert.match(text, /^8 of 9 statements hold\./);
		assert.match(
			text,
			/Found wrong \(1\):\n- architecture\.summary: "New part\."\n {2}the code only splits a line/,
		);
		assert.match(text, /Correct or remove each in the data file/);
		assert.match(text, /1 statement waits for an answer/);
		assert.deepEqual(inOut(), ['code-tour.html']);

		const corrected = { ...DATA, architecture: { ...DATA.architecture, summary: 'Splits a line.[^parser]' } };

		await buildWith(run, corrected);
		assert.match(questions(), /Splits a line\./);
		assert.doesNotMatch(questions(), /Reads input\./);
		assert.equal((await auditWith(run)).isDone, true);
		assert.deepEqual(inOut().toSorted(), ['architecture.html', 'code-tour.html']);
	});

	it('says so when the project had nothing to test the audit with', async () => {
		for (const side of ['base', 'head']) {
			rmSync(join(run.dir, `source-${side}`, 'invoices.ts'));
		}

		// The build asked with a decoy from that file, so the questions are asked again without one.
		await buildWith(run, DATA);

		const { text } = await auditWith(run);

		assert.match(text, /Nothing in the project was fit to test the audit with, so it was not tested\./);
	});

	it('refuses to start when no page waits', async () => {
		await auditWith(run);
		await assert.rejects(audit(run, GITHUB), { exitCode: EXIT.usage, message: /No page waits for an audit/ });
	});
});
