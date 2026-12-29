import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { describe, it } from 'node:test';
import { RUNTIME_SOURCE, runtimeDir } from './runtime.mjs';

describe('runtimeDir', () => {
	it('is named for the lockfile, so that another version of any package is installed beside it', () => {
		const lock = readFileSync(join(RUNTIME_SOURCE, 'package-lock.json'));
		const sum = createHash('sha256').update(lock).digest('hex');

		assert.equal(basename(runtimeDir()), `runtime-${sum.slice(0, 12)}`);
	});
});
