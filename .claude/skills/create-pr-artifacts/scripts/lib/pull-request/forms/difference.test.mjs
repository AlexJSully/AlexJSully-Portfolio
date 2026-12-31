import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ARCHITECTURE, problemsOf } from '../../../test-support/forms.mjs';

const problemsWith = (changes) => problemsOf({ architecture: { ...ARCHITECTURE, ...changes } });

/** Returns both sides with the first part of each replaced in part, and nothing else that differs. */
const withBoth = (before, after = before) => {
	const side = (graph, changes) => {
		const [first, ...others] = graph.nodes;

		return { ...graph, nodes: [{ ...first, detail: undefined, ...changes }, ...others] };
	};

	return { before: side(ARCHITECTURE.before, before), after: side(ARCHITECTURE.after, after) };
};

describe('the difference that the architecture form has to show', () => {
	it('refuses a part that is changed and looks the same on both sides', async () => {
		for (const kind of ['changed', 'affected']) {
			assert.match(
				(await problemsWith(withBoth({ kind, detail: 'Checks the code.' }))).join('\n'),
				new RegExp(`architecture\\.after\\.nodes\\[0\\]: is ${kind}, and .* same on both sides`),
				kind,
			);
		}
	});

	it('takes a part whose own words, shape or arrows differ', async () => {
		const [arrow] = ARCHITECTURE.after.edges;
		const moved = withBoth({ kind: 'changed' });

		for (const [before, after] of [
			[{ detail: 'Reads one line.' }, { detail: 'Reads two.' }],
			[{ label: 'A' }, { label: 'C' }],
			[{ shape: 'function' }, { shape: 'process' }],
		]) {
			assert.deepEqual(
				await problemsWith(withBoth({ kind: 'changed', ...before }, { kind: 'changed', ...after })),
				[],
			);
		}

		assert.deepEqual(
			await problemsWith({ ...moved, before: { ...moved.before, edges: [{ ...arrow, label: 'Reads' }] } }),
			[],
		);
	});

	it('wants another detail on each side of a part whose code stays and whose result differs', async () => {
		assert.match(
			(await problemsWith(withBoth({ kind: 'affected' }, { kind: 'affected', shape: 'process' }))).join('\n'),
			/after\.nodes\[0\]: is affected, .*`detail`/,
		);
		assert.deepEqual(
			await problemsWith(
				withBoth({ kind: 'affected', detail: 'Reports an error.' }, { kind: 'affected', detail: 'Warns.' }),
			),
			[],
		);
	});

	it('refuses a part that is called the same and differs', async () => {
		assert.match(
			(
				await problemsWith(
					withBoth({ kind: 'context', detail: 'Reads one line.' }, { kind: 'context', detail: 'Reads two.' }),
				)
			).join('\n'),
			/after\.nodes\[0\]: is context, .*`changed`.*`affected`/,
		);
	});

	it('refuses two sides that draw the same picture', async () => {
		assert.match(
			(await problemsWith(withBoth({ kind: 'context' }))).join('\n'),
			/architecture\.after: draws the same picture as `before`/,
		);
	});

	it('refuses kinds that contradict each other', async () => {
		for (const [before, after] of [
			['context', 'new'],
			['new', 'new'],
			['removed', 'changed'],
			['changed', 'context'],
		]) {
			assert.match(
				(await problemsWith(withBoth({ kind: before }, { kind: after, detail: 'Other.' }))).join('\n'),
				/after\.nodes\[0\]\.kind: /,
				`${before} and ${after}`,
			);
		}

		const { before } = withBoth({ kind: 'changed' });

		assert.match(
			(await problemsWith({ before: { ...before, nodes: [before.nodes[1]], edges: [] } })).join('\n'),
			/after\.nodes\[0\]\.kind: is changed, .*only in `after`/,
		);
	});

	it('takes a part that replaces another one', async () => {
		assert.deepEqual(await problemsWith(withBoth({ kind: 'removed' }, { kind: 'new' })), []);
	});

	it('refuses a walk in which no step differs', async () => {
		const walk = ARCHITECTURE.walk.map((step) => ({ ...step, after: step.before }));

		assert.match(
			(await problemsWith({ walk })).join('\n'),
			/architecture\.walk: says the same before and after in every step/,
		);
	});
});
