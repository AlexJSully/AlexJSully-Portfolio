// Renders what was measured on the base and head commits: sizes, speed, memory, and counts.
import { median } from '../../lib/measure/series.mjs';
import { escapeHtml, inlineCode, plural, renderPage } from '../page.mjs';
import {
	FORMATS,
	TONE_STYLE,
	formatBytes,
	formatRange,
	isClear,
	isUnchanged,
	renderBadge,
	renderRunsBadge,
} from './figures.mjs';
import { METHOD_STYLE, renderMethods, renderRepeat } from './method.mjs';
import { RUNS_STYLE, renderRuns } from './runs.mjs';
import { SIZES_STYLE, changedFiles, renderFiles, renderSizes, total } from './sizes.mjs';
import { describeVerdict } from './verdict.mjs';

const STYLE = `
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:14px}
.stat{display:grid;gap:12px;align-content:start}
.stat h2{margin:0}
.stat strong{font-size:24px;line-height:1.2;letter-spacing:-.02em}
.legend{font-size:12px;padding:0 2px}
.legend span{display:inline-flex;align-items:center;gap:5px}
tbody th{font-weight:400}
${TONE_STYLE}${METHOD_STYLE}${RUNS_STYLE}${SIZES_STYLE}`;

/** What each colour means, in the order from best to worst. */
const LEGEND = [
	['', 'Before'],
	['tone--better', 'After, better'],
	['tone--worse', 'up to 10% worse'],
	['tone--bad', 'worse by more'],
	['tone--same', 'no clear difference, or neither better nor worse'],
]
	.map(([tone, text]) => `<span><i class="key ${tone}"></i>${text}</span>`)
	.join('');

/** Renders one figure of a card: its value after the change, its value before, and how they compare. */
function renderStat(label, after, before, badge) {
	return `<div><p class="muted">${label}</p><div class="row"><strong>${after}</strong><span class="muted">was ${before}</span>${badge}</div></div>`;
}

/** Renders the total size of one set of files. */
function renderSizeStat(label, base, head) {
	const [before, after] = [total(base, 'gzip'), total(head, 'gzip')];

	return renderStat(
		label,
		formatBytes(after),
		formatBytes(before),
		renderBadge(before, after, ['smaller', 'larger']),
	);
}

/** Renders the median of repeated runs, or both ranges when the runs support no difference. */
function renderRunsStat(series) {
	const format = FORMATS[series.unit];
	const show = isClear(series) ? (values) => format(median(values)) : (values) => formatRange(values, format);

	return renderStat(inlineCode(series.name), show(series.head), show(series.base), renderRunsBadge(series));
}

/** Renders one card of figures. */
function renderCard(heading, stats) {
	return `<section class="card stat"><h2>${heading}</h2>${stats.join('')}</section>`;
}

/** Says how many runs are behind the figures. */
function describeSample(runs) {
	const counts = runs.map(({ head }) => head.length);
	const [low, high] = [Math.min(...counts), Math.max(...counts)];

	return `Each figure measured in runs is the median of ${low === high ? low : `${low} to ${high}`} on each commit, or their range where it is not clear.`;
}

/**
 * What was measured.
 *
 * @typedef {object} Measurement
 * @property {{ folder: string, base: ReturnType<typeof import('../../lib/measure/measure-sizes.mjs').measureFolder>, head: ReturnType<typeof import('../../lib/measure/measure-sizes.mjs').measureFolder> } | null} built Sizes of the built files.
 * @property {{ path: string, at: string, base: Awaited<ReturnType<typeof import('../../lib/measure/measure-sizes.mjs').measurePageLoad>>, head: Awaited<ReturnType<typeof import('../../lib/measure/measure-sizes.mjs').measurePageLoad>> } | null} pageLoad What one page downloads, at which size.
 * @property {import('../../lib/measure/series.mjs').Series[]} pageRuns What that page costs in the browser.
 * @property {boolean} [isAsked] Whether the data file picked the figures of the page.
 * @property {import('../../lib/measure/series.mjs').Series[]} timings What the commands and requests that were asked for cost.
 * @property {{ path: string, text: string }[]} added Files added to both commits to measure them.
 * @property {import('./method.mjs').Method[]} methods How the page, the commands and the requests were measured.
 * @property {import('../../lib/project/detect-app.mjs').App} app How both commits were built and served.
 * @property {string | null} served Folder that was served as plain files, or `null` when a command served the page.
 * @property {string} machine The computer, and the version of each tool that ran.
 * @property {string[]} notes What was not measured, and why.
 */

/**
 * Returns whether there is something to show: a size that differs, a page that is clearly faster, slower, lighter or
 * heavier, or any figure, command or request that was asked for.
 *
 * @param {Measurement} measurement What was measured.
 * @returns {boolean} `false` when there is nothing to show.
 */
export function hasDifference({ built, pageLoad, pageRuns, timings, isAsked }) {
	return timings.length > 0 || isAsked || pageRuns.some(isClear) || sizesDiffer(built) || sizesDiffer(pageLoad);
}

/**
 * Returns whether some file, or the total, has another size on the other commit.
 *
 * @param {Measurement['built'] | Measurement['pageLoad']} pair The sizes, or `null` when they were not measured.
 * @returns {boolean} `false` when both commits have the same sizes.
 */
