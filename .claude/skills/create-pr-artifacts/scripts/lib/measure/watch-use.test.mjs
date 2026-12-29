import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { openTestBrowser, serve } from '../../test-support/browser.mjs';
import { openPage } from '../browser/browser.mjs';
import { VIEWPORTS, followSteps, visit } from '../browser/capture.mjs';
import { describeFrames, layoutShift, longestAnswer, playFrames, shortenTrace, watchUse } from './watch-use.mjs';

/** Returns a page that is busy for `frame` ms in each frame and for `click` ms after a click, and may move its text. */
const page = ({ frame = 0, click = 0, moves = false }) => `<!doctype html><button>Play</button><p>Score</p><script>
	const work = (ms) => { for (const end = performance.now() + ms; performance.now() < end;); };
	const next = () => { work(${frame}); requestAnimationFrame(next); };
	next();
	document.querySelector('button').onclick = () => work(${click});
	${moves ? "setTimeout(() => document.querySelector('p').style.marginTop = '300px', 100);" : ''}
</script>`;

const SITES = {
	base: page({ frame: 2 }),
	heavy: page({ frame: 8 }),
	slow: page({ frame: 40, click: 150 }),
	moving: page({ frame: 2, moves: true }),
	other: '<!doctype html><a href="/base/">Next</a>',
};
const STEPS = [
	{ action: 'click', selector: 'button' },
	{ action: 'wait', value: '1200' },
];

let browser;
let server;

before(async () => {
	browser = await openTestBrowser();
	server = await serve((request, response) => {
		response.setHeader('content-type', 'text/html');
		response.end(SITES[request.url.split('/')[1]] ?? '');
	});
});

after(() => Promise.all([browser?.close(), server?.stop()]));

/** Uses one of the sites, and returns what `measure` makes of it. */
async function used(name, measure, steps = STEPS) {
	const { page, close } = await openPage(browser, { viewport: VIEWPORTS.desktop });

	try {
		const devtools = await page.context().newCDPSession(page);
		const read = async (figure) => {
			const { metrics } = await devtools.send('Performance.getMetrics');

			return metrics.find(({ name: known }) => known === figure).value;
		};

		await devtools.send('Performance.enable');
		await watchUse(page, { frames: true });
		await visit(page, `${server.url}/${name}/`);

		return await measure(page, () => followSteps(page, steps), read);
	} finally {
		await close();
	}
}

const framesOf = (name, steps) => used(name, (page, use, read) => playFrames(page, read, use), steps);

describe('playFrames', () => {
	it('shows more work per frame where the frame rate is the same, and a lower rate where it is not', async () => {
		const [light, heavy, slow] = [await framesOf('base'), await framesOf('heavy'), await framesOf('slow')];

		assert.ok(heavy.frameWork > light.frameWork + 3, JSON.stringify({ light, heavy }));
		assert.ok(light.frameRate > slow.frameRate + 15, JSON.stringify({ light, slow }));
		assert.ok(slow.slowestFrames >= 40);
		assert.ok(light.playMemory > 0);

		const { slowestFrames, playMemory } = slow.traces;

		assert.ok(slowestFrames.every(([time, took]) => time > 0 && took >= 16));
		assert.ok(Math.max(...slowestFrames.map(([, took]) => took)) >= 40);
		assert.ok(playMemory.length > 3 && playMemory.every(([, bytes]) => bytes > 0));
	});

	it('refuses to count over too short a time, or over two pages', async () => {
		await assert.rejects(framesOf('base', STEPS.slice(0, 1)), /too short to count frames/);
		await assert.rejects(
			framesOf('other', [{ action: 'click', selector: 'a' }, ...STEPS]),
			/the steps open another page/,
		);
	});
});

describe('longestAnswer', () => {
	const answerOf = (name, steps) =>
		used(
			name,
			async (page, use) => {
				await use();

				return longestAnswer(page);
			},
			steps,
		);

	it('includes the work that an action starts', async () => {
		const [fast, slow] = [await answerOf('base'), await answerOf('slow')];

		assert.ok(slow > fast + 80 && slow >= 150, `${fast} and ${slow}`);
	});

	it('refuses steps without an action', () =>
		assert.rejects(answerOf('base', STEPS.slice(1)), /no step clicked, typed or pressed/));
});

describe('layoutShift', () => {
	it('scores parts that move by themselves', async () => {
		assert.equal(await used('base', layoutShift), 0);
		assert.ok((await used('moving', layoutShift)) > 0);
	});
});

describe('shortenTrace', () => {
	it('keeps at most 200 points, and the largest of each stretch', () => {
		const points = Array.from({ length: 1000 }, (_, index) => [index * 16.666, index === 503 ? 90 : 16.666]);
		const short = shortenTrace(points);

		assert.equal(short.length, 200);
		assert.deepEqual(short[100], [8383, 90]);
		assert.deepEqual(short[0], [0, 16.7]);
		assert.deepEqual(shortenTrace([]), []);
	});
});

describe('describeFrames', () => {
	it('gives the rate and the time of the slowest frame in a hundred', () => {
		const times = Array.from({ length: 101 }, (_, index) => index * 10 + (index > 50 ? 90 : 0));

		assert.deepEqual(describeFrames(times), { rate: 100_000 / 1090, slowest: 10, count: 100 });
		assert.equal(describeFrames(times.slice(0, 100).concat(1080 + 90)).slowest, 90);
	});
});
