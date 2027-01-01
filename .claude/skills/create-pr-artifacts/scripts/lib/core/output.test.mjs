import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { MAX_OUTPUT, fitOutput } from './output.mjs';

const dir = mkdtempSync(join(tmpdir(), 'output-'));

mkdirSync(join(dir, 'logs'));
after(() => rmSync(dir, { recursive: true, force: true }));

describe('fitOutput', () => {
	it('leaves a short text as it is', () => {
		assert.equal(fitOutput('one\ntwo', dir), 'one\ntwo');
	});

	it('cuts a long one after a whole line, in bytes, keeps its last line, and keeps all of it in a file', () => {
		const text = Array.from({ length: 1000 }, (_, index) => `line ${index} é à ü ö`).join('\n') + '\nthe rules';
		const shown = fitOutput(text, dir);
		const [, count] = /\[cut after line (\d+); the rest is in .*output\.txt\]\nthe rules$/.exec(shown);

		assert.ok(Buffer.byteLength(shown) <= MAX_OUTPUT);
		assert.equal(shown.split('\n')[count - 1], text.split('\n')[count - 1]);
		assert.equal(readFileSync(join(dir, 'logs', 'output.txt'), 'utf8'), text);
	});

	it('says that a text without a run is cut, and cuts one that is a single line', () => {
		const shown = fitOutput('x'.repeat(50_000));

		assert.match(shown, /\[cut, because it is too long to print\]$/);
		assert.ok(shown.length > MAX_OUTPUT / 2 && shown.length <= MAX_OUTPUT);
	});
});
