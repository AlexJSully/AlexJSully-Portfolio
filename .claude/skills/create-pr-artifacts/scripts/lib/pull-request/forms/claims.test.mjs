import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findClaim, numbersIn, numbersInCode } from './claims.mjs';

const file = (path, ...lines) => ({ path, patch: ['@@ -70,2 +77,3 @@', ...lines].join('\n') });
const wordsOf = (text, known) => findClaim(text, known)?.words ?? null;

describe('findClaim', () => {
	it('refuses a comparison, whatever the code holds', () => {
		const known = numbersInCode([file('src/a.ts', '+const A = [3, 40, 67];')]);

		for (const [text, words] of [
			['Starts 3 times faster.', '3 times faster'],
			['A 3x faster start.', '3x faster'],
			['The page is 67% lower in weight.', '67% lower'],
			['Runs twice as fast.', 'twice as fast'],
			['Takes half the time.', 'half the time'],
			['Cuts the work by about 40 percent.', 'by about 40 percent'],
			['Asks three times less.', 'three times less'],
			['Asks three times as often.', 'three times as often'],
			['A 3x speedup.', '3x speedup'],
		]) {
			assert.deepEqual(findClaim(text, known), { words, isCompared: true }, text);
		}
	});

	it('refuses an amount that nothing in the code sets', () => {
		for (const [text, words] of [
			['Answers in 150 ms.', '150 ms'],
			['Answers in 1.5 seconds.', '1.5 seconds'],
			['Answers in 2s.', '2s'],
			['Takes 5-10 ms.', '10 ms'],
			['Loads 1,200 kB.', '1,200 kB'],
			['Serves 200 requests per second.', '200 requests per second'],
			['Draws 58 fps.', '58 fps'],
			['Takes `150 ms`.', '150 ms'],
		]) {
			assert.deepEqual(findClaim(text), { words, isCompared: false }, text);
		}
	});

	it('takes an amount that the changed code sets, in the unit of either', () => {
		const known = numbersInCode([
			file(
				'src/wait.ts',
				'+const WAIT = 5_000;',
				'-const WAIT = 120000;',
				' const FADE = 0.4;',
				'+max = 10 * 1024',
			),
		]);

		for (const text of [
			'Waits 5 s.',
			'Waits 5 seconds.',
			'Waits 5000 ms.',
			'Waits 5,000 ms.',
			'Waited 2 minutes.',
		]) {
			assert.equal(wordsOf(text, known), null, text);
		}

		for (const text of ['Fades to 40%.', 'Takes a file of up to 10 kB.']) {
			assert.equal(wordsOf(text, known), null, text);
		}

		assert.equal(wordsOf('Waits 6 seconds.', known), '6 seconds');
	});

	it('takes numbers that measure nothing', () => {
		for (const text of [
			'Tries up to 3 times.',
			'Turns 503s into a second attempt.',
			'Version 2.5 of the format, from the 1990s.',
			'At 1280 x 800, with 3 more dishes.',
			'Called twice as the page opens.',
			'Keeps the first two as long as the menu is open.',
			'HTTP/1.1 200',
		]) {
			assert.equal(findClaim(text), null, text);
		}
	});
});

describe('numbersInCode', () => {
	it('reads the lines of code, and not the places of a patch or the numbers of a document', () => {
		const known = numbersInCode([
			file('src/a.ts', '+wait(150);'),
			file('README.md', '+Answers in 99 ms.'),
			file('package-lock.json', '+"version": "98.0.0"'),
			{ path: 'logo.png' },
		]);

		assert.equal(wordsOf('150 ms', known), null);

		for (const text of ['77 ms', '99 ms', '98 ms']) {
			assert.equal(wordsOf(text, known), text);
		}
	});
});

describe('numbersIn', () => {
	it('holds the numbers of a quote, and no other', () => {
		const known = numbersIn('const WAIT = 5_000; // 1.5 as long as FADE');

		assert.equal(findClaim('Waits 5 s.', known), null);
		assert.equal(findClaim('Waits 1.5 seconds.', known), null);
		assert.equal(findClaim('Waits 20 ms.', known).words, '20 ms');
	});
});
