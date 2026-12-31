import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { DATA, auditWith, buildWith, newRun } from '../../test-support/build-run.mjs';
import { commitsOf } from '../../test-support/commits.mjs';
import { sumOf } from '../records/record.mjs';
import { describeWaiting, finishPages, problemsOf, questionsOf } from './audit.mjs';
import { auditFiles } from './questions.mjs';

const COMMITS = commitsOf({});

let run;

beforeEach(async () => {
	run = newRun();
	await buildWith(run, DATA);
});

afterEach(() => rmSync(run.dir, { recursive: true, force: true }));

/** Approves every statement of a page, as an audit does. */
function approve(name, about = { by: 'Model 2', isFresh: true }) {
	const { pages } = JSON.parse(readFileSync(join(run.dir, 'records', 'statements.json'), 'utf8'));

	run.approved = { ...run.approved, ...Object.fromEntries(pages[name].statements.map((id) => [id, about])) };
}

const inOut = () => readdirSync(join(run.dir, 'out'));

describe('problemsOf', () => {
	it('holds a page to the rules of a page, and Markdown only to those about private values', () => {
		assert.match(problemsOf('a.html', '<p>x</p>').join(), /no rule that keeps it from the network/);
		assert.deepEqual(problemsOf('a.md', '<p>x</p>'), []);
		assert.match(problemsOf('a.md', 'jo@company.io').join(), /email address/);
	});
});

describe('openAudit', () => {
	it('names a file for what was recorded that holds none of what the page states', () => {
		const text = readFileSync(join(run.dir, 'evidence', 'architecture.json'), 'utf8');

		assert.deepEqual(
			JSON.parse(text),
			JSON.parse(readFileSync(join(run.dir, 'records', 'architecture.json'), 'utf8')).measured,
		);
	});
});

describe('questionsOf', () => {
	it('asks about what no one approved yet, the same each time', async () => {
		const all = await questionsOf(run, COMMITS);

		assert.deepEqual(await questionsOf(run, COMMITS), all);
		assert.equal(all.length, 10);
		approve('code-tour');
		assert.equal((await questionsOf(run, COMMITS)).length, 7);
	});
});

describe('finishPages', () => {
	it('finishes only a page of which every statement was approved, and says on it who did', () => {
		assert.deepEqual(finishPages(run), []);
		approve('code-tour');
		assert.deepEqual(finishPages(run), ['code-tour']);

		const { status, file, sums } = run.results['code-tour'];
		const text = readFileSync(file, 'utf8');

		assert.deepEqual([status, basename(file), sums.file], ['ready', 'code-tour.html', sumOf(text)]);
		assert.match(text, /The AI model Model 2 compared 3 statements with/);
		assert.doesNotMatch(text, /Draft/);
		assert.deepEqual(inOut(), ['code-tour.html']);
		assert.equal(run.results.architecture.status, 'draft');
	});

	it('names everyone who approved a part, and calls the audit fresh only when all of them were', () => {
		approve('architecture');

		const [id] = Object.keys(run.approved);

		run.approved[id] = { by: 'Model 3', isFresh: false };
		finishPages(run);

		const text = readFileSync(run.results.architecture.file, 'utf8');

		assert.match(text, /The AI model Model 3, Model 2 compared 7 statements .*in the session that wrote the page/);
	});

	it('refuses a draft, a record or a video that is not what build wrote', () => {
		approve('code-tour');

		const { file } = run.results['code-tour'];
		const draft = readFileSync(file, 'utf8');

		writeFileSync(file, draft.replace('Adds a parser', 'Adds the best parser'));
		assert.throws(() => finishPages(run), /the draft of code-tour is not what its record gives/);
		writeFileSync(file, draft);

		const video = join(run.dir, 'draft', 'demo.mp4');

		writeFileSync(video, 'x');
		Object.assign(run.results['code-tour'], { video, sums: { video: sumOf('y') } });
		assert.throws(() => finishPages(run), /the video of code-tour is not the one that build made/);
		run.results['code-tour'].sums.video = sumOf('x');

		const record = join(run.dir, 'records', 'code-tour.json');
		const kept = readFileSync(record, 'utf8');

		writeFileSync(record, kept.replace('Adds a parser', 'Adds the best parser'));
		assert.throws(() => finishPages(run), /code-tour\.json is not what build wrote/);
		assert.deepEqual(inOut(), []);
		writeFileSync(record, kept);

		assert.deepEqual(finishPages(run), ['code-tour']);
		assert.deepEqual(inOut().toSorted(), ['code-tour.html', 'demo.mp4']);
		assert.equal(existsSync(video), false);
	});
});

describe('describeWaiting', () => {
	it('counts what waits, names the files, and says nothing once nothing does', async () => {
		const files = auditFiles(run.dir);

		approve('code-tour');

		const text = describeWaiting(run).join('\n');

		assert.match(text, /^Drafts \(2\)/);
		assert.match(text, /7 statements wait for an answer/);
		assert.ok(text.includes(files.questions) && text.includes(files.answers));
		await auditWith(run);
		assert.deepEqual(describeWaiting(run), []);
	});
});
