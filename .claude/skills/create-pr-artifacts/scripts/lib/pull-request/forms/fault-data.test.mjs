import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GOOD, SERVICE, problemsOf } from '../../../test-support/forms.mjs';
import { findData } from './fault-data.mjs';

const FIX = GOOD['bug-fix'];
const [{ page: _, ...ASKED }] = FIX.cases;
const ORDER = { path: 'demo/order.json', text: '{\n  "giftCard": 5\n}' };
const DATA = { from: ORDER.path, look: '"giftCard": 5', text: 'The order has a gift card.[^report]' };
const EXPECT = { exit: 0, why: ASKED.expect.why };
const COMMAND = { ...ASKED, command: `node cli.js ${ORDER.path}`, expect: EXPECT, data: DATA };
const problemsWith = async (item, rest = {}) =>
	(await problemsOf({ 'bug-fix': { ...FIX, files: [ORDER], cases: [item], ...rest } })).join('\n');

describe('the data that sets off a fault', () => {
	it('is needed for a command and for requests, and not for a page, whose steps say what is typed', async () => {
		assert.equal(await problemsWith(COMMAND), '');
		assert.match(await problemsWith({ ...COMMAND, data: undefined }), /data: is missing: show the data/);
		assert.match(
			await problemsWith({ ...ASKED, requests: [{ call: 'GET /a' }], expect: { status: 200, why: EXPECT.why } }),
			/data: is missing/,
		);
		assert.equal(await problemsWith(FIX.cases[0]), '');
	});

	it('is a file, the body of a request, or an answer of a service, and holds what the page points at', async () => {
		const requests = [{ call: 'POST /orders', body: { giftCard: 5 } }];
		const asked = { ...ASKED, requests, expect: { status: 200, why: EXPECT.why } };

		assert.equal(await problemsWith({ ...asked, data: { ...DATA, from: 'POST /orders' } }), '');
		assert.match(await problemsWith({ ...COMMAND, data: { ...DATA, from: 'no.json' } }), /from: must be one of/);
		assert.match(
			await problemsWith({ ...COMMAND, data: { ...DATA, look: 'coupon' } }),
			/look: "coupon" is not in one line of demo\/order\.json/,
		);
	});

	it('has to be read by the command, and not be written into the program that it runs', async () => {
		assert.match(
			await problemsWith({ ...COMMAND, command: 'node demo/play.mjs' }),
			/from: demo\/order\.json is named neither by the command nor by another file/,
		);
		assert.equal(
			await problemsWith(
				{ ...COMMAND, command: 'node demo/play.mjs' },
				{ files: [ORDER, { path: 'demo/play.mjs', text: "read('order.json');" }] },
			),
			'',
		);
	});

	it('says why it matters with a source, or why no data decides the fault', async () => {
		assert.match(await problemsWith({ ...COMMAND, data: { ...DATA, text: 'It has one.' } }), /text: ends without/);
		assert.equal(await problemsWith({ ...COMMAND, data: { skip: 'It fails for every order.[^report]' } }), '');
		assert.match(await problemsWith({ ...COMMAND, data: { skip: 'It fails.' } }), /skip: ends without a source/);
	});
});

describe('findData', () => {
	it('writes a body as lines, and finds the answer that holds what the page points at', () => {
		const requests = [{ call: 'POST /orders', body: { giftCard: 5 } }];

		assert.equal(findData({}, { requests, data: { ...DATA, from: 'POST /orders' } }).text, '{\n  "giftCard": 5\n}');

		const services = [
			{
				...SERVICE,
				answers: [
					{ call: 'GET /a', body: 'plain' },
					{ call: 'GET /b', body: { rate: 2 } },
				],
			},
		];

		assert.match(findData({ services }, { data: { from: SERVICE.name, look: '"rate"' } }).text, /"rate": 2/);
	});
});
