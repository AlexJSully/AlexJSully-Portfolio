import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SERVICE } from '../../test-support/forms.mjs';
import { cutOutputs, markSynthetic, renderAdded, renderServices, renderWay } from './situation.mjs';

describe('renderWay', () => {
	it('says once how long to wait, however many steps of the recording wait', () => {
		const wait = { action: 'wait', value: '5000' };
		const steps = [wait, wait, { action: 'press', value: 'Enter' }, wait];

		assert.match(
			renderWay({ page: { path: '/x', steps } }, {}),
			/\. Wait 10 seconds\. Press <code translate="no">Enter<\/code>\. Wait 5 seconds\./,
		);
	});

	it('says how a command, requests or a page were played', () => {
		const steps = [{ action: 'click', selector: 'nav' }];

		assert.match(
			renderWay({ command: 'node a.js' }, {}),
			/How the scripts played it: Run <code translate="no">node a\.js<\/code>\./,
		);
		assert.match(
			renderWay({ requests: [{ call: 'GET /a' }, { call: 'GET /b' }] }, {}),
			/GET \/a<\/code>, then <code/,
		);
		assert.match(renderWay({ page: { path: '/x', steps } }, {}), /Open <code translate="no">\/x<\/code>\. Click /);
	});
});

describe('renderServices', () => {
	it('shows the synthetic answers, with those of a situation', () => {
		const html = renderServices(
			[SERVICE],
			[{ title: 'Down', answers: [{ service: 'Rates', call: 'GET /x', status: 500 }] }],
		);

		assert.match(html, /<strong>Rates<\/strong>, a service of someone else/);
		assert.match(html, /&quot;status&quot;:503/);
		assert.match(html, /First, in &quot;Down&quot;/);
		assert.equal(renderServices([], []), '');
	});

	it('marks the answers as synthetic, and says no time of theirs', () => {
		const late = { ...SERVICE, answers: [{ call: 'GET /slow', afterMs: 2000 }] };
		const html = renderServices([late], []);

		assert.match(
			html,
			/<h2>Who answered the calls <span class="chip chip--made"><span class="sign" aria-hidden="true">✎<\/span>Synthetic data<\/span><\/h2>/,
		);
		assert.match(html, /GET \/slow&quot;} \/\/ answers late/);
		assert.doesNotMatch(html, /2000/);
	});

	it('says once that no time of an answer is shown, however many services there are', () => {
		const html = renderServices([SERVICE, { ...SERVICE, name: 'Mail' }], []);

		assert.equal(html.match(/How long an answer takes is not shown/g).length, 1);
	});

	it('says what a page can reach when its browser answered for the services', () => {
		const onPage = { ...SERVICE, env: undefined, hosts: ['api.example.com'] };
		const html = renderServices([onPage], []);

		assert.match(html, /The page ran in a browser that reaches nothing outside this computer\./);
		assert.match(html, /What the project's own server calls is not in this record\./);
		assert.doesNotMatch(html, /given the addresses/);
		assert.match(renderServices([onPage, SERVICE], []), /given the addresses/);
	});

	it('claims no more than what was led to the stand-in', () => {
		const html = renderServices([SERVICE], []);

		assert.doesNotMatch(html, /never called/);
		assert.match(html, /A call to another address, such as one that is fixed in the code, is not in this record/);
		assert.doesNotMatch(renderServices([{ ...SERVICE, kind: 'own' }], []), /fixed in the code/);
	});
});

describe('markSynthetic', () => {
	it('names what the output depends on, and is empty when nothing is synthetic', () => {
		assert.match(
			markSynthetic({ services: [SERVICE], files: [{ path: 'demo/day.csv' }] }, { command: 'node a.js' }),
			/Synthetic data<\/span> <span>What comes out depends on synthetic answers of Rates and files that were written/,
		);
		assert.equal(markSynthetic({ services: [], files: [] }, { command: 'node a.js' }), '');
	});
});

describe('renderAdded', () => {
	it('escapes the files, and is empty without any', () => {
		assert.match(
			renderAdded([{ path: 'demo/a.mjs', text: 'a < b' }]),
			/The file added to both commits to record this.*a &lt; b/,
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

	it('ends both at the same line, so that a line which the cut pushes out does not look removed', () => {
		const added = Array.from({ length: 6 }, (_, at) => `banner ${at}`).join('\n');
		const { before, after } = cutOutputs(lines(100), `${added}\n${lines(100)}`);

		assert.equal(after, `${added}\n${before}`);
		assert.match(before, /\nline 17\n… 82 more lines$/);
	});

	it('says so when the lines that are left out differ as well', () => {
		const { before, after } = cutOutputs(lines(100), lines(100, 0).replace('line 90', 'late'));

		assert.match(before, /\n… 76 more lines, with more differences$/);
		assert.match(after, /^new\n[^]*\n… 76 more lines, with more differences$/);
	});

	it('shows what is new beside a long part that goes', () => {
		const { before, after } = cutOutputs(lines(60), 'nothing left');

		assert.match(before, /\nline 23\n… 36 more lines, with more differences$/);
		assert.equal(after, 'nothing left');
	});
});