export function sizesDiffer(pair) {
	if (!pair) {
		return false;
	}

	const { base, head } = pair;

	return (
		['raw', 'gzip'].some((unit) => total(base.groups, unit) !== total(head.groups, unit)) ||
		Boolean(base.files && changedFiles(base.files, head.files).length)
	);
}

/**
 * Says the main figures in words, for the person who decides whether to publish them.
 *
 * @param {Measurement} measurement What was measured.
 * @returns {string} For example `Start: Time 20 ms → 12 ms; compressed built files 1.2 kB → 1.4 kB`.
 */
export function describeMeasurement({ built, pageLoad, pageRuns, timings }) {
	const sizes = [
		['built files', built],
		['first load', pageLoad],
	]
		.filter(([, pair]) => pair)
		.map(
			([name, { base, head }]) =>
				`compressed ${name} ${formatBytes(total(base.groups, 'gzip'))} → ${formatBytes(total(head.groups, 'gzip'))}`,
		);
	const groups = Object.groupBy(
		[...timings, ...pageRuns].filter(({ around }) => !around),
		({ group }) => group,
	);
	const runs = Object.entries(groups).map(([group, figures]) => {
		const described = figures.map((series) => {
			const [before, after] = [series.base, series.head].map((values) => FORMATS[series.unit](median(values)));

			if (isUnchanged(series)) {
				return `${series.name} stays ${after}`;
			}

			return `${series.name} ${isClear(series) ? `${before} → ${after}` : 'shows no clear difference'}`;
		});

		return `${group}: ${described.join(', ')}`;
	});

	return [...runs, ...sizes].join('; ');
}

/** Returns the conditions that hold for the whole page, with their descriptions as HTML. */
function conditionsOf({ built, pageLoad, pageRuns, timings, app, machine }) {
	const conditions = [];
	const command = app.build && `<code>${escapeHtml(app.build)}</code>`;

	if (built) {
		const where = built.folder ? `<code>${escapeHtml(built.folder)}</code>` : 'the site folder';

		conditions.push([
			'Built files',
			`Every file in ${where}, without source maps${command ? `, after ${command}` : ''}`,
		]);
	} else if (command) {
		conditions.push(['Built with', command]);
	}

	if (pageLoad) {
		conditions.push([
			'First load',
			`Files that <code>${escapeHtml(pageLoad.path)}</code> downloads from its own server with an empty cache, at ${pageLoad.at}`,
		]);
	}

	if (built || pageLoad) {
		conditions.push([
			'Compressed',
			'Each file by itself with gzip at level 9, then added up. A server or CDN may compress differently',
		]);
	}

	if (pageRuns.length > 0) {
		conditions.push(['Network', 'The server is on the same computer, so a visitor waits longer than these times']);
	}

	if (pageRuns.length + timings.length > 0) {
		conditions.push([
			'Comparison',
			'The commits took turns, so a busy moment affects both. A difference counts only when every run of one commit is above every run of the other',
		]);
	}

	return [...conditions, ['Computer and tools', escapeHtml(machine)]];
}

/** Renders the card with the total sizes. */
function renderSizeCard({ built, pageLoad }) {
	const stats = [];

	if (built) {
		stats.push(renderSizeStat('Built files', built.base.groups, built.head.groups));
	}

	if (pageLoad) {
		const { path, base, head } = pageLoad;
		const files =
			base.requests === head.requests ? '' : `, ${plural(head.requests, 'file')} (was ${base.requests})`;

		stats.push(renderSizeStat(`First load of <code>${escapeHtml(path)}</code>${files}`, base.groups, head.groups));
	}

	return stats.length > 0 ? renderCard('Size, compressed', stats) : '';
}

/** Renders the charts of the built files, or of the first load where no built files were found. */
function renderSizeCharts({ built, pageLoad }) {
	if (built) {
		const files = changedFiles(built.base.files, built.head.files);

		return renderSizes('Built files by kind', built.base.groups, built.head.groups) + renderFiles(files);
	}

	return pageLoad ? renderSizes('First load by kind', pageLoad.base.groups, pageLoad.head.groups) : '';
}

/**
 * Renders the performance comparison.
 *
 * @param {import('../page.mjs').PullRequest} pr The pull request.
 * @param {string} note What the change does that could affect size, speed, or memory.
 * @param {Measurement} measurement What was measured.
 * @returns {string} HTML.
 */
export function renderPerformance(pr, note, measurement) {
	const { built, pageRuns, timings, methods, added, app, served, notes } = measurement;
	const runs = [...timings, ...pageRuns];
	const groups = Object.groupBy(
		runs.filter(({ around }) => !around),
		({ group }) => group,
	);
	const cards = Object.entries(groups).map(([group, figures]) =>
		renderCard(inlineCode(group), figures.map(renderRunsStat)),
	);
	const sample = runs.length > 0 ? `<p>${describeSample(runs)}</p>` : '';
	const body = [
		`<div class="stats">${cards.join('')}${renderSizeCard(measurement)}</div>`,
		`<div class="legend muted"><div class="row">${LEGEND}</div>${sample}</div>`,
		renderRuns(runs),
		renderSizeCharts(measurement),
		renderMethods(pr, methods, added, runs, conditionsOf(measurement)),
		renderRepeat(pr, app, methods, added, { built: built?.folder ?? null, served }),
	];

	return renderPage(pr, {
		kind: 'Performance',
		heading: pr.title,
		summary: describeVerdict(measurement),
		detail: note,
		style: STYLE,
		body: body.join(''),
		notes,
	});
}
