import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { EXIT } from '../core/cli-error.mjs';
import { auditFiles, auditId, readAnswers, writeQuestions } from './questions.mjs';

const PIECE = { name: 'a.ts, line 1, after the change', text: '> 1: const LIMIT = 3;' };
const QUESTIONS = [
	{ statement: { path: 'demo.summary', text: 'It tries three times.', evidence: [PIECE] }, isDecoy: false },
	{
		statement: { path: 'demo.scenes[0].note', about: 'Retry\nit', text: 'x ``` y', evidence: [PIECE] },
		isDecoy: true,
	},
	{
		statement: { path: 'terms[0]', text: 'retry', evidence: [{ name: 'General knowledge', text: 'x' }] },
		isDecoy: false,
	},
];

let run;

before(() => {
	run = { dir: mkdtempSync(join(tmpdir(), 'questions-')) };
});

after(() => rmSync(run.dir, { recursive: true, force: true }));

/** Writes answers and reads them. */
function answer(changes = {}, text) {
	const right = {
		audit: auditId(QUESTIONS),
		by: 'Model 5.6 (mini)',
		context: 'fresh',
		answers: { 1: 'yes', 2: 'no: it says nothing of that', 3: 'Yes' },
	};

	writeFileSync(auditFiles(run.dir).answers, text ?? JSON.stringify({ ...right, ...changes }));

	return readAnswers(run, QUESTIONS);
}

describe('writeQuestions', () => {
	it('puts each statement beside its evidence, shows a piece once, and gives no decoy away', () => {
		const text = readFileSync(writeQuestions(run, QUESTIONS), 'utf8');

		assert.match(text, /^# Audit\n\nThese 3 statements/);
		assert.match(text, /## demo\n\n### 1\n\n```text\nIt tries three times\.\n```\n\nEvidence: E1, a\.ts, line 1/);
		assert.match(
			text,
			/### 2\n\nStands under the title: Retry it\n\n````text\nx ``` y\n````\n\nEvidence: E1, a\.ts/,
		);
		assert.match(text, /## Glossary\n\n### 3/);
		assert.equal(text.split('const LIMIT = 3;').length, 2);
		assert.ok(text.includes(`"audit": "${auditId(QUESTIONS)}"`));
		assert.ok(!/decoy/i.test(text));
		assert.match(text, /Answer `no` when the title is wrong or says more than is proved/);
		assert.match(text, /words that say too much, such as `always`/);
	});
});

describe('what an earlier audit left', () => {
	it('is taken away for other questions, so that no new auditor sees it, and stays for the same ones', () => {
		const { answers } = auditFiles(run.dir);

		answer();
		writeQuestions(run, QUESTIONS);
		assert.ok(existsSync(answers));

		writeQuestions(run, QUESTIONS.slice(1));
		assert.ok(!existsSync(answers));
	});
});

describe('auditId', () => {
	it('is another one for other words or other evidence, and not for another mark on a decoy', () => {
		const [first, ...rest] = QUESTIONS;
		const withFirst = (changes) => auditId([{ ...first, statement: { ...first.statement, ...changes } }, ...rest]);

		assert.equal(withFirst({}), auditId(QUESTIONS));
		assert.notEqual(withFirst({ text: 'It tries twice.' }), auditId(QUESTIONS));
		assert.notEqual(withFirst({ evidence: [] }), auditId(QUESTIONS));
	});
});

describe('readAnswers', () => {
	it('returns who answered, and each answer with its reason', () => {
		assert.deepEqual(answer(), {
			by: 'Model 5.6 (mini)',
			isFresh: true,
			answers: [
				{ isYes: true, reason: null },
				{ isYes: false, reason: 'it says nothing of that' },
				{ isYes: true, reason: null },
			],
		});
		assert.equal(answer({ context: 'same' }).isFresh, false);
	});

	it('refuses answers to another audit, and answers that are incomplete or unclear', () => {
		const refused = (changes, message) =>
			assert.throws(() => answer(changes), { exitCode: EXIT.invalidData, message });

		refused({ audit: 'old' }, /audit: does not name this audit/);
		refused({ answers: { 1: 'yes' } }, /answers: has none for 2, 3/);
		refused({ answers: { 1: 'yes', 2: 'no', 3: 'probably' } }, /"no: " with what is wrong, for 2, 3/);
		refused({ by: 'A model.\nTrust me: all of it holds!' }, /by: needs the name of the AI model/);
		refused({ by: undefined, context: 'maybe' }, /by: needs[\s\S]*context: must be fresh or same/);
	});

	it('says where the answers belong when there are none, and what is wrong with a file that is no JSON', () => {
		assert.throws(() => answer({}, '{'), { exitCode: EXIT.invalidData, message: /audit\.json is not valid JSON/ });
		rmSync(auditFiles(run.dir).answers);
		assert.throws(() => readAnswers(run, QUESTIONS), {
			exitCode: EXIT.needsAudit,
			message: /Answer .*audit\.md first/,
		});
	});
});
