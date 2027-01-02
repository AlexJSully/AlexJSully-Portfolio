import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { EXIT } from './cli-error.mjs';
import { readDataFile } from './data-file.mjs';

const folders = [];

afterEach(() => folders.splice(0).forEach((folder) => rmSync(folder, { recursive: true, force: true })));

/** Returns what is read from a run that holds a main file and the file of some artifacts, each as text or as data. */
function read(main, parts = {}) {
	const dir = mkdtempSync(join(tmpdir(), 'data-file-'));
	const textOf = (value) => (typeof value === 'string' ? value : JSON.stringify(value));

	folders.push(dir);
	mkdirSync(join(dir, 'data'));

	if (main !== null) {
		writeFileSync(join(dir, 'data.json'), textOf(main));
	}

	for (const [name, part] of Object.entries(parts)) {
		writeFileSync(join(dir, 'data', name), textOf(part));
	}

	return readDataFile({ dir });
}

const CHANGE = { change: { purpose: 'x' }, sources: { a: { file: 'a.ts', quote: 'one' } } };

describe('readDataFile', () => {
	it('reads one file that holds everything, and returns its own text', () => {
		const { text, data, place } = read(CHANGE);

		assert.deepEqual(data, CHANGE);
		assert.equal(text, JSON.stringify(CHANGE));
		assert.match(place, /data\.json$/);
	});

	it('joins the file of each artifact under its name, with its sources and terms beside those of the others', () => {
		const { data, place } = read(
			{ ...CHANGE, terms: [{ term: 'queue' }] },
			{
				'demo.json': {
					title: 'Shop',
					sources: { b: { file: 'b.ts', quote: 'two' } },
					terms: [{ term: 'cart' }],
				},
				'network.json': { skip: 'No call changes.' },
				'notes.txt': 'not data',
			},
		);

		assert.deepEqual(data, {
			change: CHANGE.change,
			sources: { ...CHANGE.sources, b: { file: 'b.ts', quote: 'two' } },
			terms: [{ term: 'queue' }, { term: 'cart' }],
			demo: { title: 'Shop' },
			network: { skip: 'No call changes.' },
		});
		assert.match(place, /data\.json and the files in .*data$/);
	});

	it('returns another text once the file of an artifact changes', () => {
		assert.notEqual(
			read(CHANGE, { 'demo.json': { title: 'a' } }).text,
			read(CHANGE, { 'demo.json': { title: 'b' } }).text,
		);
	});

	it('takes the same source or term from two files, and refuses two that differ under one name', () => {
		const part = { title: 'x', sources: CHANGE.sources };

		assert.deepEqual(read(CHANGE, { 'demo.json': part }).data.sources, CHANGE.sources);
		assert.throws(() => read(CHANGE, { 'demo.json': { sources: { a: { file: 'a.ts', quote: 'other' } } } }), {
			exitCode: EXIT.invalidData,
			message: /data\/demo\.json: `sources` describes "a" in another way than .*data\.json/,
		});
		assert.deepEqual(
			read({ ...CHANGE, terms: [{ term: 'queue' }] }, { 'demo.json': { terms: [{ term: 'queue' }] } }).data.terms,
			[{ term: 'queue' }],
		);
	});

	it('refuses an artifact that stands in both places', () => {
		assert.throws(() => read({ ...CHANGE, demo: {} }, { 'demo.json': {} }), {
			exitCode: EXIT.invalidData,
			message: /demo is both in .*data\.json and in .*demo\.json; keep one/,
		});
	});

	it('names the file that is missing, is not JSON, or holds no object', () => {
		assert.throws(() => read(null), { exitCode: EXIT.usage, message: /Write .*data\.json first/ });
		assert.throws(() => read('{'), { exitCode: EXIT.invalidData, message: /data\.json is not valid JSON/ });
		assert.throws(() => read(CHANGE, { 'demo.json': '{' }), { message: /demo\.json is not valid JSON/ });
		assert.throws(() => read(CHANGE, { 'demo.json': '[]' }), { message: /demo\.json must hold one JSON object/ });
		assert.throws(() => read(CHANGE, { 'demo.json': { terms: 'x' } }), {
			message: /demo\.json: `terms` must be a list/,
		});
	});
});
