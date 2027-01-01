import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ARCHITECTURE, CHANGE, GOOD, problemsOf } from '../../../test-support/forms.mjs';
import { ARTIFACTS } from '../validate-data.mjs';

const [BEHAVIOUR] = CHANGE.behaviours;

const problemsWith = (changes) => problemsOf({ change: { ...CHANGE, ...changes } });
const problemsOfBehaviour = (changes) => problemsWith({ behaviours: [{ ...BEHAVIOUR, ...changes }] });

describe('the change form', () => {
	it('takes up to five behaviours', async () => {
		const many = (count) => Array.from({ length: count }, (_, index) => ({ ...BEHAVIOUR, id: `b${index}` }));
		const covering = (behaviours) =>
			problemsOf({
				...Object.fromEntries(
					Object.keys(GOOD)
						.filter((name) => ARTIFACTS.includes(name))
						.map((name) => [name, { skip: 'x' }]),
				),
				change: { ...CHANGE, behaviours },
			});

		assert.deepEqual(await covering(many(5)), []);
		assert.deepEqual(await covering(many(6)), ['change.behaviours: has 6 items, and 1 to 5 are allowed']);
		assert.deepEqual(await covering([]), ['change.behaviours: has 0 items, and 1 to 5 are allowed']);
	});

	for (const [what, changes, expected] of [
		['no situation', { situation: '' }, 'situation: needs text'],
		[
			'a file that the pull request leaves alone',
			{ files: ['src/other.ts'] },
			'files[0]: "src/other.ts" is not a file that the pull request changes',
		],
		['no file', { files: [] }, 'files: has 0 items, and 1 to 8 are allowed'],
		[
			'a misspelled field',
			{ where: 'x' },
			'where: is not a known field; the fields are id, situation, before, after, files',
		],
	]) {
		it(`refuses a behaviour with ${what}`, async () => {
			assert.deepEqual(await problemsOfBehaviour(changes), [`change.behaviours[0].${expected}`]);
		});
	}

	it('refuses a behaviour in which nothing is different', async () => {
		const problems = await problemsOfBehaviour({ before: 'The menu opens.', after: ' the menu  opens. ' });

		assert.equal(problems.length, 1);
		assert.match(problems[0], /^change\.behaviours\[0\]\.after: says the same as `before`/);
	});

	it('refuses two behaviours of one name', async () => {
		assert.deepEqual(await problemsWith({ behaviours: [BEHAVIOUR, BEHAVIOUR] }), [
			`change.behaviours[1].id: "${BEHAVIOUR.id}" is used twice`,
		]);
	});

	it('refuses a sentence in place of the name of a public change', async () => {
		assert.match(
			(await problemsWith({ publicChanges: ['`npm run eject` is removed'] })).join('\n'),
			/change\.publicChanges\[0\]: must be only the name as the code spells it/,
		);
	});

	it('refuses data without it', async () => {
		assert.match((await problemsOf({ change: undefined })).join('\n'), /^change: is missing; say first what/m);
		assert.match((await problemsOf({ change: 'A fix.' })).join('\n'), /^change: is missing; say first what/m);
	});
});

describe('checkCovers', () => {
	it('refuses an artifact that names no behaviour, or one that the change does not have', async () => {
		const problemsCovering = (covers) => problemsOf({ architecture: { ...ARCHITECTURE, covers } });

		assert.match((await problemsCovering(undefined))[0], /^architecture\.covers: is missing: name the behaviours/);
		assert.deepEqual(await problemsCovering([]), ['architecture.covers: has 0 items, and 1 to 5 are allowed']);
		assert.deepEqual(await problemsCovering(['speed']), [
			`architecture.covers[0]: "speed" is not the id of a behaviour in \`change\`; the ids are ${BEHAVIOUR.id}`,
		]);
	});
});
