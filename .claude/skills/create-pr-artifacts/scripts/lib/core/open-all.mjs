// Opens several things that have to be closed again, such as pages of the browser.

/**
 * Opens things at the same time, and waits for every one of them. When one cannot open, the others are closed again.
 *
 * @template {{ close: () => Promise<unknown> }} T
 * @param {(() => Promise<T>)[]} openers What opens each.
 * @returns {Promise<T[]>} The opened things, in the same order, for the caller to close.
 * @throws {unknown} What the first opener that failed threw.
 */
export async function openAll(openers) {
	const outcomes = await Promise.allSettled(openers.map((open) => open()));
	const failed = outcomes.find(({ status }) => status === 'rejected');

	if (failed) {
		await closeAll(outcomes.filter(({ status }) => status === 'fulfilled').map(({ value }) => value));

		throw failed.reason;
	}

	return outcomes.map(({ value }) => value);
}

/**
 * Closes things at the same time.
 *
 * @param {{ close: () => Promise<unknown> }[]} opened The things.
 */
export async function closeAll(opened) {
	await Promise.all(opened.map((thing) => thing.close()));
}
