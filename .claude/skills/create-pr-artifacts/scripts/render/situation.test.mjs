import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SERVICE } from '../test-support/forms.mjs';
import { cutOutputs, renderAdded, renderServices, renderWay } from './situation.mjs';

describe('renderWay', () => {
	it('says how a command, requests or a page were played', () => {
		const steps = [{ action: 'click', selector: 'nav' }];

		assert.match(renderWay({ command: 'node a.js' }, {}), /Run <code translate="no">node a\.js<\/code>\./);
		assert.match(
			renderWay({ requests: [{ call: 'GET /a' }, { call: 'GET /b' }] }, {}),
			/GET \/a<\/code>, then <code/,
		);
		assert.match(renderWay({ page: { path: '/x', steps } }, {}), /Open <code translate="no">\/x<\/code>\. Click /);
	});
});

describe('renderServices', () => {
	it('shows the made-up answers, with those of a situation', () => {
		const html = renderServices(
			[SERVICE],
			[{ title: 'Down', answers: [{ service: 'Rates', call: 'GET /x', status: 500 }] }],
		);

		assert.match(html, /<strong>Rates<\/strong>, a service of someone else/);
		assert.match(html, /&quot;status&quot;:503/);
		assert.match(html, /First, in &quot;Down&quot;/);
		assert.equal(renderServices([], []), '');
	});

	it('claims no more than what was led to the stand-in', () => {
		const html = renderServices([SERVICE], []);

		assert.doesNotMatch(html, /never called/);
		assert.match(html, /A call to another address, such as one that is fixed in the code, is not in this record/);
		assert.doesNotMatch(renderServices([{ ...SERVICE, kind: 'own' }], []), /fixed in the code/);
	});
});

describe('renderAdded', () => {
	it('escapes the files, and is empty without any', () => {
		assert.match(
			renderAdded([{ path: 'demo/a.mjs', text: 'a < b' }]),
			/Show the file added to both commits to record this.*a &lt; b/,
		);
		assert.equal(renderAdded([]), '');
	});
});

describe('cutOutputs', () => {
	const lines = (count, changed) =>
		Array.from({ length: count }, (_, at) => (at === changed ? 'new' : `line ${at}`)).join('\n');

	it('keeps short texts whole', () => assert.deepEqual(cutOutputs('a', 'b'), { before: 'a', after: 'b' }));

	it('keeps the lines around the first that differs, and says how many are left out', () => {
		const { before, after } = cutOutputs(lines(100), lines(100, 50));

		assert.match(before, /^… 42 lines above\nline 42\n/);
		assert.match(after, /\nnew\n/);
		assert.match(after, /\n… 34 more lines$/);
	});
});
