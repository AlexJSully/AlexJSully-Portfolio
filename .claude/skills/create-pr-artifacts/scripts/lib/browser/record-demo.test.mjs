import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { openTestBrowser } from '../../test-support/browser.mjs';
import { FAKE_SECRET, fakePrivateKey } from '../../test-support/fake-secret.mjs';
import { run } from '../core/processes/processes.mjs';
import { MAX_VIDEO_BYTES, drawFrames, recordCommand, replayTimes, toPublishedVideo } from './record-demo.mjs';

const NEVER = () => assert.fail('a small video is not made again');

let dir;

before(() => {
	dir = mkdtempSync(join(tmpdir(), 'demo-'));
});

after(() => rmSync(dir, { recursive: true, force: true }));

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

	it('hides the value of a secret variable that the command prints', async () => {
		const env = { ...process.env, DB_TOKEN: FAKE_SECRET };
		const command = `node -p "'with ' + process.env.DB_TOKEN"`;
		const { pieces, redacted } = await recordCommand(command, { cwd: dir, env, runDir: dir });

		assert.equal(pieces.map(({ text }) => text).join(''), 'with [REDACTED]\n');
		assert.deepEqual(redacted, ['a secret value']);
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
		const { text } = await record([...fakePrivateKey(), 'done'].map((line) => `console.log('${line}')`).join('; '));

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

describe('toPublishedVideo', () => {
	it('makes a WebM video again that is too large to publish, and refuses it when it still is', async () => {
		const webm = join(dir, 'large.webm');
		const write = (bytes) => writeFileSync(webm, Buffer.alloc(bytes));
		const shrink = async () => write(1000);

		write(MAX_VIDEO_BYTES);
		assert.equal((await toPublishedVideo(webm, dir, shrink)).file, webm);

		write(MAX_VIDEO_BYTES);
		await assert.rejects(
			toPublishedVideo(webm, dir, async () => {}),
			/the demo is 10000000 bytes, over the limit/,
		);
	});
});

describe('toPublishedVideo, when every MP4 is too large', () => {
	const path = process.env.PATH;

	// Stands in for `ffmpeg`, which would need minutes to write a video of this size.
	before(() => {
		const program = join(dir, 'ffmpeg');

		writeFileSync(
			program,
			`#!${process.execPath}
const file = process.argv.at(-1);
if (file === '-encoders') console.log('libx264');
else require('node:fs').writeFileSync(file, Buffer.alloc(${MAX_VIDEO_BYTES}));`,
		);
		chmodSync(program, 0o755);
		process.env.PATH = `${dir}${delimiter}${path}`;
	});

	after(() => {
		process.env.PATH = path;
	});

	it('keeps the WebM, and says that the MP4 was too large', async () => {
		const webm = join(dir, 'small.webm');

		writeFileSync(webm, 'x');
		assert.deepEqual(await toPublishedVideo(webm, dir, NEVER), { file: webm, note: 'its MP4 was over 10 MB' });
	});
});

describe('drawFrames and toPublishedVideo', () => {
	it('draws every frame it is asked for, and converts the video where `ffmpeg` can', async () => {
		const browser = await openTestBrowser();

		try {
			const page = await browser.newPage();
			const webm = join(dir, 'page.webm');

			await page.screencast.start({ path: webm, size: { width: 320, height: 200 } });
			await page.setContent('<body style="background:lime">');
			await page.waitForTimeout(500);
			await page.screencast.stop();

			const jpeg = await drawFrames(browser, webm, [0.1, 0.2]);
			const { file, note } = await toPublishedVideo(webm, dir, NEVER);

			const colours = await page.evaluate(
				async (source) => {
					const picture = await createImageBitmap(await (await fetch(source)).blob());
					const context = new OffscreenCanvas(picture.width, picture.height).getContext('2d');

					context.drawImage(picture, 0, 0);

					return [0.25, 0.75].map((part) => [
						...context.getImageData(picture.width * part, 200, 1, 1).data.slice(0, 3),
					]);
				},
				`data:image/jpeg;base64,${jpeg.toString('base64')}`,
			);
			const canConvert = (await run('ffmpeg', ['-hide_banner', '-encoders'])).stdout.includes('libx264');

			assert.ok(
				colours.every(([red, green, blue]) => green > 180 && red < 80 && blue < 80),
				JSON.stringify(colours),
			);
			assert.ok(statSync(file).size > 500);
			assert.deepEqual([file.endsWith('.mp4'), note === null], [canConvert, canConvert]);
		} finally {
			await browser.close();
		}
	});
});
