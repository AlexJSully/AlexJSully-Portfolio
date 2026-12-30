// Works out what a pull request changes in a record that data travels in, field by field.

/**
 * One field of a record.
 *
 * @typedef {{ name: string, type: string, was?: string }} Field
 */

/**
 * One version of a record, with the code that defines it.
 *
 * @typedef {{ file: string, lines: [number, number], fields: Field[] }} Version
 */

/**
 * A record before and after the pull request. A side without it is `null`.
 *
 * @typedef {{ id: string, name: string, before: Version | null, after: Version | null }} DataRecord
 */

/**
 * How one field compares.
 *
 * @typedef {{ status: 'same' | 'added' | 'removed' | 'renamed' | 'retyped', before: Field | null, after: Field | null }} FieldChange
 */

/** Returns how a field compares with its earlier version. A field that is renamed and of another type counts as renamed. */
function statusOf(before, after) {
	if (!before) {
		return 'added';
	}

	if (before.name !== after.name) {
		return 'renamed';
	}

	return before.type === after.type ? 'same' : 'retyped';
}

/**
 * Compares the fields of a record.
 *
 * @param {DataRecord} record The record.
 * @returns {FieldChange[]} Every field in the order of the record after the change, then the removed ones.
 */
export function compareRecord({ before, after }) {
	const left = new Map((before?.fields ?? []).map((field) => [field.name, field]));
	const fields = after?.fields ?? [];
	const earlierOf = new Map();

	// Renamed fields come first, so that a new field with the old name is not taken for the old one.
	for (const field of [...fields.filter(({ was }) => was), ...fields.filter(({ was }) => !was)]) {
		const name = field.was || field.name;

		earlierOf.set(field, left.get(name) ?? null);
		left.delete(name);
	}

	const kept = fields.map((field) => {
		const earlier = earlierOf.get(field);

		return { status: statusOf(earlier, field), before: earlier, after: field };
	});

	return [...kept, ...[...left.values()].map((field) => ({ status: 'removed', before: field, after: null }))];
}
