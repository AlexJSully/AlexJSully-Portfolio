import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { termLine } from '../../render/glossary/glossary.mjs';
import { SOURCES } from '../../test-support/pull-request.mjs';
import { collectStatements } from './statements.mjs';

const TERMS = [{ term: 'parser' }, { term: 'lease' }];
const EVIDENCE = [{ name: 'a.ts, line 1, after the change', text: '> 1: one' }];

/** Returns one page as `openAudit` hands it over. */
const pageOf = (name, { measured = {}, result = {}, text = '', ...pr } = {}) => ({
	record: { name, pr: { terms: TERMS, sources: SOURCES, ...pr }, form: {}, measured },
	result,
	file: `/run/records/${name}.json`,
	text,
});
const entry = (path, rest) => ({ path, text: `Text of ${path}`, evidence: EVIDENCE, cites: ['retry'], ...rest });

describe('collectStatements', () => {
	it('gives each page its own statements, and counts the sources that a script found the words of', () => {
		const { statements, pages } = collectStatements(
			[pageOf('demo'), pageOf('contract')],
			[
				entry('demo.summary', { cites: ['retry', 'why', 'none'] }),
				entry('contract.summary'),
				entry('network.summary'),
			],
		);

		assert.deepEqual(
			statements.map(({ path }) => path),
			['demo.summary', 'contract.summary'],
		);
		assert.deepEqual(pages.demo, { statements: [statements[0].id], sources: 2 });
		assert.deepEqual(pages.contract, { statements: [statements[1].id], sources: 1 });
	});

	it('asks about the scene only for pages that start from it, and about a term only where it is explained', () => {
		const entries = [entry('scene.about'), entry('terms[0]'), entry('terms[1]')];
		const { statements, pages } = collectStatements(
			[pageOf('demo', { scene: { about: 'x' }, text: `${termLine(TERMS[0])}Reads.` }), pageOf('contract')],
			entries,
		);

		assert.deepEqual(
			statements.map(({ path }) => path),
			['scene.about', 'terms[0]'],
		);
		assert.deepEqual(pages.contract, { statements: [], sources: 0 });
	});

	it('names a statement by its words and its evidence, so that a change to either asks again', () => {
		const idOf = (rest) => collectStatements([pageOf('demo')], [entry('demo.summary', rest)]).statements[0].id;

		assert.equal(idOf(), idOf());
		assert.notEqual(idOf({ text: 'Other.' }), idOf());
		assert.notEqual(idOf({ about: 'Another title' }), idOf());
		assert.notEqual(idOf({ evidence: [{ ...EVIDENCE[0], text: '> 1: two' }] }), idOf());
	});

	it('asks again when a picture, a video or a long text was recorded anew, although the evidence only names it', () => {
		const idOf = (measured, sums, rest) =>
			collectStatements(
				[pageOf('demo', { measured, result: { sums } })],
				[entry('demo.summary', { recorded: true, ...rest })],
			).statements[0].id;
		const measured = { picture: 'data:image/webp;base64,AAAA', text: 'x'.repeat(200) };
		const first = idOf(measured, { video: '1' });

		assert.equal(idOf(measured, { video: '1' }), first);
		assert.notEqual(idOf({ ...measured, picture: 'data:image/webp;base64,BBBB' }, { video: '1' }), first);
		assert.notEqual(idOf({ ...measured, text: `${'x'.repeat(199)}y` }, { video: '1' }), first);
		assert.notEqual(idOf(measured, { video: '2' }), first);
		assert.equal(idOf(measured, {}, { recorded: false }), idOf({}, {}, { recorded: false }));
	});

	it('shows what was recorded for a statement about a run, shortened, with its pictures and the whole of it', () => {
		const measured = {
			picture: 'data:image/webp;base64,AAAA',
			text: 'x'.repeat(200),
			rows: Array.from({ length: 20 }, (_, index) => index),
		};
		const result = { reason: '2 calls instead of 1', review: '/run/review/a.jpg' };
		const { statements } = collectStatements(
			[pageOf('network', { measured, result })],
			[entry('network.summary', { recorded: true, evidence: [] })],
		);
		const [{ name, text }] = statements[0].evidence;

		assert.equal(name, 'What the scripts recorded for network');
		assert.match(text, /^2 calls instead of 1\nOpen this picture as well: \/run\/review\/a\.jpg\n/);
		assert.match(text, /"\(a picture\)"[\s\S]*x{160}\.\.\. \(200 characters\)[\s\S]*"\(6 more\)"/);
		assert.match(text, /All of it is in \/run\/records\/network\.json, under "measured"\.$/);
		assert.ok(!text.includes('base64'));
	});
});
