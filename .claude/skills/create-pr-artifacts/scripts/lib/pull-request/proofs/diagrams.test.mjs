import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { commitsOf } from '../../../test-support/commits.mjs';
import { ARCHITECTURE, COMMITS, GOOD } from '../../../test-support/forms.mjs';
import { proveDiagrams } from './diagrams.mjs';

describe('proveDiagrams', () => {
	it('returns every diagram of the data, with the commit it is about', async () => {
		const entries = await proveDiagrams(GOOD, COMMITS);

		assert.deepEqual(
			entries.map(({ path, text }) => [path, /code (\w+) the change/.exec(text)?.[1]]),
			[
				['architecture.before', 'before'],
				['architecture.after', 'after'],
				['architecture.data.before', 'before'],
				['architecture.data.after', 'after'],
				['code-tour.flow', 'after'],
				['architecture.data.records[0]', undefined],
			],
		);
	});

	it('says all that a box holds: what it is, its frame, its words and its made-up data', async () => {
		const graph = {
			groups: [{ id: 'app', label: 'The app' }],
			nodes: [
				{ id: 'a', label: 'load()', detail: 'Reads the file', shape: 'function', kind: 'new', group: 'app' },
				{ id: 'b', label: 'Orders', shape: 'database', kind: 'context', sample: ['id: 7', '  paid: yes'] },
			],
			edges: [],
		};
		const [{ text }] = await proveDiagrams({ architecture: { data: { after: graph } } }, COMMITS);

		assert.match(text, /^A diagram of the code after the change\.\nBoxes, with made-up data that has to be/);
		assert.ok(text.includes('- load() (function, new, in "The app"): Reads the file\n'));
		assert.ok(text.includes('- Orders (database, context)\n    id: 7\n      paid: yes\n'));
		assert.match(text, /No arrows\.$/);
	});

	it('says that the drawing of a term is of an idea, and names no kind of box', async () => {
		const diagram = {
			title: 'A queue',
			nodes: [
				{ id: 'a', label: 'Shop', shape: 'screen', sample: ['order 41'] },
				{ id: 'b', label: 'Orders', shape: 'queue' },
			],
			edges: [{ from: 'a', to: 'b', label: 'new order' }],
		};
		const [entry, ...others] = await proveDiagrams({ terms: [{ term: 'x' }, { term: 'queue', diagram }] }, COMMITS);

		assert.deepEqual(others, []);
		assert.equal(entry.path, 'terms[1].diagram');
		assert.match(
			entry.text,
			/^A drawing of the idea, "A queue"\.\nBoxes, with made-up data:\n- Shop \(screen\)\n {4}order 41\n- Orders \(queue\)\nArrows:\n- Shop -> Orders: new order$/i,
		);
		assert.match(entry.evidence[0].text, /with the definition and its source/);
	});

	it('returns the fields of each record on both sides, without the made-up examples', async () => {
		const record = {
			id: 'order',
			name: 'Order',
			before: { fields: [{ name: 'mail', type: 'string', example: 'sam' }] },
			after: { fields: [{ name: 'email', type: 'string', was: 'mail' }] },
		};
		const entries = await proveDiagrams(
			{ architecture: { data: { records: [record, { ...record, name: 'Bill', before: null }] } } },
			COMMITS,
		);

		assert.deepEqual(
			entries.map(({ path, text }) => [path, text]),
			[
				[
					'architecture.data.records[0]',
					'The fields of Order.\nBefore the change:\n- mail: string\nAfter it:\n- email: string, which was mail',
				],
				[
					'architecture.data.records[1]',
					'The fields of Bill.\nBefore the change: not there.\nAfter it:\n- email: string, which was mail',
				],
			],
		);
	});

	it('shows the words on an arrow, and says when no box names its code', async () => {
		const edges = [{ from: 'a', to: 'b', label: 'saves' }];
		const [before] = await proveDiagrams(
			{ architecture: { ...ARCHITECTURE, before: { ...ARCHITECTURE.before, edges } } },
			COMMITS,
		);

		assert.match(before.text, /Arrows:\n- A -> B: saves$/);
		assert.equal(before.evidence[0].name, 'No code');
	});

	it('says when a box stands for more code than an auditor is shown', async () => {
		const nodes = [
			{ id: 'a', label: 'A', shape: 'function', files: [{ path: 'long.ts' }] },
			{ id: 'b', label: 'B', shape: 'function', files: [{ path: 'long.ts', lines: [3, 4] }] },
		];
		const [{ evidence }] = await proveDiagrams(
			{ architecture: { after: { nodes, edges: [] } } },
			commitsOf({ 'head:long.ts': Array(20).fill('x').join('\n') }),
		);

		assert.match(evidence[0].text, /\n> 14: x\n\(6 more lines\)$/);
		assert.equal(evidence[1].text, '> 3: x\n> 4: x');
	});

	it('returns none for artifacts that are left out or skipped', async () => {
		assert.deepEqual(await proveDiagrams({ architecture: { skip: 'x' } }, COMMITS), []);
	});
});
