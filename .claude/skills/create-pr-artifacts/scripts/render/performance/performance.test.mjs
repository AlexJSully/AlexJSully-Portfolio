import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pageProblems } from '../../lib/core/guard.mjs';
import { describeMeasurement, hasDifference, renderPerformance, sizesDiffer } from './performance.mjs';

const PR = {
	repo: 'octo/app',
	number: 7,
	title: 'x',
	baseRef: 'main',
	baseSha: 'a'.repeat(40),
	headSha: 'b'.repeat(40),
};

const side = (raw, gzip) => ({
	groups: { JavaScript: { raw, gzip }, CSS: { raw: 200, gzip: 100 } },
	files: {
		'app-*.js': { raw, gzip, count: 2 },
		'b.js': { raw, gzip: gzip / 2, count: 1 },
		'a.css': { raw: 200, gzip: 100, count: 1 },
	},
	requests: 4,
});

const MEASUREMENT = {
	built: { folder: 'dist', command: 'npm run build', base: side(4000, 1000), head: side(6000, 1500) },
	pageLoad: { path: '/', at: '1280 by 800', steps: [], base: side(4000, 1000), head: side(6000, 1500) },
	pageRuns: [
		{
			group: 'The page `/`',
			name: 'JavaScript memory',
			about: 'x',
			unit: 'bytes',
			base: [5000, 5100, 5200],
			head: [5100, 5150, 5300],
		},
	],
	timings: [
		{ group: 'Start', name: 'Time', about: 'Clock time.', unit: 'ms', base: [100, 110, 120], head: [50, 55, 60] },
	],
	methods: [],
	added: [],
	app: { dir: '', installDir: '', install: 'npm ci', build: 'npm run build', start: null, outputDir: null, env: {} },
	machine: 'Test CPU, 8 cores',
	notes: [],
};

describe('hasDifference', () => {
	it('is false when both commits measure the same', () => {
		const same = { built: { base: side(1, 1), head: side(1, 1) }, pageLoad: null, pageRuns: [], timings: [] };

		assert.equal(hasDifference(same), false);
		assert.equal(hasDifference({ ...same, built: MEASUREMENT.built }), true);
	});

	it('counts a page only when its runs are clearly apart, and always counts what was asked for', () => {
		const same = { built: null, pageLoad: null, pageRuns: [], timings: [] };
		const apart = { unit: 'ms', base: [1, 2], head: [3, 4] };

		assert.equal(hasDifference({ ...same, pageRuns: MEASUREMENT.pageRuns }), false);
		assert.equal(hasDifference({ ...same, pageRuns: [apart] }), true);
		assert.equal(hasDifference({ ...same, timings: MEASUREMENT.pageRuns }), true);
	});
});

describe('describeMeasurement', () => {
	it('says which figures show no clear difference', () => {
		assert.equal(
			describeMeasurement(MEASUREMENT),
			'Start: Time 110 ms → 55 ms; The page `/`: JavaScript memory shows no clear difference; compressed built files 1.1 kB → 1.6 kB; compressed first load 1.1 kB → 1.6 kB',
		);
	});

	it('says when a figure that a command counts stays the same', () => {
		const queries = { group: 'Report', name: 'Queries', about: 'x', unit: 'count', base: [3, 3], head: [3, 3] };

		assert.match(describeMeasurement({ ...MEASUREMENT, timings: [queries] }), /^Report: Queries stays 3;/);
	});
});

describe('sizesDiffer', () => {
	it('compares the totals and each file', () => {
		const { base } = MEASUREMENT.built;
		const swapped = { ...base, files: { ...base.files, 'b.js': { raw: 1, gzip: 1, count: 1 } } };

		assert.equal(sizesDiffer(null), false);
		assert.equal(sizesDiffer({ base, head: base }), false);
		assert.equal(sizesDiffer({ base, head: swapped }), true);
		assert.equal(sizesDiffer(MEASUREMENT.pageLoad), true);
	});
});

