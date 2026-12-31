import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { openTestBrowser } from '../../test-support/browser.mjs';
import {
	DIAGRAM_STYLE,
	drawBeforeAndAfter,
	listGraph,
	markArrows,
	markReplacements,
	renderDiagram,
} from './diagram.mjs';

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

/** Returns whether a point is inside a rectangle, and not on its edge. */
function isInside({ x, y, width, height }, [left, top]) {
	return left > x + 0.5 && left < x + width - 0.5 && top > y + 0.5 && top < y + height - 0.5;
}

/** Returns the rectangle behind the words of each arrow. */
function wordsOf(svg) {
	const found = svg.matchAll(
		/<g class="words e\d+"><rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="([\d.]+)"/g,
	);

	return [...found].map(([, ...numbers]) => {
		const [x, y, width, height] = numbers.map(Number);

		return { x, y, width, height };
	});
}

/** Returns points along each arrow, which is drawn as curves with two bends each. */
function pointsAlong(svg) {
	return [...svg.matchAll(/class="link[^"]*" d="([^"]+)"/g)].map(([, path]) => {
		const [x, y, ...rest] = path.match(/-?[\d.]+/g).map(Number);
		const points = [[x, y]];

		for (let index = 0; index < rest.length; index += 6) {
			const [start, a, b, end] = [
				points.at(-1),
				...[0, 2, 4].map((at) => rest.slice(index + at, index + at + 2)),
			];

			for (let step = 1; step <= 50; step += 1) {
				const [t, u] = [step / 50, 1 - step / 50];

				points.push(
					[0, 1].map(
						(axis) =>
							start[axis] * u ** 3 +
							3 * a[axis] * u * u * t +
							3 * b[axis] * u * t * t +
							end[axis] * t ** 3,
					),
				);
			}
		}

		return points;
	});
}

/** Returns a graph with a sample of eight lines in one of its boxes. */
const withLongSample = (shape, id) => ({
	...shape,
	nodes: shape.nodes.map((node) => (node.id === id ? { ...node, marks: Array(8).fill({ text: 'id: 1' }) } : node)),
});

const OPTIONS = { id: 'd', title: 'Flow' };

describe('renderDiagram', () => {
	it('puts each box after the boxes that lead to it', () => {
		const placed = boxes(renderDiagram(graph('a>b', 'b>c', 'a>c'), { ...OPTIONS, direction: 'right' }));

		assert.ok(placed.a.x < placed.b.x && placed.b.x < placed.c.x);
	});

	it('leads down instead of right when the picture would be wider than the page', () => {
		const long = graph('a>b', 'b>c', 'c>d');

		for (const node of long.nodes) {
			node.label = `${node.id} reads every setting of the project`;
		}

		for (const edge of long.edges) {
			edge.label = 'the settings as they are now';
		}

		const width = (shape) =>
			Number(/<svg class="drawing" style="--w:(\d+)"/.exec(renderDiagram(shape, OPTIONS))[1]);
		const [first, , , last] = Object.values(boxes(renderDiagram(long, OPTIONS)));

		assert.ok(width(long) <= 1038, `${width(long)} pixels wide`);
		assert.ok(first.y < last.y);

		const { a, b } = boxes(renderDiagram(graph('a>b'), OPTIONS));

		assert.ok(a.x < b.x && a.y === b.y);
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

	it('leads no arrow behind a box, however tall the boxes beside it are', () => {
		for (const [what, shape] of [
			['past a layer', withLongSample(graph('a>b', 'b>c', 'a>c'), 'b')],
			['against the others', withLongSample(graph('a>b', 'b>c', 'c>a'), 'b')],
			[
				'from low boxes beside a tall one',
				withLongSample(graph('a>b', 'a>c', 'a>d', 'c>e', 'b>e', 'd>e', 'd>f', 'b>f'), 'b'),
			],
		]) {
			for (const direction of ['right', 'down']) {
				const html = renderDiagram(shape, { ...OPTIONS, direction });
				const placed = Object.values(boxes(html));
				const behind = pointsAlong(html)
					.flat()
					.filter((point) => placed.some((box) => isInside(box, point)));

				assert.equal(behind.length, 0, `${what}, ${direction}`);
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
			/<li><strong>Old &lt;store&gt;<\/strong> \(database, removed by this PR\): Keeps <code translate="no">rows<\/code><\/li>/,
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

describe('a drawn diagram', () => {
	const NAMES = [
		'設定ファイルを読み込むサービス',
		'MAX_RETRY_COUNT_OF_WORKER',
		'사용자 설정 관리 서비스',
		'MWMWMWMWMWMWMWMW',
	];
	let browser;

	before(async () => {
		browser = await openTestBrowser();
	});

	after(() => browser?.close());

	it('keeps every name in its box, its words, or the name of its boundary, whatever its characters', async () => {
		const page = await browser.newPage();

		for (const name of NAMES) {
			const { nodes, edges } = graph('a>b');
			const shape = {
				nodes: nodes.map((node) => ({ ...node, label: name, detail: name, group: 'g' })),
				edges: edges.map((edge) => ({ ...edge, label: name })),
				groups: [{ id: 'g', label: name.slice(0, 9) }],
			};

			await page.setContent(`<style>${DIAGRAM_STYLE}</style>${renderDiagram(shape, OPTIONS)}`);

			const outside = await page.evaluate(() =>
				[...document.querySelectorAll('.box text, .words text, .frame-name text')]
					.filter((text) => {
						const inner = text.getBoundingClientRect();
						const outer = text.parentNode.querySelector('rect').getBoundingClientRect();

						return inner.left < outer.left || inner.right > outer.right;
					})
					.map((text) => text.textContent),
			);

			assert.deepEqual(outside, [], name);
		}
	});

	it('shows no backticks in the picture, and code in the text', () => {
		const { nodes, edges } = graph('a>b');
		const html = renderDiagram(
			{
				nodes: nodes.map((node) => ({ ...node, label: '`readUser`', detail: 'Calls `fetch`', group: 'g' })),
				edges: edges.map((edge) => ({ ...edge, label: 'A `User`' })),
				groups: [{ id: 'g', label: 'The `api`' }],
			},
			OPTIONS,
		);

		assert.doesNotMatch(html.replace(/ on\w+="[^"]*"/g, ''), /`/);
		assert.match(html, /<strong><code translate="no">readUser<\/code><\/strong>/);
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

	it('keeps words clear of the name of a boundary on either side', () => {
		const named = (label) => {
			const { nodes, edges } = graph('a>c', 'b>c', 'a>d');

			return {
				nodes: nodes.map((node) => (['c', 'd'].includes(node.id) ? { ...node, group: 'net' } : node)),
				edges: edges.map((edge) => ({ ...edge, label: 'Sends the mail address on' })),
				groups: [{ id: 'net', label }],
			};
		};
		const { before, after } = drawBeforeAndAfter(named('Net'), named('Network of the company'));

		for (const svg of [before, after]) {
			const [, x, y, label] = /<text x="([\d.-]+)" y="([\d.-]+)">(Net[^<]*)</.exec(svg);
			const name = { x: Number(x), y: Number(y) - 9, width: label.length * 6, height: 12 };

			assert.equal(wordsOf(svg).length, 3);
			wordsOf(svg).forEach((words) => assert.ok(!overlap(words, name), label));
		}
	});

	it('moves words along their arrow when no place beside its middle is clear of the boxes', () => {
		const { nodes, edges } = graph('a>b', 'b>c', 'a>d', 'd>a', 'a>c');
		const named = { nodes, edges: edges.map((edge) => ({ ...edge, label: 'Sends the mail' })) };
		const { after } = drawBeforeAndAfter(named, named);

		assert.equal(wordsOf(after).length, 5);

		for (const words of wordsOf(after)) {
			Object.values(boxes(after)).forEach((box) => assert.ok(!overlap(box, words)));
		}
	});

	it('keeps words clear of the other arrows where there is room', async () => {
		const browser = await openTestBrowser();

		try {
			const page = await browser.newPage();
			const crossing = graph('a>c', 'b>c', 'b>d', 'a>d', 'c>e', 'a>e');
			const labelled = {
				...crossing,
				edges: crossing.edges.map((edge) => ({ ...edge, label: 'sends the address' })),
			};

			await page.setContent(drawBeforeAndAfter(labelled, labelled).after);
			assert.deepEqual(
				await page.locator('.words').evaluateAll((all) =>
					all.flatMap((words) => {
						const { left, right, top, bottom } = words.querySelector('rect').getBoundingClientRect();
						const own = [...words.classList].at(-1);

						return [...document.querySelectorAll(`.link:not(.${own})`)].flatMap((link) => {
							const toScreen = link.getScreenCTM();
							const isCovered = Array.from({ length: 200 }, (_, step) =>
								link.getPointAtLength((link.getTotalLength() * step) / 199).matrixTransform(toScreen),
							).some(({ x, y }) => x > left && x < right && y > top && y < bottom);

							return isCovered ? [`${own} over ${link.getAttribute('class')}`] : [];
						});
					}),
				),
				[],
			);
		} finally {
			await browser.close();
		}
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
		assert.match(listGraph([before, after], 1), /<li>a → c \(added by this PR\)<\/li>/);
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

describe('listGraph', () => {
	it('lists the data in each box with its marks, as the picture does', () => {
		const holding = (...marks) => ({
			nodes: [{ id: 'a', label: 'a', shape: 'process', kind: 'context', marks: [{ text: 'id: 1' }, ...marks] }],
			edges: [],
		});
		const versions = [
			holding({ text: 'old: <2>', change: 'removed' }),
			holding({ text: 'new: 2', change: 'added' }),
		];

		assert.match(
			listGraph(versions, 0),
			/<pre class="sample" translate="no"> {2}id: 1\n<span class="removed">− old: &lt;2&gt;<\/span><\/pre>/,
		);
		assert.match(
			listGraph(versions, 1),
			/<pre class="sample" translate="no"> {2}id: 1\n<span class="added">\+ new: 2<\/span><\/pre>/,
		);
	});

	it('lists every box and arrow', () => {
		assert.match(listGraph([graph('a>b')]), /<strong>a<\/strong> \(process, not changed\).*<li>a → b<\/li>/);
	});
});

describe('a record on an arrow', () => {
	const token = { number: 2, is: 'refused', sign: '✕' };
	const moving = { ...graph('a>b'), edges: [{ from: 'a', to: 'b', token }] };

	it('goes along the arrow of the side that sends it, with its number and what happens to it', () => {
		const { before, after } = drawBeforeAndAfter(graph('a>b'), moving);
		const [, path] = after.match(/class="link e0" d="([^"]+)"/);

		assert.ok(!before.includes('class="token'));
		assert.ok(after.includes(`<g class="token token--refused e0" style="offset-path:path('${path}')"`));
		assert.match(after, />2<\/text><g class="end"[^>]*><circle r="12"\/><text y="4\.5">✕</);
	});

	it('moves only for a reader who allows motion', () => {
		assert.match(
			DIAGRAM_STYLE,
			/@media \(prefers-reduced-motion:no-preference\)\{\.token\{animation:var\(--travel,none\)/,
		);
		assert.equal(DIAGRAM_STYLE.match(/--travel/g).length, 1);
	});
});
