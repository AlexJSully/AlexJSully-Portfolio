import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { commitsOf } from '../../../test-support/commits.mjs';
import { unknownNames } from './names.mjs';

const PLACES = {
	files: [{ path: 'src/menu/open.ts' }],
	commits: commitsOf({ 'head:src/menu/open.ts': 'open', 'base:old.py': 'def close_menu():' }),
};
const TEXT = 'const limit = retry.max(3);';

const unknownIn = (text, held = {}) => unknownNames(text, { text: TEXT, ...held }, PLACES);

describe('unknownNames', () => {
	it('knows what the lines hold, as a whole or name by name, and the words of a language', async () => {
		assert.deepEqual(await unknownIn('`limit`, `retry.max(3)`, `max()`, `retry limit`, `true` and `null`'), []);
	});

	it('returns what they do not hold, once', async () => {
		assert.deepEqual(await unknownIn('`limits` and `retry.most`, then `limits`'), ['limits', 'retry.most']);
	});

	it('knows the files and folders of either commit', async () => {
		assert.deepEqual(await unknownIn('`src/menu/open.ts`, `src/menu/`, `src/menu` and `old.py`'), []);
		assert.deepEqual(await unknownIn('`src/menu/shut.ts`'), ['src/menu/shut.ts']);
	});

	it('returns a wrong value that stands beside a name which is there', async () => {
		const held = { text: 'const timeout = 5000;\nconst most = 10_000;\nconst mask = 0x1F;' };

		assert.deepEqual(await unknownIn('`timeout: 5000`, `most: 10_000` and `mask: 0x1F`', held), []);
		assert.deepEqual(await unknownIn('`timeout: 500` and `most: 10`', held), ['timeout: 500', 'most: 10']);
	});

	it('knows a folder in which the pull request changes nothing', async () => {
		const places = { files: [], commits: commitsOf({ 'base:lib/old/a.py': '', 'head:src/b.py': '' }) };

		assert.deepEqual(await unknownNames('`lib/old/`, `src/` and `src/new/`', { text: '' }, places), ['src/new/']);
	});

	it('asks for no file under a name that the lines hold', async () => {
		const asked = [];
		const commits = { ...PLACES.commits, getFile: async (_side, path) => asked.push(path) && null };

		assert.deepEqual(await unknownNames('`retry limit` and `retry.most`', { text: TEXT }, { ...PLACES, commits }), [
			'retry.most',
		]);
		assert.deepEqual([...new Set(asked)], ['retry.most']);
	});

	it('looks in both commits only where a name may be anywhere', async () => {
		assert.deepEqual(await unknownIn('`close_menu`'), ['close_menu']);
		assert.deepEqual(await unknownIn('`close_menu` and `shut_menu`', { isAnywhere: true }), ['shut_menu']);
	});

	it('finds a name without backticks that the rest of the file has', async () => {
		assert.deepEqual(await unknownIn('It calls retryLimit.', { whole: `${TEXT}\nretryLimit();` }), ['retryLimit']);
		assert.deepEqual(await unknownIn('It runs on JavaScript.'), []);
	});
});
