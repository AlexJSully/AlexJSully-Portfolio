import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { compareRecord } from './record-changes.mjs';

const field = (name, type = 'string', more = {}) => ({ name, type, ...more });

/** Returns the status of every field, beside its name. */
const statuses = (before, after) =>
	compareRecord({
		before: before && { fields: before },
		after: after && { fields: after },
	}).map((change) => [(change.after ?? change.before).name, change.status]);

describe('compareRecord', () => {
	it('finds added, removed, renamed and retyped fields, and keeps the rest', () => {
		assert.deepEqual(
			statuses(
				[field('id'), field('mail'), field('total'), field('note')],
				[field('id'), field('email', 'string', { was: 'mail' }), field('total', 'number'), field('currency')],
			),
			[
				['id', 'same'],
				['email', 'renamed'],
				['total', 'retyped'],
				['currency', 'added'],
				['note', 'removed'],
			],
		);
	});

	it('takes a field for new when another one took its name', () => {
		assert.deepEqual(statuses([field('name')], [field('fullName', 'string', { was: 'name' }), field('name')]), [
			['fullName', 'renamed'],
			['name', 'added'],
		]);
		assert.deepEqual(statuses([field('name')], [field('name'), field('fullName', 'string', { was: 'name' })]), [
			['name', 'added'],
			['fullName', 'renamed'],
		]);
	});

	it('takes every field of a record that is only on one side as added or removed', () => {
		assert.deepEqual(statuses(null, [field('a')]), [['a', 'added']]);
		assert.deepEqual(statuses([field('a')], null), [['a', 'removed']]);
	});
});
