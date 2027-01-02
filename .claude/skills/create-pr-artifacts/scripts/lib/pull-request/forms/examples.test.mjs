import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { commitsOf } from '../../../test-support/commits.mjs';
import { ARTIFACTS, checkData } from '../validate-data.mjs';
import { DATA_EXAMPLE, EXAMPLES, SHARED } from './examples.mjs';

const TOTAL = ['def total(order):', '    lines = sum(line["price"] for line in order["lines"])'];
const MAIN = ['', 'if __name__ == "__main__":', '    print(total(json.load(open(sys.argv[1]))))', ''];
const BALANCE = 'def balance(answer):\n    return answer["left"]\n';

/** The made-up project of the examples, on both commits. */
const COMMITS = commitsOf({
	'base:src/total.py': [...TOTAL, '    return lines', ...MAIN].join('\n'),
	'head:src/total.py': [...TOTAL, '    return lines - order.get("gift", 0)', ...MAIN].join('\n'),
	'head:src/balance.py': BALANCE,
});

const PULL = {
	repo: 'octo/shop',
	number: 7,
	title: 'Take the gift card off',
	body: 'It closes #12.',
	commits: [],
	issues: [
		{
			name: 'octo/shop#12',
			title: 'Charged in full',
			body: 'I paid with a gift card and was charged the full price.',
		},
	],
	baseSha: 'a'.repeat(40),
	headSha: 'b'.repeat(40),
	files: [
		{
			path: 'src/total.py',
			status: 'modified',
			patch: '@@ -3 +3 @@\n-    return lines\n+    return lines - order.get("gift", 0)',
		},
		{ path: 'src/balance.py', status: 'added' },
	],
};

const CHANGE = {
	about: ['service'],
	purpose: 'A buyer with a gift card was charged the full price.',
	usedBy: 'A buyer on the order page.',
	behaviours: [
		{
			id: 'gift',
			situation: 'An order has a gift card.',
			before: 'The total is the sum of the lines.',
			after: 'The gift card comes off the sum.',
			files: ['src/total.py'],
		},
	],
	example: 'An order of one line with a gift card.',
	publicChanges: ['total'],
	calls: ['Gift cards'],
	data: ['orders'],
	fixes: 'A buyer with a gift card was charged the full price.',
};

/** Returns what is wrong with one example, as the only artifact of a run. */
async function problemsWith(name, form) {
	const sources = { ...SHARED.sources, balance: { file: 'src/balance.py', quote: 'return answer["left"]' } };
	const data = { madeWith: { model: 'unknown' }, change: CHANGE, sources, [name]: form };

	return (await checkData(data, { applies: [name], ruledOut: [], pull: PULL, commits: COMMITS })).problems;
}

describe('the examples', () => {
	it('are there for every artifact', () => {
		assert.deepEqual(Object.keys(EXAMPLES).toSorted(), ARTIFACTS.toSorted());
	});

	for (const [name, form] of Object.entries(EXAMPLES)) {
		it(`has no mistake in that of ${name}`, async () => {
			assert.deepEqual(await problemsWith(name, form), []);
		});
	}

	it('has no mistake in that of the data of an architecture', async () => {
		const walk = EXAMPLES.architecture.walk.map((step, index) => ({ ...step, dataStep: index === 1 ? 1 : null }));

		assert.deepEqual(
			await problemsWith('architecture', { ...EXAMPLES.architecture, walk, data: DATA_EXAMPLE }),
			[],
		);
	});
});
