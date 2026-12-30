import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PULL } from '../../test-support/pull-request.mjs';
import { renderMethods, repeatMeasurement } from './method.mjs';

const METHOD = {
	kind: 'command',
	name: 'Validate',
	target: './bench',
	calls: 'The public `Validate` method.',
	input: 'One Patient from the examples.',
	perRun: 'Calls it 30 times.',
	leavesOut: 'The C# code.',
	inputFiles: [
		{ path: 'examples/patient.json', base: 4300, head: 4300 },
		{ path: 'examples/new.json', base: null, head: 90 },
	],
	output: { base: '30 calls', head: '30 calls' },
	runs: { base: 7, head: 7 },
};

const APP = {
	dir: 'packages/go',
	installDir: 'packages',
	install: 'go mod download',
	build: 'go build -o bench',
	start: null,
	outputDir: null,
	env: { MODE: 'fast' },
};

const NONE = { built: null, served: null };

/** Returns the text a reader sees. */
const textOf = (html) =>
	html
		.replace(/<[^>]*>/g, '')
		.replaceAll('&#39;', "'")
		.replaceAll('&quot;', '"')
		.replaceAll('&gt;', '>')
		.replaceAll('&amp;', '&');

describe('renderMethods', () => {
	it('says why a measurement of input that the change leaves alone is there', () => {
		const html = renderMethods(
			PULL,
			[{ ...METHOD, control: 'Shows that <old> guides cost the same.' }],
			[],
			[],
			[],
		);

		assert.match(html, /Why it is here<\/dt><dd>Shows that &lt;old&gt; guides cost the same\./);
		assert.doesNotMatch(renderMethods(PULL, [METHOD], [], [], []), /Why it is here/);
	});

	it('says what ran, on what data and how big it is, how often, and what is left out', () => {
		const html = renderMethods(PULL, [METHOD], [{ path: 'bench/main.go', text: 'a < b' }], [], []);

		assert.match(html, /The public <code translate="no">Validate<\/code> method\./);
		assert.match(
			html,
			/blob\/b{40}\/examples\/patient\.json"[^>]*><code translate="no">examples\/patient\.json<\/code><\/a>, 4\.3 kB</,
		);
		assert.match(html, /absent before, 90 B after/);
		assert.match(html, /7 runs of each commit, after one uncounted run of each/);
		assert.match(html, /Not covered<\/dt><dd>The C# code\./);
		assert.match(html, /Source of <code translate="no">bench\/main\.go<\/code>[\s\S]*a &lt; b/);
	});

	it('shows output once when both commits printed the same, and both when they did not', () => {
		const differs = { ...METHOD, output: { base: '30 calls', head: '31 calls' } };

		assert.equal(renderMethods(PULL, [METHOD], [], [], []).match(/30 calls/g).length, 1);
		assert.match(textOf(renderMethods(PULL, [differs], [], [], [])), /Before:30 callsAfter:31 calls/);
	});

	it('says once what holds for every measurement, and what each figure is', () => {
		const other = { ...METHOD, name: 'Parse', calls: 'The `Parse` method.' };
		const figure = (group, name, about) => ({ group, name, about });
		const runs = [
			figure('Validate', 'Time', 'Clock time.'),
			figure('Parse', 'Time', 'Clock time.'),
			figure('Parse', 'Peak memory', 'The most held at once.'),
		];
		const html = renderMethods(PULL, [METHOD, other], [], runs, [['Computer', 'Test CPU']]);

		assert.equal(html.match(/Sample size/g).length, 1);
		assert.equal(html.match(/Clock time/g).length, 1);
		assert.match(html, /conditions of every measurement[\s\S]*Computer<\/dt><dd>Test CPU/);
	});

	it('draws the way from the data through the code to the figures, and lets a reader fold the rest', () => {
		const runs = ['Time', 'Peak memory'].map((name) => ({ group: 'Validate', name, about: 'x' }));
		const [path, folded] = renderMethods(PULL, [METHOD], [], runs, []).split('</ol>');

		assert.deepEqual(
			[...path.matchAll(/<li>(.*?)<\/li>/g)].map(([, step]) => textOf(step.replace('</strong>', ': '))),
			[
				'Data: One Patient from the examples.',
				'Code that runs: The public Validate method.',
				'Measured: Time and Peak memory',
			],
		);
		assert.match(folded, /^<details class="fold" open><summary>Input, runs, and what is not covered<\/summary>/);
	});
});

describe('repeatMeasurement', () => {
	it('gives the commands in order, from the exact commits to the repeated runs', () => {
		const text = repeatMeasurement(PULL, APP, [METHOD], [{ path: 'bench/main.go' }], NONE).join('\n');
		const order = [
			'git fetch origin pull/7/head',
			`git worktree add ../app-before ${'a'.repeat(40)}`,
			`git worktree add ../app-after ${'b'.repeat(40)}`,
			'cd ../app-before/packages\n',
			`export MODE='...'`,
			'go mod download',
			'cd go\n',
			'# Save the source of bench/main.go',
			'go build -o bench',
			'for run in 1 2 3 4 5 6 7 8; do /usr/bin/time -l ./bench; done',
		].map((line) => text.indexOf(line));

		assert.ok(
			order.every((at, index) => at > (order[index - 1] ?? -1)),
			order.join(),
		);
		assert.ok(!text.includes('http.server') && !text.includes('gzip'));
	});

	it('names each environment variable without its value', () => {
		const env = { DB_TOKEN: 'first value', MODE: 'second value' };
		const text = repeatMeasurement(PULL, { ...APP, env }, [METHOD], [], NONE).join('\n');

		assert.match(text, /^# Put your own value .*\nexport DB_TOKEN='\.\.\.'\nexport MODE='\.\.\.'$/m);
		assert.equal(text.match(/Put your own value/g).length, 1);
		assert.ok(!text.includes('first value') && !text.includes('second value'));
	});

	it('asks for no value when the application needs no environment variable', () => {
		const text = repeatMeasurement(PULL, { ...APP, env: {} }, [METHOD], [], NONE).join('\n');

		assert.ok(!text.includes('Put your own value') && !text.includes("'...'"));
	});

	it('keeps a build that changes folder from moving the commands after it', () => {
		const text = repeatMeasurement(PULL, { ...APP, build: 'cd go && go build' }, [METHOD], [], NONE).join('\n');

		assert.match(text, /^\(cd go && go build\)$/m);
	});

	it('gives a comment once when several commands share it', () => {
		const text = repeatMeasurement(PULL, APP, [METHOD, { ...METHOD, target: './bench large' }], [], NONE).join(
			'\n',
		);

		assert.equal(text.match(/Leave out the first run/g).length, 1);
		assert.match(text, /-l \.\/bench; done\nfor run in .* -l \.\/bench large; done/);
	});

	it('quotes a command that holds shell syntax', () => {
		const text = repeatMeasurement(PULL, APP, [{ ...METHOD, target: "a && b 'c'" }], [], NONE).join('\n');

		assert.ok(text.includes(String.raw`-l sh -c 'a && b '\''c'\'''`));
	});

	it('runs a command that sets a variable first through a shell', () => {
		const text = repeatMeasurement(PULL, APP, [{ ...METHOD, target: 'MODE=fast ./bench' }], [], NONE).join('\n');

		assert.ok(text.includes(`-l sh -c 'MODE=fast ./bench'`));
	});

	it('serves the folder that was measured when no command serves the page', () => {
		const page = { ...METHOD, kind: 'page', target: '/' };
		const text = repeatMeasurement(PULL, APP, [page], [], { built: 'dist', served: 'dist' }).join('\n');

		assert.match(text, /http\.server 8080 --directory 'dist'/);
	});

	it('serves a page or a request first, and measures built files', () => {
		const app = { ...APP, start: 'npm start -- -p {port}' };
		const page = { ...METHOD, kind: 'page', target: '/list' };
		const text = repeatMeasurement(PULL, app, [page, { ...page, kind: 'request' }], [], {
			...NONE,
			built: 'dist',
		}).join('\n');

		assert.match(text, /export PORT=8080\nnpm start -- -p 8080/);
		assert.match(text, /Open http:\/\/localhost:8080\/list in Chrome/);
		assert.match(text, /curl .* 'http:\/\/localhost:8080\/list'/);
		assert.match(text, /find 'dist' -type f/);
	});
});
