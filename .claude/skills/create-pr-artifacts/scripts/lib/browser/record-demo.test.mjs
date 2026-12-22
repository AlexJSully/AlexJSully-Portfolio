import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { serveFolder } from '../project/workspace.mjs';
import { openBrowser } from './browser.mjs';
import {
	PANE,
	joinRecordings,
	recordCommand,
	recordPage,
	replayTerminals,
	replayTimes,
	toPublishedVideo,
} from './record-demo.mjs';

/** The first bytes of every WebM file. */
const WEBM = [0x1a, 0x45, 0xdf, 0xa3];

let dir;

before(() => {
	dir = mkdtempSync(join(tmpdir(), 'demo-'));
});

after(() => rmSync(dir, { recursive: true, force: true }));

/** Returns the first four bytes of a file. */
function signature(file) {
	return [...readFileSync(file).subarray(0, 4)];
}

describe('recordCommand', () => {
	it('records real output without private values, colours or the run folder', async () => {
		const code = `console.log('\\u001b[32mok\\u001b[0m ' + process.cwd() + ' by jo@company.io')`;
		const recording = await recordCommand(`node -e "${code}"`, { cwd: dir, env: process.env, runDir: dir });
		const text = recording.pieces.map((piece) => piece.text).join('');

		assert.equal(recording.status, 0);
		assert.match(text, /^ok \S* ?by \[REDACTED\]/);
		assert.ok(!text.includes(basename(dir)));
		assert.deepEqual(recording.redacted, ['an email address']);
	});
});

describe('recordCommand, with a value printed in pieces', () => {
	const record = (code) =>
		recordCommand(`node -e "${code}"`, { cwd: dir, env: process.env, runDir: dir }).then(
			({ pieces, redacted }) => ({
				text: pieces.map((piece) => piece.text).join(''),
				redacted,
			}),
		);

	it('cleans a line that arrives in two parts', async () => {
		const { text, redacted } = await record(
			"process.stdout.write('by jo@comp'); setTimeout(() => console.log('any.io'), 200)",
		);

		assert.deepEqual([text, redacted], ['by [REDACTED]\n', ['an email address']]);
	});

	it('cleans a value that spans several lines', async () => {
		const key = (word) => `console.log('-----' + '${word} PRIVATE KEY-----')`;
		const { text } = await record(`${key('BEGIN')}; console.log('MIIabc'); ${key('END')}; console.log('done')`);

		assert.equal(text, '[REDACTED]\ndone\n');
	});
});

describe('replayTimes', () => {
	it('keeps short pauses and shortens long ones', () => {
		const { timeline, shortened } = replayTimes([
			{ at: 200, text: 'a' },
			{ at: 9200, text: 'b' },
		]);

		assert.deepEqual(
			timeline.map(({ at }) => at),
			[200, 1200],
		);
		assert.equal(shortened, true);
		assert.equal(replayTimes([{ at: 900, text: 'a' }]).shortened, false);
	});

	it('speeds a long replay up evenly', () => {
		const pieces = [500, 1000, 2000].map((at) => ({ at, text: 'a' }));
		const { timeline, shortened } = replayTimes(pieces, 1000);

		assert.deepEqual(
			timeline.map(({ at }) => at),
			[250, 500, 1000],
		);
		assert.equal(shortened, true);
	});
});

describe('recordings', () => {
	let browser;

	before(async () => {
		browser = await openBrowser();
		assert.ok(browser, 'run `create-pr-artifacts.mjs setup --yes` before these tests');
	});

	after(() => browser?.close());

	it('records a page twice, joins the recordings, and converts them for publishing', async () => {
		writeFileSync(join(dir, 'index.html'), '<button onclick="document.body.style.background=\'gold\'">Go</button>');

		const site = await serveFolder(dir);
		const steps = [{ action: 'click', selector: 'button' }];

		try {
			const [base, head] = await Promise.all(
				['base', 'head'].map((side) => recordPage(browser, site.url, steps, join(dir, `${side}.webm`), PANE)),
			);

			assert.equal(head.steps[0].status, 'passed');
			assert.ok(head.seconds > 1 && head.seconds < 20, `${head.seconds} seconds`);
			assert.deepEqual(signature(base.file), WEBM);

			const joined = join(dir, 'joined.webm');
			const sides = [
				{ label: 'Base', file: base.file },
				{ label: 'Head', file: head.file },
			];
			const seconds = await joinRecordings(browser, 'Go', sides, joined);

			assert.ok(seconds > 2 && seconds < 20, `${seconds} seconds`);

			const { file, note } = await toPublishedVideo(joined, dir);

			assert.ok(statSync(file).size > 1000);
			assert.equal(file.endsWith('.mp4'), note === null);
		} finally {
			await site.stop();
		}
	});

	it('replays the terminal recordings of both sides', async () => {
		const recording = {
			command: 'tool --help',
			status: 0,
			pieces: [{ at: 10, text: 'Usage: tool <file>\n' }],
			redacted: [],
		};
		const file = join(dir, 'terminal.webm');
		const { seconds, shortened } = await replayTerminals(
			browser,
			'Help',
			['Before', 'After'].map((label) => ({ label, recording })),
			file,
		);

		assert.ok(seconds < 10);
		assert.equal(shortened, false);
		assert.deepEqual(signature(file), WEBM);
	});
});
