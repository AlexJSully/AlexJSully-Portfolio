import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findHosts, findPersonal, hidePersonal, textsIn } from './private-data.mjs';

const kindsIn = (text) => findPersonal(text).map(({ kind }) => kind);

test('finds a phone number that is not kept for fiction', () => {
	for (const text of [
		'Call (555) 234-5678 today',
		'555-234-5678',
		'555.234.5678',
		'+1 555 234 5678',
		'+15552345678',
		'+999 20 7219 3000',
		'{"phone":"5552345678"}',
		'{"system":"phone","value":"5552345678"}',
		'mobile: 07000 000000',
	]) {
		assert.deepEqual(kindsIn(text), ['a phone number'], text);
	}
});

test('finds a number behind a name of several words', () => {
	for (const [text, kind] of [
		['{"phoneNumber":"5552345678"}', 'a phone number'],
		['homePhone: 5552345678', 'a phone number'],
		['mobile_number=5552345678', 'a phone number'],
		['customer_ssn=219099999', 'a national identity number'],
		['{"clientSin":"130692544"}', 'a national identity number'],
		['patientNhs: 9434765919', 'a health number'],
	]) {
		assert.deepEqual(kindsIn(text), [kind], text);
	}

	for (const text of [
		'cell_id: 5552345678',
		'cell_count: 5552345678',
		'hotelId: 5552345678',
		'telemetry: 5552345678',
	]) {
		assert.deepEqual(kindsIn(text), [], text);
	}
});

test('takes the phone numbers that are kept for fiction', () => {
	for (const text of [
		'(416) 555-0134',
		'+1-212-555-0100',
		'+12125550199',
		'phone: 4165550134',
		'+44 7700 900123',
		'07700 900123',
		'phone 020 7946 0018',
		'555-0100',
	]) {
		assert.deepEqual(kindsIn(text), [], text);
	}
});

test('finds national, health and tax numbers by their form and their check digit', () => {
	assert.deepEqual(kindsIn('SSN 219-09-9999'), ['a national identity number']);
	assert.deepEqual(kindsIn('"ssn": "219099999"'), ['a national identity number']);
	assert.deepEqual(kindsIn('SIN: 130 692 544'), ['a national identity number']);
	assert.deepEqual(kindsIn('130-692-544'), ['a national identity number']);
	assert.deepEqual(kindsIn('NHS number 943 476 5919'), ['a health number']);
	assert.deepEqual(kindsIn('health card 9876-543-217'), ['a health number']);
});

test('takes national and health numbers that are given to nobody', () => {
	for (const text of [
		'000-12-3456',
		'666-12-3456',
		'987-65-4320',
		'219-00-9999',
		'219-09-0000',
		'046-454-286',
		'130-692-545',
		'NHS number 999 000 0018',
		'NHS number 943 476 5918',
	]) {
		assert.deepEqual(kindsIn(text), [], text);
	}
});

test('finds card and bank account numbers, and takes those for tests', () => {
	assert.deepEqual(kindsIn('4539 1488 0343 6467'), ['a card number']);
	assert.deepEqual(kindsIn('card=4539148803436467'), ['a card number']);
	assert.deepEqual(kindsIn('2345678901234560'), ['a card number']);
	assert.deepEqual(kindsIn('2720 9988 7766 5547'), ['a card number']);
	assert.deepEqual(kindsIn('FR14 2004 1010 0505 0001 3M02 606'), ['a bank account number']);

	for (const text of [
		'4242 4242 4242 4242',
		'4111111111111111',
		'3782 822463 10005',
		'2223003122003222',
		'2220998877665542',
		'2721998877665546',
		'4539 1488 0343 6468',
		'GB82 WEST 1234 5698 7654 32',
		'FR14 2004 1010 0505 0001 3M02 607',
	]) {
		assert.deepEqual(kindsIn(text), [], text);
	}
});

