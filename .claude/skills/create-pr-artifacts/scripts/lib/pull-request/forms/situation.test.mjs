import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GOOD, SERVICE, problemsOf } from '../../../test-support/forms.mjs';

const CASE = GOOD.network.cases[0];
const problemsWith = async (item, services = [SERVICE]) =>
	(await problemsOf({ network: { summary: 'It asks again.[^run]', services, cases: [item] } })).join('\n');

describe('a recorded situation', () => {
	it('is played by a command, by requests, or on a page', async () => {
		const { command, ...asked } = CASE;

		assert.equal(await problemsWith(CASE), '');
		assert.equal(await problemsWith({ ...asked, requests: [{ call: 'POST /orders', body: { id: 1 } }] }), '');
		assert.equal(await problemsWith({ ...asked, page: { path: '/', loads: ['image'] } }), '');
		assert.match(await problemsWith(asked), /needs one of `command`, `requests`, `page`, and has 0/);
		assert.match(await problemsWith({ ...CASE, page: { path: '/' } }), /and has 2/);
		assert.match(await problemsWith({ ...asked, command: 'npm publish' }), /may only install, build, serve or run/);
		assert.match(
			await problemsWith({ ...asked, requests: [{ call: '/orders' }] }),
			/requests\[0\]\.call: must be a/,
		);
		assert.match(
			await problemsWith({ ...asked, page: { path: '/', loads: ['all'] } }),
			/loads\[0\]: must be one of/,
		);
	});

	it('says where the address and the steps of a page belong, once and without other mistakes', async () => {
		const { command, ...item } = CASE;
		const problems = await problemsWith({ ...item, path: '/', steps: [] });

		assert.ok(command);
		assert.equal(
			problems,
			'network.cases[0]: has the address and the steps of a page beside `title`; write them as "page":{"path":"/","steps":[]}',
		);
	});

	it('takes no null in place of a list that may only be left out', async () => {
		const { command: _command, ...asked } = CASE;
		const problems = await problemsWith({ ...asked, answers: null, page: { path: '/', steps: null, loads: null } });

		assert.match(problems, /\.page\.steps: must be a list/);
		assert.match(problems, /\.page\.loads: must be a list/);
		assert.match(problems, /\.answers: must be a list/);
	});

	it('shows a behaviour, or says why it shows none', async () => {
		const { covers, ...asked } = CASE;
		const control = { ...asked, control: 'The service answers at once.' };
		const both = await problemsOf({
			network: { summary: 'It asks again.[^run]', services: [SERVICE], cases: [CASE, control] },
		});

		assert.deepEqual(both, []);
		assert.match(await problemsWith(control), /cases: show no behaviour of `change`/);
		assert.match(await problemsWith({ ...control, covers }), /control: is for a situation that shows no behaviour/);
		assert.match(await problemsWith(asked), /covers: is missing/);
	});

	it('takes answers of its own for a service that is there', async () => {
		const answers = [{ service: 'Rates', call: '* /rates', drops: true }];

		assert.equal(await problemsWith({ ...CASE, answers }), '');
		assert.match(
			await problemsWith({ ...CASE, answers: [{ ...answers[0], service: 'Other' }] }),
			/answers\[0\]\.service: must be the name of one of the `services`: Rates/,
		);
	});
});

describe('the services that stand-ins play', () => {
	it('can be reached by a variable, by the name of a host, or as the own server', async () => {
		const { env, ...service } = SERVICE;

		assert.equal(await problemsWith(CASE, [{ ...service, hosts: ['api.example.com'] }]), '');
		assert.equal(await problemsWith(CASE, [{ ...service, kind: 'own' }]), '');
		assert.match(await problemsWith(CASE, [service]), /services\[0\]: cannot be reached/);
		assert.match(await problemsWith(CASE, [{ ...service, env: { A: 'x' } }]), /services\[0\]: cannot be reached/);
		assert.match(await problemsWith(CASE, [{ ...service, hosts: ['https://x'] }]), /must be the name of a host/);
	});

	it('have names, kinds and answers that make sense', async () => {
		assert.match(await problemsWith(CASE, [SERVICE, SERVICE]), /services\[1\]\.name: "Rates" is used twice/);
		assert.match(await problemsWith(CASE, [{ ...SERVICE, kind: 'x' }]), /kind: must be one of cloud, third-party/);
		assert.match(await problemsWith(CASE, [{ ...SERVICE, answers: [] }]), /answers: has 0 items/);

		assert.equal(
			await problemsWith(CASE, [{ ...SERVICE, answers: [{ call: 'GET /a?*page=2*' }, { call: 'GET /a*' }] }]),
			'',
		);

		for (const call of ['GET /bucket/year=2026/*', 'GET /Users(id=5)', 'GET /*/Users(id=5)']) {
			assert.equal(await problemsWith(CASE, [{ ...SERVICE, answers: [{ call }] }]), '', call);
		}

		assert.match(
			await problemsWith(CASE, [{ ...SERVICE, why: 'It answers so.' }]),
			/services\[0\]\.why: ends without a source/,
		);

		for (const [answer, reason] of [
			[{ call: 'rates' }, /call: must be a method and an address/],
			[{ call: 'GET /a*page=2*' }, /call: names a part of the query without a `\?`, so it fits no call/],
			[{ call: 'GET /a', status: 99 }, /status: must be 200 to 599/],
			[{ call: 'GET /a', afterMs: 90 }, /afterMs: must be 1000 to 5000 milliseconds, for a caller that gives up/],
			[{ call: 'GET /a', times: 0 }, /times: must be 1 or more/],
			[{ call: 'GET /a', headers: { a: 1 } }, /headers: must hold only text/],
			[{ call: 'GET /a', headers: { a: 'b\nc' } }, /headers: "a" cannot be sent: Invalid character/],
			[{ call: 'GET /a', headers: { 'a b': 'c' } }, /headers: "a b" cannot be sent: Header name must be/],
			[{ call: 'GET /a', delay: 1 }, /delay: is not a known field/],
		]) {
			assert.match(await problemsWith(CASE, [{ ...SERVICE, answers: [answer] }]), reason);
		}
	});
});
