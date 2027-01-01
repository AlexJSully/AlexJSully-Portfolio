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
				['architecture.data.recorded.stages[0]', undefined],
				['architecture.data.recorded.stages[1]', undefined],
				['architecture.data.recorded.command', undefined],
			],
		);
	});

	it('says all that a box holds: what it is, its frame and its words', async () => {
		const graph = {
			groups: [{ id: 'app', label: 'The app' }],
			nodes: [
				{ id: 'a', label: 'load()', detail: 'Reads the file', shape: 'function', kind: 'new', group: 'app' },
				{ id: 'b', label: 'Orders', shape: 'database', kind: 'context' },
			],
			edges: [],
		};
		const [{ text }] = await proveDiagrams({ architecture: { data: { after: graph } } }, COMMITS);

		assert.match(text, /^A diagram of the code after the change\.\nBoxes:\n/);
		assert.ok(text.includes('- load() (function, new, in "The app"): Reads the file\n'));
		assert.ok(text.includes('- Orders (database, context)\n'));
		assert.match(text, /No arrows\.$/);
	});

	it('says that the drawing of a term is of an idea, and names no kind of box', async () => {
		const diagram = {
			title: 'A queue',
			nodes: [
				{ id: 'a', label: 'Shop', shape: 'screen' },
				{ id: 'b', label: 'Orders', shape: 'queue' },
			],
			edges: [{ from: 'a', to: 'b', label: 'new order' }],
		};
		const [entry, ...others] = await proveDiagrams({ terms: [{ term: 'x' }, { term: 'queue', diagram }] }, COMMITS);

		assert.deepEqual(others, []);
		assert.equal(entry.path, 'terms[1].diagram');
		assert.match(
			entry.text,
			/^A drawing of the idea, "A queue"\.\nBoxes:\n- Shop \(screen\)\n- Orders \(queue\)\nArrows:\n- Shop -> Orders: new order$/i,
		);
		assert.match(entry.evidence[0].text, /with the definition and its source/);
	});

	it('returns the fields of each record on both sides, with the lines that define them', async () => {
		const record = {
			id: 'order',
			name: 'Order',
			before: { file: 'user.ts', lines: [1, 1], fields: [{ name: 'mail', type: 'string' }] },
			after: { file: 'user.ts', lines: [1, 1], fields: [{ name: 'email', type: 'string', was: 'mail' }] },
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

	it('states what the code does at each stage, beside the lines of the commit that has it', async () => {
		const { data } = ARCHITECTURE;
		const [source, sink] = data.recorded.stages;
		const gone = { ...sink, role: 'check', file: 'gone.ts', lines: [1, 1] };
		const after = { ...data.after, nodes: [data.after.nodes[0]] };
		const [first, second] = (
			await proveDiagrams(
				{
					architecture: {
						data: { ...data, records: [], after, recorded: { ...data.recorded, stages: [source, gone] } },
					},
				},
				COMMITS,
			)
		).filter(({ path }) => path.includes('stages'));

		assert.match(first.text, /^The code at this place takes in "A"\.$/);
		assert.match(first.evidence[0].text, /two\(menu\)/);
		assert.match(second.text, /^"B" is what comes out at this place/);
		assert.deepEqual(second.evidence[0], { name: 'B: gone.ts', text: '> 1: x' });
	});

	it('gives an auditor the whole program, because it could make up a result', async () => {
		const command = { before: 'node demo/run.mjs', after: 'node demo/run.mjs --strict' };
		const data = { ...ARCHITECTURE.data, recorded: { ...ARCHITECTURE.data.recorded, command } };
		const entry = (await proveDiagrams({ architecture: { data } }, COMMITS)).at(-1);

		assert.match(
			entry.text,
			/Which record gets through, and why one is refused, comes from what these functions return\. The program may add `id` to name a record, and may choose what it passes to these functions\. It alters nothing else in what it prints\.$/,
		);
		assert.deepEqual(entry.evidence, [
			{ name: 'The command', text: `${command.before}\n${command.after}` },
			{ name: 'demo/run.mjs', text: 'x' },
		]);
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