test('finds a public network address, and takes one that is private or kept for documents', () => {
	assert.deepEqual(kindsIn('from 8.8.8.8 to 10.0.0.1'), ['a public network address']);
	assert.deepEqual(kindsIn('http://93.184.215.14:8080/a'), ['a public network address']);

	for (const text of [
		'2606:4700:4700::1111',
		'2606:4700::1111.',
		'2606:4700::',
		'ip:8.8.8.8',
		'client:8.8.8.8 ok',
		'remote_addr:8.8.8.8',
		'[::ffff:8.8.8.8]',
	]) {
		assert.deepEqual(kindsIn(text), ['a public network address'], text);
	}

	for (const text of [
		'127.0.0.1',
		'192.168.1.20',
		'172.16.4.4',
		'100.64.0.9',
		'192.0.2.17, 198.51.100.4 and 203.0.113.9',
		'2001:db8::1',
		'fe80::1',
		'224.0.0.1',
		'255.255.255.0',
		'0.0.0.0',
	]) {
		assert.deepEqual(kindsIn(text), [], text);
	}
});

test('takes versions, codes, times, sums and measured numbers for what they are', () => {
	for (const text of [
		'v1.2.3.4',
		'version 8.1.2.3',
		'Chrome/120.0.0.0 Safari/537.36',
		'2.16.840.1.113883.4.1',
		'urn:oid:1.2.36.146.595.217.0.1',
		'urn:oid:1.2.36.1',
		'org.acme:lib:4.1.2.3',
		'image:8.1.2.3',
		'1.2.3.4.5',
		'2026-12-30T10:11:12.123+05:00',
		'20:15:30',
		'20:15:30.',
		'1735689600000',
		'1735689600123456789',
		'0.4539148803436467',
		'9f86d081-884c-4d65-9a2f-eaa0c55ad015',
		'8480-6 and 85354-9',
		'130 692 544 bytes',
		'512 300 1024',
		'+0000',
		'10.1093/nar/gkaa1100',
		'M10.5 20.25L416.967 1111',
		'4539148803436467abc',
	]) {
		assert.deepEqual(kindsIn(text), [], text);
	}
});

test('names each value once, with its kind', () => {
	assert.deepEqual(findPersonal('8.8.8.8, again 8.8.8.8, and 555-234-5678'), [
		{ kind: 'a phone number', value: '555-234-5678' },
		{ kind: 'a public network address', value: '8.8.8.8' },
	]);
});

test('names the kind of each value in place of the value', () => {
	assert.equal(
		hidePersonal('No order of 555-234-5678 from 8.8.8.8, asked by 555-234-5678'),
		'No order of [a phone number, left out] from [a public network address, left out], asked by [a phone number, left out]',
	);
	assert.equal(hidePersonal('No order of 416-555-0134'), 'No order of 416-555-0134');
});

test('reads a long text without a break in a short time', () => {
	const started = Date.now();

	findPersonal('1'.repeat(400_000));
	findPersonal('1 '.repeat(200_000));
	findPersonal('phone '.repeat(100_000));
	findPersonal('GB12'.repeat(100_000));
	findPersonal('a:'.repeat(200_000));
	assert.ok(Date.now() - started < 3000, `took ${Date.now() - started} ms`);
});

test('names the hosts of web addresses that somebody can have', () => {
	assert.deepEqual(
		findHosts('See https://shop.acme.co/a?b=1, http://user@files.acme.co:81/ and wss://live.acme.co'),
		['shop.acme.co', 'files.acme.co', 'live.acme.co'],
	);

	for (const text of [
		'https://example.com/a',
		'https://api.example.org',
		'http://shop.example/a',
		'http://api.test',
		'http://localhost:3000',
		'http://127.0.0.1:80',
		'http://10.0.0.4/',
		'{url}/v1',
		'http://{host}/v1',
		'http://${host}/v1',
		'http://db/orders',
		'http://[::1]:80/',
		'no address',
	]) {
		assert.deepEqual(findHosts(text), [], text);
	}
});

test('returns every text of a value, with the names of its fields', () => {
	assert.deepEqual(textsIn({ a: ['b', { c: 'd' }], e: 1, f: null }), ['a', 'b', 'c', 'd', 'e', 'f']);
});
