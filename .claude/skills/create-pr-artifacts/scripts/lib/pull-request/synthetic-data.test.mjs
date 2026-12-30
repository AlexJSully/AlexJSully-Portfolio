import assert from 'node:assert/strict';
import { test } from 'node:test';
import { commitsOf } from '../../test-support/commits.mjs';
import { findPersonal } from '../core/text/private-data.mjs';
import { Checker } from './forms/checker.mjs';
import { checkSyntheticData, personalIn, proveSynthetic, requireSynthetic, syntheticIn } from './synthetic-data.mjs';

/** A number that is kept for nobody, in a form that no code of the tests holds. */
const PHONE = '555-234-5678';

/** One piece of data at each place where data can be written. */
const EVERYWHERE = {
	scene: { store: { user: 'IN store' }, set: 'IN set' },
	architecture: {
		data: {
			recorded: {
				inputs: [{ name: 'a1', path: 'in/a1.json', text: 'IN input' }],
				reads: [{ box: 'rules', path: 'in/rules.txt', text: 'IN read' }],
				files: [{ path: 'demo/run.mjs', text: 'IN program' }],
				services: [
					{
						name: 'Shop',
						env: { SHOP_URL: 'IN service setting' },
						answers: [{ call: 'GET /a', body: 'IN answer' }],
					},
				],
				command: { before: 'IN command', after: 'node after.mjs' },
			},
		},
	},
	network: {
		files: [{ path: 'demo/net.mjs', text: 'IN network file' }],
		services: [{ name: 'Mail', answers: [{ call: 'GET /m', body: { to: 'IN mail' } }] }],
		cases: [
			{ title: 'One', answers: [{ service: 'Mail', call: 'GET /m', body: 'IN case answer' }] },
			{ title: 'Two', requests: [{ call: 'POST /a', body: { name: 'IN request' } }] },
			{ title: 'Three', page: { path: '/?q=IN+address', steps: [{ action: 'type', value: 'IN typed' }] } },
			{ title: 'Four', command: 'send IN case command' },
		],
	},
	'bug-fix': { files: [{ path: 'demo/fix.mjs', text: 'IN fix file' }], cases: [] },
	performance: {
		files: [{ path: 'bench/a.mjs', text: 'IN bench' }],
		page: { path: '/', steps: [{ action: 'fill', selector: '#a', value: 'IN page' }] },
		timing: [
			{ name: 'Sort', command: 'node bench/a.mjs IN timing' },
			{ name: 'Ask', request: '/api?q=IN+ask' },
		],
	},
	'visual-diff': { states: [{ path: '/', steps: [{ action: 'store', value: 'name=IN state' }] }] },
	contract: { changes: [], entries: [{ calls: { before: 'IN call', after: '' } }] },
	demo: {
		files: [{ path: 'demo/in.json', text: 'IN demo file' }],
		env: { NAME: 'IN env' },
		prepare: ['pack IN prepare'],
		start: 'serve IN start',
		scenes: [
			{ kind: 'cli', title: 'Send', command: 'mytool IN scene' },
			{ kind: 'text', title: 'Ask', text: 'IN card' },
			{
				kind: 'ui',
				title: 'Type',
				path: '/',
				steps: [{ action: 'type', selector: '#a', value: 'IN scene typed' }],
			},
		],
	},
};

test('finds the data of every form', () => {
	const found = syntheticIn(EVERYWHERE)
		.map(({ text }) => text)
		.join('\n');

	for (const [place] of JSON.stringify(EVERYWHERE).matchAll(/IN[ +][a-z ]*[a-z]/g)) {
		assert.ok(found.includes(place), place);
	}
});

test('leaves out what a step only points at, and a call that is the code of the project', () => {
	assert.deepEqual(
		syntheticIn({
			'visual-diff': { states: [{ path: '/', steps: [{ action: 'click', selector: '#a' }] }] },
			contract: { entries: [{ calls: { before: 'send(1)', after: 'send(2)', file: 'src/a.js' } }] },
		}).map(({ text }) => text),
		[],
	);
});

/** Checks data with one text in a request, and returns the problems. */
async function check(text, { commits = commitsOf({}), sources } = {}) {
	const checker = new Checker();

	await checkSyntheticData(
		checker,
		{ sources, network: { cases: [{ requests: [{ call: 'POST /a', body: { text } }] }] } },
		commits,
	);

	return checker.problems;
}

test('refuses what can be about a real person, names its place and kind, and never repeats it', async () => {
	for (const [text, kind] of [
		[`Call ${PHONE}`, 'a phone number'],
		['219-09-9999', 'a national identity number'],
		['4539 1488 0343 6467', 'a card number'],
		['from 8.8.8.8', 'a public network address'],
		['ada@lovelace-office.co', 'an email address'],
	]) {
		const [problem, ...others] = await check(text);

		assert.deepEqual(others, []);
		assert.ok(problem.startsWith('network.cases[0].requests[0]: '), problem);
		assert.ok(problem.includes(kind), problem);
		assert.match(problem, /write synthetic data in its place/);
		assert.ok(!problem.includes(text.split(' ').at(-1)), problem);
	}
});

