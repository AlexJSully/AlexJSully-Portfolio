import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { INPUT, SHOWS, STATE, USED, demoOf, problemsOf } from '../../../test-support/forms.mjs';

const RUN = { kind: 'cli', command: 'mytool check demo/guide', shows: SHOWS };
const PAGE = { kind: 'ui', path: '/', steps: STATE.steps, shows: SHOWS };

/** Returns the problems of a demo without a reason for showing no input. */
const problemsWith = (scenes, more = {}) =>
	problemsOf({ demo: { ...demoOf(...scenes).demo, noInput: undefined, ...more } });

/** Fails unless exactly one problem is found, and it matches. */
async function assertOnly(problems, expected) {
	const found = await problems;

	assert.equal(found.length, 1, found.join('\n') || 'no problem was found');
	assert.match(found[0], expected);
}

describe('checkInputs', () => {
	it('refuses a command before a viewer has seen its input, unless it says why there is none', async () => {
		const result = { kind: 'file', file: 'a.html', steps: USED, shows: SHOWS };
		const refused = /^demo\.scenes\[\d\]: runs a command before a viewer has seen what it works on/;

		await assertOnly(problemsWith([RUN]), refused);
		await assertOnly(problemsWith([RUN, result]), refused);
		await assertOnly(problemsWith([RUN, PAGE]), refused);
		await assertOnly(problemsWith([{ kind: 'text', text: '/check' }, RUN]), /^demo\.scenes\[1\]: runs a command/);
		assert.deepEqual(await problemsWith([INPUT, RUN]), []);
		assert.deepEqual(await problemsWith([INPUT, RUN, result]), []);
		assert.deepEqual(await problemsWith([PAGE, RUN]), []);
		assert.deepEqual(await problemsWith([RUN], { noInput: 'The command reads no data.' }), []);
		assert.deepEqual(await problemsWith([PAGE]), []);
		await assertOnly(problemsWith([RUN], { noInput: '' }), /^demo\.noInput: needs text/);
		await assertOnly(problemsWith([INPUT, RUN], { noInput: 'x' }), /^demo\.noInput: .*leave it out/);
	});

	it('refuses input that nothing uses afterwards', async () => {
		const other = { ...RUN, command: 'mytool check demo/other' };

		await assertOnly(problemsWith([INPUT, other]), /scenes\[0\]\.path: is used by no later scene\. Name `guide`/);
		await assertOnly(problemsWith([PAGE, INPUT]), /scenes\[1\]\.path: is used by no later scene/);
		assert.deepEqual(await problemsWith([INPUT, PAGE]), []);
		assert.deepEqual(await problemsWith([INPUT, other], { env: { GUIDES: './demo/guide' } }), []);
	});

	it('refuses a command that reads what the agent made, unless an earlier scene shows it', async () => {
		const files = [{ path: 'demo/guide/a.json', text: '{}' }];
		const refused =
			/^demo\.scenes\[0\]\.command: reads demo\/guide, which was made off camera, so no viewer knows what it is/;

		for (const more of [{}, { noInput: 'It reads no data.' }]) {
			const found = await problemsWith([RUN], { files, ...more });

			assert.ok(
				found.some((problem) => refused.test(problem)),
				found.join('\n') || 'no problem was found',
			);
		}

		assert.deepEqual(await problemsWith([INPUT, RUN], { files }), []);
		await assertOnly(
			problemsWith([INPUT, RUN, { ...RUN, command: 'mytool check demo/other.json' }], {
				files: [...files, { path: 'demo/other.json', text: '{}' }],
			}),
			/^demo\.scenes\[2\]\.command: reads demo\/other\.json, which was made off camera/,
		);
	});

	it('refuses the published demo in which a run folder came from nowhere', async () => {
		const build = 'node skills/create-pages/scripts/create-pages.mjs build --run demo/run';
		const found = await problemsWith(
			[
				{ kind: 'cli', title: 'Build the pages of a pull request', command: build, shows: SHOWS },
				{ kind: 'file', title: 'See the calls', file: 'demo/run/out/a.html', steps: USED, shows: SHOWS },
			],
			{
				files: [
					{ path: 'demo/shop.json', text: '{}' },
					{ path: 'demo/service.cjs', text: `exports.setUp = () => write('demo/run');` },
				],
				prepare: [`node -e "require('./demo/service.cjs').setUp()"`],
				env: { NODE_OPTIONS: '--require ./demo/service.cjs' },
			},
		);

		assert.match(found.join('\n'), /^demo\.scenes\[0\]: runs a command before a viewer has seen/m);
	});

	it('finds the use of input that only a stand-in serves, such as a bucket', async () => {
		const files = [
			{ path: 'demo/guide/a.json', text: '{}' },
			{ path: 'demo/bucket.cjs', text: `serve('demo/guide')` },
		];
		const env = { NODE_OPTIONS: '--require ./demo/bucket.cjs' };

		assert.deepEqual(await problemsWith([INPUT, { ...RUN, command: 'mytool s3://x' }], { files, env }), []);
	});

	it('refuses a folder that holds a program of the demo as input', async () => {
		const files = [{ path: 'demo/guide/service.cjs', text: 'x' }];
		const holds = /scenes\[0\]\.path: holds demo\/guide\/service\.cjs, which the demo runs or loads/;

		await assertOnly(
			problemsWith([INPUT, RUN], { files, env: { NODE_OPTIONS: '--require ./demo/guide/service.cjs' } }),
			holds,
		);
		await assertOnly(problemsWith([INPUT, RUN], { files, prepare: ['node demo/guide/service.cjs'] }), holds);
	});

	it('takes code as input of a program that only reads it', async () => {
		const files = [{ path: 'demo/guide/a.js', text: 'x' }];

		assert.deepEqual(await problemsWith([INPUT, RUN], { files }), []);
	});

	it('checks the paths and the line of each file that it opens', async () => {
		const [opened] = INPUT.open;

		for (const [change, expected] of [
			[{ path: '../guide' }, /scenes\[0\]\.path: must be a folder or a tar archive inside/],
			[{ path: '.' }, /scenes\[0\]\.path: must be a folder or a tar archive inside/],
			[{ open: [] }, /scenes\[0\]\.open: has 0 items, and 1 to 3/],
			[{ open: [{ ...opened, file: '../a.json' }] }, /open\[0\]\.file: must be a path inside the scene's/],
			[{ open: [{ file: 'a.json' }] }, /open\[0\]\.look: needs text/],
			[{ open: [{ ...opened, look: 'a\nb' }] }, /open\[0\]\.look: must be text from one line/],
			[{ shows: SHOWS }, /scenes\[0\]\.shows: is not a known field/],
		]) {
			const found = await problemsWith([{ ...INPUT, ...change }, PAGE]);

			assert.ok(
				found.some((problem) => expected.test(problem)),
				found.join('\n'),
			);
		}
	});
});
