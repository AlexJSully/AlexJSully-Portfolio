import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { madeCall } from '../../test-support/calls.mjs';
import { nameAddresses, shapeOf } from './address.mjs';

/** Names a list of addresses as one list of calls. */
function name(...paths) {
	const calls = paths.map((path) => madeCall(path, 0));

	return calls.map(nameAddresses(calls));
}

describe('shapeOf', () => {
	it('stands a star in for what names one of many things, and keeps a version', () =>
		assert.deepEqual(
			['/v1/users/17', '/orders/o-10/lines?day=2031-05-01', '/rates/cad', '/s?q=… AND 1:500'].map(shapeOf),
			['/v1/users/*', '/orders/*/lines?day=*', '/rates/cad', '/s?q=… AND *:*'],
		));
});

describe('nameAddresses', () => {
	it('leaves out the middle of a long id in a path, which still stands for one of many things', () => {
		const paths = ['5db058584468b7055d0d610d83c37b2e3c0daaeb', '40015c9ab64a18da79263e92ecea9af8a501b6f5'];
		const names = name(...paths.map((id) => `/tree/${id}.json`), '/service-worker-for-everything.js');

		assert.deepEqual(names, [
			'/tree/5db058…aaeb.json',
			'/tree/40015c…b6f5.json',
			'/service-worker-for-everything.js',
		]);
		assert.deepEqual(names.slice(0, 2).map(shapeOf), ['/tree/*.json', '/tree/*.json']);
	});

	it('leaves out what the queries to one path share, and keeps what tells them apart', () =>
		assert.deepEqual(name('/s?db=a&page=1', '/s?db=a&page=2', '/t?db=a'), [
			'/s?…&page=1',
			'/s?…&page=2',
			'/t?db=a',
		]));

	it('shows a field that only some of the calls have', () =>
		assert.deepEqual(name('/s?db=a', '/s?db=a&key=1'), ['/s?db=a', '/s?…&key=1']));

	it('writes the characters that a query stands for, and leaves out a long start that all values share', () =>
		assert.deepEqual(
			name(
				'/s?q=apple%5Bspecies%5D%20AND%20open',
				'/s?q=apple%5Bspecies%5D%20AND%20open%20AND%201%3A500',
				'/s?q=apple%5Bspecies%5D%20AND%20open%20AND%20501%3A999',
			),
			['/s?q=…open', '/s?q=…open AND 1:500', '/s?q=…open AND 501:999'],
		));

	it('writes a value whole when no other call has the field', () =>
		assert.deepEqual(name('/s?db=a', '/s?db=a&q=apple%20or%20pear%20or%20plum'), [
			'/s?db=a',
			'/s?…&q=apple or pear or plum',
		]));

	it('names a value by its last word when the others only add to it', () =>
		assert.deepEqual(name('/s?q=(red%20or%20green)', '/s?q=(red%20or%20green)%20and%20big'), [
			'/s?q=…green)',
			'/s?q=… and big',
		]));

	it('cuts a long query, and keeps an address that is not written in the usual way', () => {
		const [long, odd] = name(`/s?q=${'word '.repeat(40)}`, '/odd%zz?a=%zz');

		assert.equal(long.length, '/s?'.length + 60);
		assert.match(long, /…$/);
		assert.equal(odd, '/odd%zz?a=%zz');
	});
});
