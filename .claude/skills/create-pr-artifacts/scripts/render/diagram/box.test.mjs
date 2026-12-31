import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { drawBox, markOf, saysKind, sizeOfBox, wrap } from './box.mjs';

const face = (changes) => ({ id: 'a', label: 'Reader', shape: 'process', kind: 'changed', ...changes });
const linesOf = (...texts) => texts.map((text) => ({ text }));
const CELL = { x: 100, y: 50, width: 200, height: 100 };

describe('wrap', () => {
	it('splits a long name after a separator or before a capital', () => {
		assert.deepEqual(wrap('src/readElementKeys', 12), ['src/read', 'ElementKeys']);
	});

	it('makes lines shorter for wide characters, and splits no emoji', () => {
		assert.deepEqual(wrap('設定ファイル', 7), ['設定フ', 'ァイル']);
		assert.deepEqual(wrap('😀😁😂', 3), ['😀', '😁', '😂']);
	});

	it('leaves out backticks', () => assert.deepEqual(wrap('Calls `fetch`', 20), ['Calls fetch']));
});

describe('markOf', () => {
	it('prefers what replaced a part to its kind', () => {
		assert.equal(markOf({ kind: 'new' }), 'Added by this PR');
		assert.equal(markOf({ kind: 'new', mark: 'Replaces X' }), 'Replaces X');
	});
});

describe('saysKind', () => {
	it('leaves out before the change what happens to a box that both sides have', () => {
		for (const [faces, version, expected] of [
			[[face(), face()], 0, false],
			[[face(), face()], 1, true],
			[[face({ kind: 'affected' }), face({ kind: 'affected' })], 0, false],
			[[face({ kind: 'removed' }), face({ kind: 'new' })], 0, true],
			[[face()], 0, true],
			[[face({ kind: 'context' })], 0, false],
		]) {
			assert.equal(saysKind(faces, version), expected, `${faces.map(({ kind }) => kind)} at ${version}`);
		}
	});
});

describe('sizeOfBox', () => {
	const plain = sizeOfBox({ faces: [face()] });

	it('has room for the longer version, and grows no wider for short lines of data', () => {
		const sampled = sizeOfBox({ faces: [face(), face({ marks: linesOf('a', 'b') })] });

		assert.equal(sampled.width, plain.width);
		assert.equal(sampled.height, plain.height + 32);
	});

	it('is as wide as the longest line of data in any version, which never wraps', () => {
		const widthOf = (...characters) =>
			sizeOfBox({ faces: characters.map((count) => face({ marks: linesOf('x'.repeat(count)) })) }).width;

		assert.ok(widthOf(28) > plain.width);
		assert.ok(widthOf(36) > widthOf(28));
		assert.ok(widthOf(36) - plain.width >= (36 + 2) * 7.9 - 156, 'the longest line and its sign fit');
		assert.equal(widthOf(5, 28), widthOf(28, 5));
	});
});

describe('drawBox', () => {
	const node = {
		faces: [
			face({ marks: [{ text: '  a: <1>', change: 'removed' }] }),
			face({ shape: 'database', marks: [{ text: 'b: 2', change: 'added' }] }),
		],
	};

	it('draws each version in its own shape, with its data, and escapes it', () => {
		const before = drawBox(node, 0, CELL, { index: 3, attributes: ' data-x="1"' });
		const after = drawBox(node, 1, CELL, { index: 3, attributes: '' });

		assert.match(
			before,
			/^<g class="box box--context n3" data-x="1" transform="translate\(0 0\)"><rect class="outline"/,
		);
		assert.match(before, /class="data data--removed"[^>]*>−\u00a0\u00a0\u00a0a:\u00a0&lt;1&gt;</);
		assert.match(after, /<path class="outline"/);
		assert.match(after, /class="data data--added"[^>]*>\+\u00a0b:\u00a02</);
	});

	it('keeps each text in one place when one version has more data than the other, or a mark', () => {
		const placeIn = (faces, version, style) =>
			new RegExp(`class="${style}"[^>]* y="([\\d.]+)"`).exec(
				drawBox({ faces }, version, CELL, { index: 0, attributes: '' }),
			)[1];
		const replaced = [face({ kind: 'removed' }), face({ kind: 'new', marks: linesOf('a', 'b', 'c') })];
		const inDecision = [face({ shape: 'decision' }), face({ shape: 'decision' })];

		assert.equal(placeIn(replaced, 0, 'mark'), placeIn(replaced, 1, 'mark'));
		assert.equal(placeIn(inDecision, 0, 'name'), placeIn(inDecision, 1, 'name'));
	});

	it('puts no paper behind a decision, though its other version has data', () => {
		const node = { faces: [face({ shape: 'decision' }), face({ marks: linesOf('a', 'b') })] };
		const [before, after] = [0, 1].map((version) => drawBox(node, version, CELL, { index: 0, attributes: '' }));

		assert.ok(!before.includes('paper') && after.includes('paper'));
	});

	it('puts no paper behind a box without data, and no mark on one that does not change', () => {
		const html = drawBox({ faces: [face({ kind: 'context' })] }, 0, CELL, { index: 0, attributes: '' });

		assert.ok(!html.includes('paper') && !html.includes('class="mark"'));
	});
});
