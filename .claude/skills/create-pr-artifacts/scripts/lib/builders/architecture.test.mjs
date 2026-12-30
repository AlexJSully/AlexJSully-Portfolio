import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { startExample } from '../../test-support/example-site.mjs';
import { ARCHITECTURE, SERVICE } from '../../test-support/forms.mjs';
import { ORDERS, ORDER_FLOW, PROJECT, RUN_ORDERS } from '../../test-support/orders.mjs';
import { makePage } from '../../test-support/recorded.mjs';
import { CliError } from '../core/cli-error.mjs';
import { drawArchitecture, measureArchitecture } from './architecture.mjs';

/** The architecture form with other records, or with another way to follow them. */
const withRecorded = (recorded = {}) => ({
	...ARCHITECTURE,
	walk: ARCHITECTURE.walk.map((step) => ({ ...step, dataStep: null })),
	data: { ...ORDER_FLOW, recorded: { ...ORDER_FLOW.recorded, ...recorded } },
});

describe('measureArchitecture', () => {
	let example;

	before(async () => {
		example = await startExample();
		put('orders.cjs', PROJECT);
	});
	after(() => example.stop());

	/** Writes a file into each commit, which has a text for both of them or one for each. */
	function put(path, text) {
		for (const side of ['base', 'head']) {
			const file = join(example.live.run.dir, side, path);

			mkdirSync(dirname(file), { recursive: true });
			writeFileSync(file, text[side] ?? text);
		}
	}

	/** Writes the files of the form as a build does, and makes the page. */
	const make = (recorded) => {
		const form = withRecorded(recorded);
		const { run } = example.live;
		const names = form.data.recorded.inputs.map(({ name }) => name).join(' ');
		const app = { ...run.app, env: { ...run.app.env, ORDERS: names } };
		const live = { ...example.live, run: { ...run, app }, mayContinue: () => false };
		const { inputs, reads = [], files } = form.data.recorded;

		for (const { path, text } of [...inputs, ...reads, ...files]) {
			put(path, text);
		}

		return makePage(
			'architecture',
			live.run,
			form,
			measureArchitecture(form, async () => live),
		);
	};

	/** Refuses the page of a program that prints something else in place of a part of the right one. */
	const refuses = (from, to, message) => {
		assert.ok(RUN_ORDERS.includes(from), from);

		return assert.rejects(
			make({ files: [{ path: 'demo/run.cjs', text: RUN_ORDERS.replace(from, to) }] }),
			(error) => error instanceof CliError && message.test(error.message),
			String(message),
		);
	};

	it('shows what the code of both commits does with each record, in its own words', async () => {
		const { text, summary, isPartial } = await make();

		assert.equal(summary, '1 of 2 records is treated differently; 1 reaches the end, and 2 did before');
		assert.equal(isPartial, false);
		assert.match(text, /<section class="card" id="recorded">[^]{0,80}<h2>How the data flows<\/h2>/);
		assert.match(text, /in the words of the code:[^]*?this order has no address/);
		assert.ok(text.includes('b2') && text.includes('Not in this record'));
	});

	it('refuses a program that decides the result, and not the code of the project', () =>
		refuses(
			'refused[order.id] = error.message',
			"refused[order.id] = 'the address of this order is missing'",
			/"the address of this order is missing", which comes out at "accepted", is written in the program/,
		));

	it('takes the name that the program gives a record of a text format for no result', async () => {
		const [good, bad] = ORDERS;
		const read = "JSON.parse(readFileSync('demo/' + name + '.json', 'utf8'))";
		const row = "{ id: 'order-one', address: 'x', text: readFileSync('demo/one.csv', 'utf8') }";
		const { summary } = await make({
			inputs: [{ ...good, name: 'order-one', path: 'demo/one.csv', text: 'total,address\n12,x\n' }, bad],
			files: [
				{
					path: 'demo/run.cjs',
					text: RUN_ORDERS.replace(read, `name === 'order-one' ? ${row} : ${read}`),
				},
			],
		});

		assert.match(summary, /^1 of 2 records is treated differently/);
	});

	it('refuses a record that is not JSON and that the program prints without its text', async () => {
		const [good, bad] = ORDERS;
		const read = "JSON.parse(readFileSync('demo/' + name + '.json', 'utf8'))";
		const text = RUN_ORDERS.replace(read, `name === 'a1' ? { id: name, address: 'x' } : ${read}`);

		await assert.rejects(
			make({
				inputs: [{ ...good, path: 'demo/a1.yaml', text: 'id: a1\n' }, bad],
				files: [{ path: 'demo/run.cjs', text }],
			}),
			/has to print the record "a1" with its whole text in `text`/,
		);
	});

	it('refuses records that no commit treats differently, such as those that the rule never applies to', async () => {
		const [good] = ORDERS;
		const other = { ...good, name: 'c3', path: 'demo/c3.json', text: good.text.replaceAll('a1', 'c3') };

		await assert.rejects(
			make({ inputs: [good, other] }),
			/"Accepted orders" is a check, and on no commit does it let/,
		);

		const stages = ORDER_FLOW.recorded.stages.map((stage) =>
			stage.role === 'check' ? { ...stage, role: 'transform' } : stage,
		);

		await assert.rejects(make({ inputs: [good, other], stages }), /both commits treat every record alike/);
	});

	it('refuses a check that lets no record through, because the setup can be what is wrong', async () => {
		const [, bad] = ORDERS;
		const other = { ...bad, name: 'c3', path: 'demo/c3.json', text: bad.text.replaceAll('b2', 'c3') };

		await assert.rejects(make({ inputs: [bad, other] }), /let one record through and stop another/);
	});

	it('refuses a first stage that is not what the files hold', async () => {
		await refuses(
			"print('received', orders)",
			"print('received', orders.slice(1))",
			/does not print the record "a1"/,
		);
		await refuses(
			"print('received', orders)",
			"print('received', orders.map((order) => ({ ...order, total: 5 })))",
			/prints the record "a1" on base in another way than demo\/a1\.json holds it/,
		);
		await refuses(
			"print('received', orders)",
			"print('received', [...orders, { id: 'zz' }])",
			/prints "zz" on base, which is the `name` of no record/,
		);
	});

	it('makes no page when the program fails, or prints something else in every run', async () => {
		await refuses("print('received', orders)", 'process.exit(3)', /ended with exit code 3 on base/);
		await refuses(
			"print('received', orders)",
			"print('received', orders); accepted.forEach((order) => { order.at = Math.random(); })",
			/prints other records in every run on base/,
		);
	});

	it('sends the records through each commit by its own command where the two need another one, and says so', async () => {
		const { text } = await make({ command: { before: 'node demo/run.cjs', after: 'node demo/run.cjs --strict' } });

		assert.match(text, /<code translate="no">node demo\/run\.cjs --strict<\/code> on the one after/);
		assert.match(text, /Each commit was run with a command of its own\./);
	});

	it('makes no page when a stand-in could not answer', async () => {
		const answers = [{ call: 'GET /*', headers: { 'x-note': 'a\nb' } }];
		const text = `${RUN_ORDERS}\nfetch(process.env.RATES_URL);`;

		await assert.rejects(
			make({ files: [{ path: 'demo/run.cjs', text }], services: [{ ...SERVICE, answers }] }),
			/the stand-in of "Rates" could not answer `GET \//,
		);
	});

	it('refuses an answer that no call got', () =>
		assert.rejects(
			make({ services: [{ ...SERVICE, answers: [{ call: 'GET /never', body: {} }] }] }),
			/no call got the answer to `GET \/never`/,
		));

	it('leaves the data out when the code may not run, and hides no other error', async () => {
		const refuse = (error, form = withRecorded()) => measureArchitecture(form, () => Promise.reject(error));
		const { measured, summary, isPartial } = await refuse(new CliError('not approved'));

		assert.equal(summary, 'without a data diagram: not approved');
		assert.equal(isPartial, true);
		await assert.rejects(refuse(new TypeError('a fault')), /a fault/);

		const page = drawArchitecture({ ...example.live.run }, withRecorded(), measured);

		assert.ok(!page.includes('How the data flows') && !page.includes('1 Example Street'));
	});

	it('makes no page when the code may not run and a sentence rests on the records', async () => {
		const refuse = (form) => measureArchitecture(form, () => Promise.reject(new CliError('not approved:\nwhy')));

		await assert.rejects(refuse({ ...withRecorded(), summary: 'It keeps both records.[^run]' }), {
			name: 'CliError',
			message: /^a sentence names \[\^run\], and the records could not be followed: not approved:\nwhy$/,
		});

		// What a program holds is no sentence.
		const files = [{ path: 'demo/run.cjs', text: 'const other = /[^run]/;' }];

		assert.equal((await refuse(withRecorded({ files }))).isPartial, true);
	});

	it('runs nothing when the data is left out', async () => {
		const never = () => assert.fail('this must not run');
		const { summary } = await measureArchitecture({ ...ARCHITECTURE, data: { skip: 'It only renames.' } }, never);

		assert.equal(summary, 'without a data diagram: It only renames.');
	});
});
