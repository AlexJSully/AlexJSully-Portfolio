import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { drawBeforeAndAfter, markArrows, markReplacements, renderAsText, renderDiagram } from './diagram.mjs';

/** Builds a graph from arrows such as `a>b`. */
function graph(...arrows) {
	const edges = arrows.map((arrow) => {
		const [from, to] = arrow.split('>');

		return { from, to };
	});
	const ids = [...new Set(edges.flatMap(({ from, to }) => [from, to]))];

	return { nodes: ids.map((id) => ({ id, label: id, shape: 'process', kind: 'context' })), edges };
}

/** Returns the rectangle of each box, by the name written in it. */
function boxes(html) {
	return Object.fromEntries(
		[
			...html.matchAll(
				/<g class="box[^>]*translate\(([\d.-]+) ([\d.-]+)\)"><rect class="outline" x="0" y="0" width="([\d.]+)" height="([\d.]+)"[^>]*>(.*?)<\/g>/g,
			),
		].map(([, x, y, width, height, text]) => [
			/class="name"[^>]*>([^<]*)/.exec(text)[1],
			{ x: Number(x), y: Number(y), width: Number(width), height: Number(height) },
		]),
	);
}

/** Returns whether two rectangles overlap. */
function overlap(a, b) {
	return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

const OPTIONS = { id: 'd', title: 'Flow' };

describe('renderDiagram', () => {
	it('puts each box after the boxes that lead to it', () => {
		const placed = boxes(renderDiagram(graph('a>b', 'b>c', 'a>c'), { ...OPTIONS, direction: 'right' }));

		assert.ok(placed.a.x < placed.b.x && placed.b.x < placed.c.x);
	});

	it('never lets two boxes overlap', () => {
		const shapes = [
			graph('a>b', 'a>c', 'a>d', 'b>e', 'c>e', 'd>e', 'a>e', 'e>f'),
			graph('a>b', 'c>b', 'd>b', 'b>e', 'b>f', 'c>f', 'g>e'),
		];

		for (const shape of shapes) {
			for (const direction of ['right', 'down']) {
				const placed = Object.values(boxes(renderDiagram(shape, { ...OPTIONS, direction })));

				placed.forEach((box, index) =>
					placed.slice(index + 1).forEach((other) => assert.ok(!overlap(box, other), direction)),
				);
			}
		}
	});

	it('never puts words over a box', () => {
		for (const direction of ['right', 'down']) {
			const { nodes, edges } = graph('a>b', 'a>c', 'a>d');

			edges[1].label = 'listed skills';

			const html = renderDiagram({ nodes, edges }, { ...OPTIONS, direction });
			const [x, y, width, height] =
				/<g class="words e\d+"><rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="([\d.]+)"/
					.exec(html)
					.slice(1)
					.map(Number);

			for (const box of Object.values(boxes(html))) {
				assert.ok(!overlap(box, { x, y, width, height }), direction);
			}
		}
	});

	it('draws every arrow of a cycle', () => {
		const html = renderDiagram(graph('a>b', 'b>c', 'c>a'), OPTIONS);

		assert.equal(html.match(/class="link /g).length, 3);
	});

	it('turns downwards when the flow is too long for the page', () => {
		const placed = boxes(renderDiagram(graph('a>b', 'b>c', 'c>d', 'd>e'), OPTIONS));

		assert.ok(placed.e.y > placed.a.y);
		assert.equal(placed.e.x, placed.a.x);
	});

	it('marks a change in words, and repeats the diagram as text', () => {
		const html = renderDiagram(
			{
				nodes: [
					{ id: 'a', label: 'Old <store>', detail: 'Keeps `rows`', shape: 'database', kind: 'removed' },
					{ id: 'b', label: 'New store', shape: 'disk', kind: 'new' },
				],
				edges: [{ from: 'a', to: 'b', label: 'moves rows' }],
			},
			OPTIONS,
		);

		assert.match(html, /class="mark"[^>]*>Removed by this PR</);
		assert.match(
			html,
			/<li><strong>Old &lt;store&gt;<\/strong> \(database, removed by this PR\): Keeps <code>rows<\/code><\/li>/,
		);
		assert.match(html, /Old &lt;store&gt; → New store: moves rows/);
	});

	it('breaks a long name over several lines', () => {
		const label = 'aVeryLongIdentifierThatDoesNotFitOnOneLine';
		const linesOf = (text) =>
			[
				...renderDiagram(
					{ nodes: [{ id: 'a', label: text, shape: 'process', kind: 'context' }], edges: [] },
					OPTIONS,
				).matchAll(/class="name"[^>]*>([^<]*)</g),
			].map(([, line]) => line);

		assert.deepEqual(linesOf(label), ['aVeryLongIdentifier', 'ThatDoesNotFitOnOne', 'Line']);
		assert.deepEqual(linesOf('x'.repeat(30)), ['x'.repeat(21), 'x'.repeat(9)]);
	});
});

describe('markReplacements', () => {
	it('names both parts of a replacement, and leaves a plain removal or addition alone', () => {
		const node = (id, label, kind) => ({ id, label, kind });
		const { before, after } = markReplacements(
			{ nodes: [node('a', 'Tar', 'removed'), node('b', 'Gone', 'removed')], edges: [] },
			{ nodes: [node('a', 'Bucket', 'new'), node('c', 'Fresh', 'new')], edges: [] },
		);

		assert.deepEqual(
			[...before.nodes, ...after.nodes].map(({ mark }) => mark),
			['Replaced by Bucket', undefined, 'Replaces Tar', undefined],
		);
	});
});

describe('drawBeforeAndAfter', () => {
	const older = graph('a>b', 'b>c', 'a>c');
	const newer = graph('a>d', 'd>b', 'b>c');

	it('keeps what both have in place, and draws the rest only where it is', () => {
		const { before, after } = drawBeforeAndAfter(older, newer);
		const [first, second] = [boxes(before), boxes(after)];
		const frame = (svg) => /viewBox="([^"]+)"/.exec(svg)[1];

		assert.equal(frame(before), frame(after));

		for (const id of ['a', 'b', 'c']) {
			assert.deepEqual(first[id], second[id]);
		}

		assert.ok(second.d && !first.d);
		assert.equal(before.match(/class="link /g).length, 3);
		assert.equal(after.match(/class="link /g).length, 3);
	});

	it('makes room for the longer of two descriptions', () => {
		const withDetail = (detail) => ({
			nodes: [{ id: 'a', label: 'a', detail, shape: 'process', kind: 'context' }],
			edges: [],
		});
		const { before, after } = drawBeforeAndAfter(withDetail('Short.'), withDetail('Much longer. '.repeat(6)));

		assert.deepEqual(boxes(before).a, boxes(after).a);
		assert.ok(boxes(before).a.height > 60);
	});

	it('draws an arrow that turned around in both of its directions', () => {
		const { before, after } = drawBeforeAndAfter(graph('a>b'), graph('b>a'));
		const start = (svg) => Number(/class="link[^"]*" d="M[\d.-]+ ([\d.-]+)/.exec(svg)[1]);

		assert.notEqual(start(before), start(after));
	});
});

describe('drawBeforeAndAfter, for a page that lets a reader pick', () => {
	const older = graph('a>b', 'b>c');
	const newer = graph('a>b', 'a>c');

	it('gives a box or an arrow the same number on both sides, and returns them in that order', () => {
		const { before, after, nodes, edges } = drawBeforeAndAfter(older, newer);
		const numberOf = (svg, id) =>
			new RegExp(`<g class="box [^"]*(n\\d+)"[^>]*><rect[^>]*/><text[^>]*>${id}<`).exec(svg)[1];

		for (const [index, { id }] of nodes.entries()) {
			assert.equal(numberOf(before, id), `n${index}`);
			assert.equal(numberOf(after, id), `n${index}`);
		}

		assert.deepEqual(
			edges.map(({ from, to, faces }) => [from, to, ...faces.map(Boolean)]),
			[
				['a', 'b', true, true],
				['b', 'c', true, false],
				['a', 'c', false, true],
			],
		);
		assert.match(before, /class="link e1"/);
		assert.ok(!/class="link e2"/.test(before));
	});

	it('keeps names apart on a page with two comparisons, and adds attributes to each box', () => {
		const { before } = drawBeforeAndAfter(older, newer, {
			id: 'data-',
			attributesOf: (index) => ` data-at="${index}"`,
		});

		assert.match(before, /id="data-before-tip"[\s\S]*url\(#data-before-tip\)/);
		assert.match(before, /<g class="box box--context n1" data-at="1" /);
	});

	it('treats arrows that carry different records as different arrows', () => {
		const carrying = (record) => ({ ...graph('a>b'), edges: [{ from: 'a', to: 'b', record }] });

		assert.equal(drawBeforeAndAfter(carrying('x'), carrying('y')).edges.length, 2);
		assert.equal(drawBeforeAndAfter(carrying('x'), carrying('x')).edges.length, 1);
	});

	it('never puts words over a box of either side', () => {
		const named = (shape) => ({
			...shape,
			edges: shape.edges.map((edge) => ({ ...edge, label: 'Email message' })),
		});
		const { before, after } = drawBeforeAndAfter(named(graph('a>b', 'a>c')), named(graph('a>b', 'a>d', 'd>c')));

		for (const svg of [before, after]) {
			for (const [, ...rectangle] of svg.matchAll(
				/<g class="words e\d+"><rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="([\d.]+)"/g,
			)) {
				const [x, y, width, height] = rectangle.map(Number);

				Object.values(boxes(svg)).forEach((box) => assert.ok(!overlap(box, { x, y, width, height })));
			}
		}
	});
});

describe('markArrows', () => {
	it('marks each arrow that one side lacks, in the picture and in the text', () => {
		const { before, after } = markArrows(graph('a>b', 'b>c'), graph('a>b', 'a>c'));

		assert.deepEqual(
			[before, after].map(({ edges }) => edges.map(({ change }) => change)),
			[
				[undefined, 'removed'],
				[undefined, 'added'],
			],
		);
		assert.match(drawBeforeAndAfter(before, after).after, /class="link link--added e2"/);
		assert.match(renderAsText(after), /<li>a → c \(added by this PR\)<\/li>/);
	});

	it('marks a second arrow between the same boxes that one side lacks', () => {
		const changes = ({ edges }) => edges.map(({ change }) => change);
		const added = markArrows(graph('a>b'), graph('a>b', 'a>b'));
		const removed = markArrows(graph('a>b', 'a>b'), graph('a>b'));

		assert.deepEqual([added.before, added.after].map(changes), [[undefined], [undefined, 'added']]);
		assert.deepEqual([removed.before, removed.after].map(changes), [[undefined, 'removed'], [undefined]]);
	});

	it('pairs arrows between the same boxes by their words first, in the marks and in the picture', () => {
		const labelled = (...labels) => ({
			...graph('a>b'),
			edges: labels.map((label) => ({ from: 'a', to: 'b', label })),
		});
		const { before, after } = markArrows(labelled('reads'), labelled('writes', 'reads'));
		const { edges } = drawBeforeAndAfter(before, after);

		assert.deepEqual(
			after.edges.map(({ change }) => change),
			['added', undefined],
		);
		assert.deepEqual(
			edges.map(({ faces }) => faces.map((face) => face?.label)),
			[
				['reads', 'reads'],
				[undefined, 'writes'],
			],
		);
	});
});

describe('renderAsText', () => {
	it('lists every box and arrow', () => {
		assert.match(renderAsText(graph('a>b')), /<strong>a<\/strong> \(process, not changed\).*<li>a → b<\/li>/);
	});
});
