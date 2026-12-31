import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pageProblems } from '../../lib/core/text/guard.mjs';
import { mountAsGitHub, openTestBrowser } from '../../test-support/browser.mjs';
import { assertClear } from '../../test-support/contrast.mjs';
import { PULL, textOf } from '../../test-support/pull-request.mjs';
import { describeMeasurement, hasDifference, renderPerformance, sizesDiffer } from './performance.mjs';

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
	machine: 'Test system, Node.js 26',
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
			'Start: Time 110 ms → 55 ms (40% to 58% less); The page `/`: JavaScript memory shows no clear difference; compressed built files 1.1 kB → 1.6 kB; compressed first load 1.1 kB → 1.6 kB',
		);
	});

	it('says when a figure that a command counts stays the same', () => {
		const queries = { group: 'Report', name: 'Queries', about: 'x', unit: 'count', base: [3, 3], head: [3, 3] };

		assert.match(describeMeasurement({ ...MEASUREMENT, timings: [queries] }), /^Report: Queries stays 3;/);
	});
});

describe('two figures that are close', () => {
	it('read as different wherever they are named', () => {
		const time = { group: 'Start', name: 'Time', unit: 'ms', base: [17.4, 17.4], head: [16.6, 16.6] };
		const sized = (gzip) => ({ groups: { JavaScript: { raw: 9, gzip } }, files: {} });
		const measured = {
			...MEASUREMENT,
			timings: [time],
			built: { base: sized(1_204_000), head: sized(1_196_000) },
		};

		assert.match(describeMeasurement(measured), /Time 17\.4 ms → 16\.6 ms .*built files 1\.204 MB → 1\.196 MB/);
		assert.match(renderPerformance(PULL, 'x', measured), /<h2>Size[\s\S]*1\.196 MB[\s\S]*1\.204 MB/);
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
	const html = renderPerformance(PULL, 'Adds a parser.', MEASUREMENT);

	it('can be published', () => assert.deepEqual(pageProblems(html), []));

	it('opens with what was found, then says why it could change', () => {
		assert.match(
			html,
			/<p>4 figures: 1 better, 2 worse, 1 with no clear difference\.<\/p>\n<p class="muted">Adds a parser\.</,
		);
	});

	it('sums up each measurement in a card, now and before, ahead of every chart', () => {
		const [summary] = html.slice(html.indexOf('<div class="summary"')).split('Every run:');

		assert.match(
			summary,
			/<h2>Start<\/h2>.*<p class="muted">Time<\/p><div class="row"><strong>55\u00a0ms<\/strong><span class="muted">was 110\u00a0ms<\/span><span class="chip chip--better"><span class="sign" aria-hidden="true">▼<\/span>40% to 58% less</,
		);
		assert.match(
			summary,
			/<h2>The page .*JavaScript memory<\/p><div class="row"><strong>5\.1\u00a0kB to 5\.3\u00a0kB<\/strong><span class="muted">was 5\.0\u00a0kB to 5\.2\u00a0kB<\/span><span class="chip chip--fact">no clear difference</,
		);
		assert.match(summary, /<h2>Size, compressed<\/h2>/);
		assert.doesNotMatch(summary, /class="track"/);
	});

	it('gives a card with many figures the whole width, so that a short card beside it is not stretched', () => {
		const figures = (count) =>
			Array.from({ length: count }, (_, index) => ({ ...MEASUREMENT.timings[0], name: `Figure ${index}` }));
		const draw = (count) => renderPerformance(PULL, 'x', { ...MEASUREMENT, timings: figures(count) });

		assert.match(draw(4), /<section class="card stat stat--wide"><details class="part" open><summary><h2>Start</);
		assert.match(draw(3), /<section class="card stat"><details class="part" open><summary><h2>Start</);
	});

	it('says on each card who took its figures, and marks time that passes only in a simulation', () => {
		const opens = {
			...MEASUREMENT.timings[0],
			group: 'A day',
			name: 'First house opens',
			unit: 'simulated ms',
			isOwn: true,
		};
		const whole = { ...MEASUREMENT.timings[0], group: 'A day', name: 'Whole run', around: true };
		const draw = (more) => renderPerformance(PULL, 'x', { ...MEASUREMENT, timings: [opens, whole], ...more });
		const methods = [
			{ kind: 'command', name: 'A day', target: 'node bench/day.mjs', calls: 'x', input: 'x', perRun: 'x' },
		].map((method) => ({ ...method, leavesOut: 'x', inputFiles: [], output: null, runs: { base: 3, head: 3 } }));
		const [card] = draw({ methods }).split('Every run:');
		const added = [{ path: 'bench/day.mjs', text: 'x' }];

		assert.match(html, /Measured from outside, while the code ran\./);
		assert.match(
			card,
			/First house opens <span class="chip chip--made"><span class="sign" aria-hidden="true">✎<\/span>Simulated time<\/span>/,
		);
		assert.match(card, /Printed by the project's own command\./);
		assert.doesNotMatch(card, /Whole run/);
		assert.match(
			draw({ methods, added }),
			/Printed by a benchmark written for this comparison, whose source is at the end of the page/,
		);
		assert.match(
			describeMeasurement({ ...MEASUREMENT, timings: [opens] }),
			/First house opens \(simulated time\) 110/,
		);
		assert.match(
			draw({ timings: [opens, { ...opens, name: 'Size of `a.csv`', isOwn: undefined }] }),
			/First house opens: printed by .*\. Size of <code translate="no">a\.csv<\/code>: measured from outside\./,
		);
	});

	it('credits a benchmark that was added only to a command that runs it', () => {
		const printed = (target, path) => {
			const [card] = renderPerformance(PULL, 'x', {
				...MEASUREMENT,
				timings: MEASUREMENT.timings.map((figure) => ({ ...figure, isOwn: true })),
				methods: [
					{
						kind: 'command',
						name: 'Start',
						target,
						calls: 'x',
						input: 'x',
						perRun: 'x',
						leavesOut: 'x',
						inputFiles: [],
						output: null,
						runs: { base: 3, head: 3 },
					},
				],
				added: [{ path, text: 'x' }],
			}).split('Every run:');

			return card.includes('a benchmark written for this comparison');
		};

		assert.deepEqual(
			[
				['node bench/day.mjs', 'bench/day.mjs'],
				['cd app && node ./bench/day.mjs', 'app/bench/day.mjs'],
				['go test ./bench -bench .', 'bench/day_test.go'],
				['node scripts/bench-report.mjs', 'bench/day.mjs'],
				['npm run test', 'test/day.mjs'],
			].map(([target, path]) => printed(target, path)),
			[true, true, true, false, false],
		);
	});

	it('shows the totals, the change of each file, and how it was measured', () => {
		assert.match(
			html,
			/<strong>1\.6\u00a0kB<\/strong><span class="muted">was 1\.1\u00a0kB<\/span><span class="chip chip--worse"><span class="sign" aria-hidden="true">▲<\/span>45% larger</,
		);
		assert.match(html, /app-\*\.js<\/code> <span class="muted">\(2 files\)/);
		assert.match(html, /after <code translate="no">npm run build<\/code>/);
		assert.match(html, /Test system, Node.js 26/);
	});

	it('states a change in speed or memory only when the runs support it', () => {
		assert.match(
			html,
			/<h3>Time<\/h3><span class="chip chip--better"><span class="sign" aria-hidden="true">▼<\/span>40% to 58% less<.*<span>110\u00a0ms<\/span>.*<strong>55\u00a0ms</,
		);
		assert.match(
			html,
			/<h3>JavaScript memory<\/h3><span class="chip chip--fact">no clear difference<.*<span>5\.0\u00a0kB to 5\.2\u00a0kB<\/span>.*<strong>5\.1\u00a0kB to 5\.3\u00a0kB</,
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
		const page = renderPerformance(PULL, 'x', { ...MEASUREMENT, methods: [method] });
		const places = [
			'<h2>Start',
			'<h2>Size',
			'<h2>Every run: Start',
			'<h2>Built files by kind',
			'<h2>How this was made, and how to repeat it',
			'<summary>Commands to repeat it',
		].map((heading) => page.indexOf(heading));

		assert.deepEqual(pageProblems(page), []);
		assert.ok(
			places.every((at, index) => at > (places[index - 1] ?? 0)),
			places.join(),
		);
	});

	it('shows how both commits were built', () => {
		const app = { ...MEASUREMENT.app, build: 'go build' };
		const page = renderPerformance(PULL, 'x', { ...MEASUREMENT, built: null, app });

		assert.match(page, /Built with<\/dt><dd><code translate="no">go build<\/code>/);
	});

	it('explains only the colours that its charts use', () => {
		const legend = (timings) =>
			[
				...renderPerformance(PULL, 'x', {
					...MEASUREMENT,
					built: null,
					pageLoad: null,
					pageRuns: [],
					timings,
				}).matchAll(/<i class="key [^"]*"><\/i>([^<]*)</g),
			].map(([, text]) => text);

		assert.deepEqual(legend(MEASUREMENT.timings), ['Before', 'After, better']);
		assert.deepEqual(legend(MEASUREMENT.pageRuns), [
			'Before',
			'After, with no clear difference, or neither better nor worse',
		]);
	});

	it('fits a phone, with every figure whole', async () => {
		const browser = await openTestBrowser();

		try {
			const page = await browser.newPage({ viewport: { width: 320, height: 700 } });

			await mountAsGitHub(page, html);

			const [wide, cut] = await page.evaluate(() => [
				document.documentElement.scrollWidth - innerWidth,
				[...document.querySelectorAll('.runs>:is(span,strong)')].filter(
					(text) =>
						text.getBoundingClientRect().right > text.parentElement.getBoundingClientRect().right + 0.5,
				).length,
			]);
			const [label, track] = await Promise.all(
				['.runs>span', '.runs .track'].map((selector) => page.locator(selector).first().boundingBox()),
			);

			assert.deepEqual([wide <= 0, cut], [true, 0]);
			assert.ok(track.y >= label.y + label.height, 'the track is beside its label');
		} finally {
			await browser.close();
		}
	});

	it('draws both commits on one scale', () => {
		assert.match(html, /JavaScript, before: 1,000 bytes"><div class="bar bar--base" style="--w:66\.67%"/);
		assert.match(html, /JavaScript, after: 1,500 bytes"><div class="bar bar--head" style="--w:100\.00%"/);
	});

	it('says how many runs are behind the figures, and how many files a page downloads only when that changed', () => {
		const more = { ...MEASUREMENT.pageLoad, head: { ...side(6000, 1500), requests: 5 } };

		assert.match(textOf(html), /The line is the median of the 3 on each commit/);
		assert.match(html, /First load of <code translate="no">\/<\/code><\/p>/);
		assert.match(
			renderPerformance(PULL, 'x', { ...MEASUREMENT, pageLoad: more }),
			/First load of <code translate="no">\/<\/code>, 5 files \(was 4\)/,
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
		const page = renderPerformance(PULL, 'x', { ...MEASUREMENT, timings: [queries] });

		assert.match(
			page,
			/<h3>Queries<\/h3><span class="chip chip--better"><span class="sign" aria-hidden="true">▼<\/span>.*<span>1,400<\/span>.*<strong>2</,
		);
		assert.ok(page.indexOf('<h2>Report') < page.indexOf('<h2>The page'));
		assert.ok(page.indexOf('<h2>The page') < page.indexOf('<h2>Size'));
	});

	it('leaves out what was not measured', () => {
		const sizes = renderPerformance(PULL, 'x', {
			...MEASUREMENT,
			built: null,
			pageRuns: [],
			timings: [],
			notes: ['Timing was skipped.'],
		});

		assert.match(sizes, /First load by kind/);
		assert.doesNotMatch(sizes, /Every run as a table/);
		assert.match(sizes, /Timing was skipped\./);
	});
});

describe('what stands on the page', () => {
	it('can be seen by everyone, in both themes, in any look, and in every state of its controls', () =>
		assertClear(renderPerformance(PULL, 'Adds a parser.', MEASUREMENT)));
});