test('refuses such a value in the data even when the code of the project has it', async () => {
	const commits = commitsOf({ 'head:test/a.js': `call("${PHONE}")`, 'base:test/a.js': '' });

	assert.equal((await check(PHONE, { commits })).length, 1);
});

test('refuses it in the words of the glossary and the scene, and takes it in a quote of documentation', async () => {
	const problemsOf = async (data, commits = commitsOf({})) => {
		const checker = new Checker();

		await checkSyntheticData(checker, data, commits);

		return checker.problems;
	};
	const terms = [{ term: 'Caller', example: `Call ${PHONE}` }];

	assert.match((await problemsOf({ terms }))[0], /^terms: contains a phone number; write synthetic data/);
	assert.match((await problemsOf({ scene: { about: `Call ${PHONE}` } }))[0], /^scene: contains a phone number/);
	assert.deepEqual(await problemsOf({ sources: { spec: { docs: 'https://w3.org/a', quote: `Call ${PHONE}` } } }), []);
	assert.deepEqual(await problemsOf({ terms }, commitsOf({ 'head:a.js': `call("${PHONE}")` })), []);
});

test('takes synthetic data', async () => {
	assert.deepEqual(await check('Robin Example, 555-0100, robin@example.com, 192.0.2.7, https://shop.example/a'), []);
});

test('takes a web address only where it is kept for nobody, or the project, its sources or a standard names the site', async () => {
	const commits = commitsOf({ 'head:src/a.js': 'const SYSTEM = "http://codes.acme.co/system";' });

	assert.match((await check('https://shop.acme.co/a'))[0], /names the site shop\.acme\.co/);
	assert.match((await check('https://shop.acme.co/a', { commits }))[0], /shop\.acme\.co/);
	assert.deepEqual(await check('http://codes.acme.co/system', { commits }), []);
	assert.deepEqual(await check('http://www.w3.org/2000/svg'), []);
	assert.deepEqual(
		await check('http://form.acme.co/v1', { sources: { form: { docs: 'https://form.acme.co/spec', quote: 'x' } } }),
		[],
	);
});

test('asks of each piece of data whether it is about anyone, with the data as evidence', () => {
	const entries = proveSynthetic(EVERYWHERE);
	const input = entries.find(({ path }) => path === 'architecture.data.recorded.inputs[0]');

	assert.match(input.text, /in\/a1\.json/);
	assert.match(input.text, /no real person, account, organization or system/);
	assert.equal(input.evidence[0].text, 'IN input');
	assert.ok(entries.every(({ isCompound }) => isCompound));
	assert.ok(entries.some(({ path }) => path.startsWith('scene.')));
	assert.equal(new Set(entries.map(({ path }) => path)).size, entries.length);
});

test('refuses what came out of a run when it can be about a real person, and names the kind alone', async () => {
	await assert.rejects(
		requireSynthetic(commitsOf({}), findPersonal(`${PHONE} from 8.8.8.8`), 'what the scripts recorded'),
		({ name, message }) => {
			assert.equal(name, 'CliError');
			assert.match(message, /^what the scripts recorded holds a phone number and a public network address/);
			assert.match(message, /nothing of it was kept/);
			assert.match(message, /write synthetic data in its place/);
			assert.ok(!message.includes(PHONE) && !message.includes('8.8.8.8'));

			return true;
		},
	);
});

test('takes what came out of a run when the code of the project has the value itself, in any spelling', async () => {
	const found = findPersonal(`Call (555) 234-5678 or 8.8.8.8`);

	assert.equal(found.length, 2);
	await requireSynthetic(
		commitsOf({ 'head:a.js': 'tel = "5552345678"', 'base:b.js': 'dns = "8.8.8.8"' }),
		found,
		'the page',
	);
	await requireSynthetic(undefined, [], 'the page');
});

test('takes no number of the code for a network address that has the same digits', async () => {
	await assert.rejects(
		requireSynthetic(commitsOf({ 'head:a.js': 'listen(8888)' }), findPersonal('from 8.8.8.8'), 'the page'),
		/^CliError: the page holds a public network address/,
	);
});

test('finds a number without separators by the name of its field, also when it is no text', () => {
	const kindsOf = (value) => personalIn(value).map(({ kind }) => kind);

	assert.deepEqual(kindsOf([{ id: 'a1', phone: '4165551234' }]), ['a phone number']);
	assert.deepEqual(kindsOf({ out: [{ phone: 4165551234, ssn: '219099999' }] }), [
		'a phone number',
		'a national identity number',
	]);
	assert.deepEqual(kindsOf({ patient: { nhs: 9434765919 } }), ['a health number']);
	assert.deepEqual(kindsOf({ phone: '4165550100', ms: 1735689600000, size: [1200345678, 99], tel: '555-0100' }), []);
});

test('looks through every text of a record, and not through its pictures', () => {
	const record = { cases: [{ text: 'ok' }, { text: `sent to ${PHONE}` }], png: `data:image/webp;base64,8.8.8.8` };

	assert.deepEqual(personalIn(record), [{ kind: 'a phone number', value: PHONE }]);
});
