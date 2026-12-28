// Says in a sentence or two what a performance comparison found, for a reader who stops there.
import { median } from '../../lib/measure/series.mjs';
import { FORMATS, SMALLEST_SHARE, isClear, isUnchanged, shareOf } from './figures.mjs';
import { total } from './sizes.mjs';

/** Joins names as a sentence does. */
const listed = (names) => new Intl.ListFormat('en-CA').format(names);

/** Opens a sentence with a capital, unless it opens with code. */
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/** Says how much a figure changed. */
function describeChange(before, after, [less, more]) {
	const share = shareOf(before, after);
	const word = after < before ? less : more;

	return Number.isFinite(share) ? `${share < 10 ? share.toFixed(1) : Math.round(share)}% ${word}` : `up from 0`;
}

/** Says which figures are clearly apart, or stay the same, in one sentence for each measurement. */
function describeRuns(series, isSingle) {
	return Object.entries(Object.groupBy(series, ({ group }) => group)).map(([group, figures]) => {
		const said = figures.map((figure) => {
			const [before, after] = [median(figure.base), median(figure.head)];

			return isUnchanged(figure)
				? `${figure.name} stays at ${FORMATS[figure.unit](after)}`
				: `${figure.name} is ${describeChange(before, after, ['lower', 'higher'])}`;
		});

		return `${isSingle ? capital(listed(said)) : `${group}: ${listed(said)}`}.`;
	});
}

/** Says how the size of a set of files changed. Returns nothing when it was not measured. */
function describeSize(name, pair) {
	if (!pair) {
		return [];
	}

	const [before, after] = [total(pair.base.groups, 'gzip'), total(pair.head.groups, 'gzip')];

	return before === after || shareOf(before, after) < SMALLEST_SHARE
		? [`${name}: the same size.`]
		: [`${name}: ${describeChange(before, after, ['smaller', 'larger'])}, compressed.`];
}

/**
 * Says what was found: first what is clearly different, then what is not, then the sizes.
 *
 * @param {import('./performance.mjs').Measurement} measurement What was measured.
 * @returns {string} For example `Start: Time is 50% lower. No clear difference: Peak memory. Built files: 0.6% larger, compressed.`.
 */
export function describeVerdict({ built, pageLoad, pageRuns, timings }) {
	const main = [...timings, ...pageRuns].filter(({ around }) => !around);
	const { known = [], unclear = [] } = Object.groupBy(main, (series) =>
		isClear(series) || isUnchanged(series) ? 'known' : 'unclear',
	);
	const isSingle = new Set(main.map(({ group }) => group)).size === 1;
	const names = [...new Set(unclear.map(({ group, name }) => (isSingle ? name : `${name} (${group})`)))];

	return [
		...describeRuns(known, isSingle),
		...(names.length > 0
			? [`No clear difference: ${names.join(names.some((name) => name.includes(',')) ? '; ' : ', ')}.`]
			: []),
		...describeSize('Built files', built),
		...describeSize('First load', pageLoad),
	].join(' ');
}
