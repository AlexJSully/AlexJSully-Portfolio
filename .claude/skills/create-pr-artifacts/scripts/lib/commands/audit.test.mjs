import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { DATA, GITHUB, auditWith, buildWith, newRun } from '../../test-support/build-run.mjs';
import { questionsOf } from '../audit/audit.mjs';
import { auditFiles, auditId } from '../audit/questions.mjs';
import { EXIT } from '../core/cli-error.mjs';
import { openCommits } from '../project/commits.mjs';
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
			/^10 of 10 statements hold\. All 2 with evidence that is not theirs were found\.\n\nReady \(2\):/,
		);
		assert.deepEqual(inOut().toSorted(), ['architecture.html', 'code-tour.html']);
	});

	it('approves nothing when one decoy was approved, and asks again with other questions, without naming the decoys', async () => {
		const before = questions();

		await assert.rejects(
			auditWith(run, () => 'yes'),
			({ exitCode, message }) => {
				assert.equal(exitCode, EXIT.needsAudit);
				assert.match(
					message,
					/^Nothing was approved\. 2 of the answers are yes to a statement whose evidence is/,
				);

				return true;
			},
		);
		assert.deepEqual(inOut(), []);
		assert.equal(run.approved, undefined);
		assert.notEqual(questions(), before);
		await assert.rejects(audit(run, GITHUB), { exitCode: EXIT.needsAudit, message: /^Answer \S+ first/ });
		assert.equal((await auditWith(run)).isDone, true);
	});

	it('never asks the same again after a decoy was approved, also when a single statement waits', async () => {
		const { pages } = JSON.parse(readFileSync(join(run.dir, 'records', 'statements.json'), 'utf8'));
		const [, ...others] = Object.values(pages).flatMap(({ statements }) => statements);
		const idNow = async () => auditId(await questionsOf(run, openCommits(run, GITHUB)));

		run.approved = Object.fromEntries(others.map((id) => [id, { by: 'Model 2', isFresh: true }]));

		for (let redone = 0; redone < 30; redone += 1) {
			run.audits = { redone };

			const asked = await idNow();

			await assert.rejects(
				auditWith(run, () => 'yes'),
				{ message: /^Nothing was approved\. 1 of the answers is yes/ },
			);
			assert.notEqual(await idNow(), asked);
			assert.equal(existsSync(auditFiles(run.dir).answers), false);
		}
	});

	it('names each statement that does not hold, finishes the other pages, and asks only about the rest', async () => {
		const { text, isDone } = await auditWith(run, ({ statement, isDecoy }) =>
			isDecoy || statement.path === 'architecture.summary' ? 'no: the code only splits a line' : 'yes',
		);

		assert.equal(isDone, false);
		assert.match(text, /^9 of 10 statements hold\./);
		assert.match(
			text,
			/Found wrong \(1\):\n- architecture\.summary: "New part\."\n {2}the code only splits a line/,
		);
		assert.match(text, /Correct or remove each in the data file/);
		assert.doesNotMatch(text, /Now audit them/);
		assert.deepEqual(inOut(), ['code-tour.html']);

		const corrected = { ...DATA, architecture: { ...DATA.architecture, summary: 'Splits a line.[^parser]' } };

		await buildWith(run, corrected);
		assert.match(questions(), /Splits a line\./);
		assert.doesNotMatch(questions(), /Reads input\./);
		assert.equal((await auditWith(run)).isDone, true);
		assert.deepEqual(inOut().toSorted(), ['architecture.html', 'code-tour.html']);
	});

	it('does not ask about a statement that was found wrong until the data says something else', async () => {
		const isSummary = ({ path }) => path === 'architecture.summary';
		const approveAll = ({ isDecoy }) => (isDecoy ? 'no: it is about something else' : 'yes');

		await auditWith(run, ({ statement, isDecoy }) =>
			isDecoy || isSummary(statement) ? 'no: the code only splits a line' : 'yes',
		);

		const refused = {
			exitCode: EXIT.needsAudit,
			message: /^Found wrong \(1\):\n- architecture\.summary: "New part/,
		};

		await assert.rejects(auditWith(run, approveAll), refused);
		await buildWith(run, DATA);
		await assert.rejects(auditWith(run, approveAll), refused);
		assert.deepEqual(inOut(), ['code-tour.html']);
	});

	it('says how to cut a statement down once it was found wrong twice, and to keep its artifact', async () => {
		const refuse = () =>
			auditWith(run, ({ statement, isDecoy }) =>
				isDecoy || statement.path === 'architecture.summary' ? 'no: the code only splits a line' : 'yes',
			);
		const first = await refuse();

		assert.doesNotMatch(first.text, /do not word it again/);
		assert.match(first.text, /Keep every artifact\./);
		await buildWith(run, { ...DATA, architecture: { ...DATA.architecture, summary: 'Reads all.[^parser]' } });
		assert.match(
			(await refuse()).text,
			/"Reads all\."\n {2}the code only[^\n]*\n {2}Found wrong in 2 rounds, so do not/,
		);
	});

	it('takes no artifact back over a sentence unless a source proves the reason', async () => {
		const without = (skip) => buildWith(run, { ...DATA, architecture: { skip } });

		await assert.rejects(without('One sentence was wrong.'), {
			exitCode: EXIT.invalidData,
			message: /architecture\.skip: needs the mark of a source, because it was built/,
		});
		assert.equal((await without('The parts are the same.[^parser]')).architecture.status, 'skipped');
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
