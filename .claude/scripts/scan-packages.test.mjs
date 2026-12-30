// Tests for how `scan-packages.mjs` judges what npm answers. Run with `make -f .claude/Makefile test-scripts`.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { judge, judgeAll } from './scan-packages.mjs';

const ENTRY = { name: 'tool', version: '1.2.3', licence: 'MIT' };
const FOUND = { manifest: { version: '1.2.3', license: 'MIT' }, published: '2026-12-01T10:00:00.000Z' };
const NOW = new Date('2026-12-29T10:00:00.000Z');
const CLEAN = { metadata: { vulnerabilities: { total: 0 } }, vulnerabilities: {} };

describe('judge', () => {
	it('finds nothing wrong with a version that is old enough, runs nothing and has its licence', () => {
		assert.deepEqual(judge(ENTRY, FOUND, NOW), []);
	});

	it('names a script that runs on install, but not one that only its makers run', () => {
		const manifest = { ...FOUND.manifest, scripts: { postinstall: 'node a.js', test: 'x' } };

		assert.deepEqual(judge(ENTRY, { ...FOUND, manifest }, NOW), ['tool runs postinstall when it is installed']);
	});

	it('names a version of 13 days, and accepts one of 14', () => {
		const old = (day) => judge(ENTRY, { ...FOUND, published: `2026-12-${day}T09:00:00.000Z` }, NOW);

		assert.deepEqual(old(16), ['tool 1.2.3 is 13 days old, and 14 are the least']);
		assert.deepEqual(old(15), []);
	});

	it('names another version and another licence than those of the list', () => {
		const manifest = { version: '1.2.4', license: 'GPL-3.0' };

		assert.deepEqual(judge(ENTRY, { ...FOUND, manifest }, NOW), [
			'tool is 1.2.4, and the list says 1.2.3',
			'tool has the licence GPL-3.0, not MIT',
		]);
	});
});

describe('judgeAll', () => {
	it('names what has a wrong signature, none, or a known problem', () => {
		assert.deepEqual(judgeAll(2, { invalid: [], missing: [] }, CLEAN), []);
		assert.deepEqual(
			judgeAll(
				2,
				{ invalid: [{ name: 'tool' }], missing: [{ name: 'other' }] },
				{ metadata: { vulnerabilities: { total: 1 } }, vulnerabilities: { tool: {} } },
			),
			[
				'the signature of tool is not valid',
				'other has no signature',
				'tool has known problems; run npm audit there to read them',
			],
		);
	});

	it('is no clean scan when nothing was installed', () => {
		assert.deepEqual(judgeAll(0, {}, CLEAN), ['no package was installed, so none was scanned']);
	});
});
