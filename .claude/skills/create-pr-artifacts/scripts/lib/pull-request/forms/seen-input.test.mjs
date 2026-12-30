import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findUnseen, givenPathsIn, isWithin, plainPath } from './seen-input.mjs';

describe('givenPathsIn', () => {
	for (const [command, paths] of [
		['mytool demo/run', ['demo/run']],
		['mytool build --run demo/run', ['demo/run']],
		['mytool build --run=./demo/run/', ['demo/run']],
		['node cli.js check demo/a.json', ['demo/a.json']],
		['npx mytool demo/a.json', ['demo/a.json']],
		['IN=demo/a.json mytool', ['demo/a.json']],
		['cat demo/a.json | mytool', ['demo/a.json']],
		['mytool < demo/a.json', ['demo/a.json']],
		['cd demo && mytool a.json', ['demo/a.json']],
		['make report', []],
		['mytool build', []],
		['npm run demo', []],
		['mytool /etc/hosts ../a.json ~/b.json', []],
		['mytool .', []],
	]) {
		it(`finds ${paths.join(' and ') || 'no path'} in \`${command}\``, () => {
			assert.deepEqual(
				givenPathsIn(command).filter((path) => path !== '<'),
				paths,
			);
		});
	}
});

describe('findUnseen', () => {
	const run = { kind: 'cli', command: 'mytool demo/run' };
	const input = (path) => ({ kind: 'input', path });
	const isMade = (path) => path === 'demo/run';

	it('names what was made off camera, until a scene before the command shows it or a part of it', () => {
		assert.equal(findUnseen([run], 0, isMade), 'demo/run');
		assert.equal(findUnseen([input('demo/other'), run], 1, isMade), 'demo/run');
		assert.equal(findUnseen([run, input('demo/run')], 0, isMade), 'demo/run');

		for (const path of ['demo/run', './demo/run/', 'demo/run/out', 'demo']) {
			assert.equal(findUnseen([input(path), run], 1, isMade), undefined, path);
		}
	});

	it('finds nothing in a scene without a command, or in one that reads what the project has', () => {
		assert.equal(findUnseen([input('demo/run')], 0, isMade), undefined);
		assert.equal(findUnseen([{ kind: 'cli' }], 0, isMade), undefined);
		assert.equal(findUnseen([{ kind: 'cli', command: 'mytool src/a.json' }], 0, isMade), undefined);
	});
});

describe('isWithin', () => {
	it('takes a folder and what is in it, and no folder that only starts alike', () => {
		assert.deepEqual(
			['demo', 'demo/a', 'demos/a'].map((path) => isWithin(path, 'demo')),
			[true, true, false],
		);
	});
});

describe('plainPath', () => {
	it('writes the same place in one way', () => {
		assert.deepEqual(['./demo/run/', 'demo//run', '.', './'].map(plainPath), ['demo/run', 'demo/run', '.', '.']);
	});
});
