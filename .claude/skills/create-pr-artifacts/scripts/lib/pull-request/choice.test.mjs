import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readChoice } from './choice.mjs';
import { ARTIFACTS } from './validate-data.mjs';

describe('readChoice', () => {
	it('leaves every artifact to the pull request when the user said nothing', () => {
		assert.deepEqual(readChoice({}), { asked: [], ruledOut: [] });
	});

	it('takes an artifact as asked for, ruled out, or the only one', () => {
		assert.deepEqual(readChoice({ with: 'demo' }), { asked: ['demo'], ruledOut: [] });
		assert.deepEqual(readChoice({ without: 'demo' }), { asked: [], ruledOut: ['demo'] });
		assert.deepEqual(readChoice({ only: 'demo' }), {
			asked: ['demo'],
			ruledOut: ARTIFACTS.filter((name) => name !== 'demo'),
		});
	});

	it('reads several names, with or without spaces', () => {
		assert.deepEqual(readChoice({ with: 'demo, performance', without: 'code-tour' }), {
			asked: ['demo', 'performance'],
			ruledOut: ['code-tour'],
		});
	});

	for (const [what, options, message] of [
		[
			'a name that is no artifact',
			{ with: 'video' },
			/--with does not know video\. The artifacts are visual-diff, /,
		],
		['a name in both lists', { with: 'demo', without: 'demo' }, /demo is in both/],
		['`only` beside another list', { only: 'demo', without: 'performance' }, /--only rules out every other/],
	]) {
		it(`refuses ${what}`, () =>
			assert.throws(
				() => readChoice(options),
				(error) => error.exitCode === 2 && message.test(error.message),
			));
	}
});