describe('renderPerformance', () => {
	const html = renderPerformance(PR, 'Adds a parser.', MEASUREMENT);

	it('can be published', () => assert.deepEqual(pageProblems(html), []));

	it('opens with what was found, then says why it could change', () => {
		assert.match(
			html,
			/<p class="lede">Start: Time is 50% lower\. No clear difference: JavaScript memory \(The page <code>\/<\/code>\)\.[^<]*<\/p>\n<p class="lede muted">Adds a parser\.</,
		);
	});

	it('folds the figures without a clear difference, and no other', () => {
		const [, chart] = html.split('<h2>Every run');
		const fold = chart.indexOf('Show the figures without a clear difference');

		assert.ok(chart.indexOf('<h4>Time') < fold && fold < chart.indexOf('<h4>JavaScript memory'));
	});

	it('shows the totals, the change of each file, and how it was measured', () => {
		assert.match(
			html,
			/<strong>1\.6 kB<\/strong><span class="muted">was 1\.1 kB<\/span><span class="chip chip--red">▲ 45% larger</,
		);
		assert.match(html, /app-\*\.js<\/code> <span class="muted">\(2 files\)/);
		assert.match(html, /after <code>npm run build<\/code>/);
		assert.match(html, /Test CPU, 8 cores/);
	});

	it('states a change in speed or memory only when the runs support it', () => {
		assert.match(
			html,
			/<strong>55 ms<\/strong><span class="muted">was 110 ms<\/span><span class="chip chip--green">▼ 50% less</,
		);
		assert.match(
			html,
			/<strong>5\.1 kB to 5\.3 kB<\/strong><span class="muted">was 5\.0 kB to 5\.2 kB<\/span><span class="chip">no clear difference/,
		);
	});

	it('gives the figures first, then the charts, then how they were measured and how to repeat it', () => {
		const method = {
			kind: 'command',
			name: 'Start',
			target: 'node cli.js',
			calls: 'The `main` function.',
			input: 'No data.',
			perRun: 'Starts once.',
			leavesOut: 'Nothing.',
			inputFiles: [],
			output: null,
			runs: { base: 3, head: 3 },
		};
		const page = renderPerformance(PR, 'x', { ...MEASUREMENT, methods: [method] });
		const places = ['class="stats"', '<h2>Every run', '<h2>How it was measured', '<h2>Repeat it yourself'].map(
			(heading) => page.indexOf(heading),
		);

		assert.deepEqual(pageProblems(page), []);
		assert.ok(
			places.every((at, index) => at > (places[index - 1] ?? 0)),
			places.join(),
		);
	});

	it('shows how both commits were built', () => {
		const app = { ...MEASUREMENT.app, build: 'go build' };
		const page = renderPerformance(PR, 'x', { ...MEASUREMENT, built: null, app });

		assert.match(page, /Built with<\/dt><dd><code>go build<\/code>/);
	});

	it('draws both commits on one scale', () => {
		assert.match(html, /JavaScript, before: 1,000 bytes"><div class="bar bar--base" style="--w:66\.67%"/);
		assert.match(html, /JavaScript, after: 1,500 bytes"><div class="bar bar--head" style="--w:100\.00%"/);
	});

	it('says how many runs are behind the figures, and how many files a page downloads only when that changed', () => {
		const more = { ...MEASUREMENT.pageLoad, head: { ...side(6000, 1500), requests: 5 } };

		assert.match(html, /Each figure measured in runs is the median of 3 on each commit/);
		assert.match(html, /First load of <code>\/<\/code><\/p>/);
		assert.match(
			renderPerformance(PR, 'x', { ...MEASUREMENT, pageLoad: more }),
			/First load of <code>\/<\/code>, 5 files \(was 4\)/,
		);
	});

	it('gives what was asked for before the page and the sizes, and counts what no clock shows', () => {
		const queries = {
			group: 'Report',
			name: 'Queries',
			about: 'x',
			unit: 'count',
			base: [1400, 1400],
			head: [2, 2],
		};
		const page = renderPerformance(PR, 'x', { ...MEASUREMENT, timings: [queries] });

		assert.match(page, /<strong>2<\/strong><span class="muted">was 1,400<\/span><span class="chip chip--green">/);
		assert.ok(page.indexOf('<h2>Report') < page.indexOf('<h2>The page'));
		assert.ok(page.indexOf('<h2>The page') < page.indexOf('<h2>Size'));
	});

	it('leaves out what was not measured', () => {
		const sizes = renderPerformance(PR, 'x', {
			...MEASUREMENT,
			built: null,
			pageRuns: [],
			timings: [],
			notes: ['Timing was skipped.'],
		});

		assert.match(sizes, /First load by kind/);
		assert.ok(!/<h2>Every run</.test(sizes));
		assert.match(sizes, /Timing was skipped\./);
	});
});
