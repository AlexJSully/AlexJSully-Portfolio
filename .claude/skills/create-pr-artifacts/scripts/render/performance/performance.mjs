// Renders what was measured on the base and head commits: sizes, speed, memory, and counts.
import { posix } from 'node:path';
import { median } from '../../lib/measure/series.mjs';
import { readCommandLine } from '../../lib/pull-request/forms/command-line.mjs';
import { renderChip } from '../colours/chip.mjs';
import { renderPage } from '../page/page.mjs';
import { RECORDED } from '../page/sources.mjs';
import { renderSection } from '../parts/section.mjs';
import { escapeHtml, inlineCode, plural } from '../text/html.mjs';
import {
	TONE_STYLE,
	formatBytes,
	formatOf,
	formatRange,
	isClear,
	isUnchanged,
	keepTogether,
	renderBadge,
	renderName,
	renderRunsBadge,
	sayName,
	sayPair,
	sayRuns,
	sayRunsShare,
} from './figures.mjs';
import { METHOD_STYLE, renderMethods, repeatMeasurement } from './method.mjs';
import { renderRequests } from './requests.mjs';
import { RUNS_STYLE, renderFigures, renderTable } from './runs.mjs';
import { SIZES_STYLE, changedFiles, renderFiles, renderSizes, total } from './sizes.mjs';
import { describeVerdict, headVerdict } from './verdict.mjs';

const STYLE = `
.summary{display:flex;flex-wrap:wrap;gap:14px}
.summary>.stat{flex:1 1 300px}
.stat .section-body{display:grid;gap:12px;align-content:start}
.summary>.stat--wide{flex-basis:100%}
.stat--wide .figures{grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr))}
.stat strong{font-size:24px;line-height:1.2;letter-spacing:-.02em}
.stat .from{font-size:13px}
.legend{display:grid;gap:4px;font-size:13px;padding:0 2px}
.legend span{display:inline-flex;align-items:center;gap:5px}
tbody th{font-weight:400}
${TONE_STYLE}${METHOD_STYLE}${RUNS_STYLE}${SIZES_STYLE}`;

/** The most figures of a card that shares its row with others. */
const MOST_IN_COLUMN = 3;

/** What each colour means. */
const COLOURS = [
	['', 'Before'],
	['tone--better', 'After, better'],
	['tone--worse', 'After, worse'],
	['tone--same', 'After, with no clear difference, or neither better nor worse'],
];

/** Explains the colours that some charts use. */
const renderColours = (charts) =>
	COLOURS.filter(([tone]) => charts.includes(tone))
		.map(([tone, text]) => `<span><i class="key ${tone}"></i>${text}</span>`)
		.join('');

/** Renders one figure of a card: its value after the change, its value before, and how they compare. */
function renderStat(label, after, before, badge) {
	return `<div><p class="muted">${label}</p><div class="row"><strong>${keepTogether(after)}</strong><span class="muted">was ${keepTogether(before)}</span>${badge}</div></div>`;
}

/** Renders the total size of one set of files. */
function renderSizeStat(label, base, head) {
	const sizes = [total(base, 'gzip'), total(head, 'gzip')];
	const [before, after] = sayPair(sizes, formatBytes);

	return renderStat(label, after, before, renderBadge(...sizes, ['smaller', 'larger']));
}

/** Renders one card of figures, with where they come from. */
function renderCard(heading, stats, from) {
	const width = stats.length > MOST_IN_COLUMN ? ' stat--wide' : '';

	return renderSection(heading, `<div class="figures">${stats.join('')}</div><p class="muted from">${from}</p>`, {
		className: `stat${width}`,
	});
}

/** Returns the files and folders that a command line runs, from the folder that it starts in. */
const filesRun = (line) =>
	readCommandLine(line).flatMap(({ files, folder }) =>
		files
			.filter(({ word, isFile }) => isFile || word.includes('/'))
			.map(({ word }) => posix.join(folder, word).replace(/^(?:\.\.\/)+|\/$/g, '')),
	);

/** Returns the names by which a command can run a file: its own, that without its ending, and that of its folder. */
function namesOf(path) {
	const { dir, name } = posix.parse(path);

	return [path, posix.join(dir, name), dir].filter(Boolean);
}

/** Returns whether a command runs one of the files that were written for the comparison. */
function runsAdded(target, added) {
	const names = added.flatMap(({ path }) => namesOf(path));

	return filesRun(target).some((file) => names.some((name) => `/${name}`.endsWith(`/${file}`)));
}

/** Says who took the figures of a card. */
function describeSource(figures, target, added) {
	const { own = [], outside = [] } = Object.groupBy(figures, ({ isOwn }) => (isOwn ? 'own' : 'outside'));
	const names = (list) => new Intl.ListFormat('en-CA').format(list.map(({ name }) => inlineCode(name)));
	const program = runsAdded(target, added)
		? 'a benchmark written for this comparison, whose source is at the end of the page'
		: "the project's own command";

	if (own.length === 0) {
		return 'Measured from outside, while the code ran.';
	}

	return outside.length === 0
		? `Printed by ${program}.`
		: `${names(own)}: printed by ${program}. ${names(outside)}: measured from outside.`;
}

/** Renders the card of one measurement: each figure now and before. Empty when it has only those of the whole program. */
function renderSummary(group, list, { methods, added }) {
	const figures = list.filter(({ around }) => !around);
	const { target = '', synthetic } = methods.find(({ name }) => name === group) ?? {};
	const mark = synthetic ? `${renderChip('made', 'Synthetic input')} ` : '';
	const stats = figures.map((series) =>
		renderStat(renderName(series), sayRuns(series, 'head'), sayRuns(series, 'base'), renderRunsBadge(series)),
	);

	return stats.length > 0 ? renderCard(inlineCode(group), stats, mark + describeSource(figures, target, added)) : '';
}

/** Says how many runs are behind the figures. */
function describeSample(runs) {
	const counts = runs.map(({ head }) => head.length);
	const [low, high] = [Math.min(...counts), Math.max(...counts)];

	return `Each dot is one run: point at it for its figure. The line is the median of the ${low === high ? low : `${low} to ${high}`} on each commit. Every scale starts at zero. A share such as "10% to 30% less" goes from the two runs that are closest to each other to the two that are farthest apart. Where the difference is not clear, the range stands in place of the median.`;
}

/**
 * What was measured.
 *
 * @typedef {object} Measurement
 * @property {{ folder: string, base: ReturnType<typeof import('../../lib/measure/measure-sizes.mjs').measureFolder>, head: ReturnType<typeof import('../../lib/measure/measure-sizes.mjs').measureFolder> } | null} built Sizes of the built files.
 * @property {{ path: string, at: string, base: Awaited<ReturnType<typeof import('../../lib/measure/measure-sizes.mjs').measurePageLoad>>, head: Awaited<ReturnType<typeof import('../../lib/measure/measure-sizes.mjs').measurePageLoad>> } | null} pageLoad What one page downloads, at which size.
 * @property {import('../../lib/measure/series.mjs').Series[]} pageRuns What that page costs in the browser.
 * @property {import('../../lib/measure/measure-page.mjs').OtherRequest[]} [pageRequests] The requests of that page that differ.
 * @property {boolean} [isAsked] Whether the data file picked the figures of the page.
 * @property {import('../../lib/measure/series.mjs').Series[]} timings What the commands and requests that were asked for cost.
 * @property {{ path: string, text: string }[]} added Files added to both commits to measure them.
 * @property {import('./method.mjs').Method[]} methods How the page, the commands and the requests were measured.
 * @property {import('../../lib/project/detect-app.mjs').App} app How both commits were built and served.
 * @property {string | null} served Folder that was served as plain files, or `null` when a command served the page.
 * @property {string} machine The system, and the version of each tool that ran.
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
				`compressed ${name} ${sayPair([total(base.groups, 'gzip'), total(head.groups, 'gzip')], formatBytes).join(' → ')}`,
		);
	const groups = Object.groupBy(
		[...timings, ...pageRuns].filter(({ around }) => !around),
		({ group }) => group,
	);
	const runs = Object.entries(groups).map(([group, figures]) => {
		const described = figures.map((series) => {
			const [before, after] = [series.base, series.head].map((values) => formatOf(series)(median(values)));

			if (isUnchanged(series)) {
				return `${sayName(series)} stays ${after}`;
			}

			return `${sayName(series)} ${isClear(series) ? `${before} → ${after} (${sayRunsShare(series)})` : 'shows no clear difference'}`;
		});

		return `${group}: ${described.join(', ')}`;
	});

	return [...runs, ...sizes].join('; ');
}

/** Returns the conditions that hold for the whole page, with their descriptions as HTML. */
function conditionsOf({ built, pageLoad, pageRuns, timings, app }) {
	const conditions = [];
	const command = app.build && `<code translate="no">${escapeHtml(app.build)}</code>`;

	if (built) {
		const where = built.folder ? `<code translate="no">${escapeHtml(built.folder)}</code>` : 'the site folder';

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
			`Files that <code translate="no">${escapeHtml(pageLoad.path)}</code> downloads from its own server with an empty cache, at ${pageLoad.at}`,
		]);
	}

	if (built || pageLoad) {
		conditions.push([
			'Compressed',
			'Each file by itself with gzip at level 9, then added up. A server or CDN may compress differently.',
		]);
	}

	if (pageRuns.length > 0) {
		conditions.push(['Network', 'The server is on the same computer, so a visitor waits longer than these times.']);
	}

	if (pageRuns.length + timings.length > 0) {
		conditions.push([
			'Comparison',
			'The commits took turns, so a busy moment affects both. A difference counts only when every run of one commit is above every run of the other.',
		]);
	}

	return conditions;
}

/** Says what the scripts did on both commits. */
function describeRuns({ built, pageLoad, methods }) {
	const counts = methods.flatMap(({ runs }) => [runs.base, runs.head]);

	return [
		...(built ? ['Scripts built both commits, and added up the size of each built file.'] : []),
		...(pageLoad ? [`Scripts opened \`${pageLoad.path}\` on both commits, and added up what it downloads.`] : []),
		...(methods.length > 0
			? [
					`Scripts took ${plural(methods.length, 'measurement')} on both commits in turns, ${formatRange(counts, String)} times on each after one uncounted run.`,
				]
			: []),
	];
}

/** Says which of the data that was measured is synthetic. */
function describeSynthetic({ methods, added }) {
	const isSynthetic = methods.filter(({ synthetic }) => synthetic);

	return [
		...isSynthetic.map(({ name, input }) => `The input of ${name.includes('`') ? name : `"${name}"`}: ${input}`),
		...(added.length > 0
			? [
					`${added.map(({ path }) => `\`${path}\``).join(', ')}: written for this measurement and not part of the pull request.`,
				]
			: []),
	];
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

		stats.push(
			renderSizeStat(
				`First load of <code translate="no">${escapeHtml(path)}</code>${files}`,
				base.groups,
				head.groups,
			),
		);
	}

	return stats.length > 0 ? renderCard('Size, compressed', stats, 'Added up from the files of each commit.') : '';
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
 * @param {import('../page/page.mjs').PullRequest} pr The pull request.
 * @param {string} note What the change does that could affect size, speed, or memory.
 * @param {Measurement} measurement What was measured.
 * @returns {string} HTML.
 */
export function renderPerformance(pr, note, measurement) {
	const { built, pageRuns, pageRequests, timings, methods, added, app, served, machine, notes } = measurement;
	const runs = [...timings, ...pageRuns];
	const groups = Object.entries(Object.groupBy(runs, ({ group }) => group));
	const sample = runs.length > 0 ? `<p>${describeSample(runs)}</p>` : '';
	const figures = groups.map(([group, list]) => renderFigures(group, list)).join('');
	const sizes = renderSizeCharts(measurement);
	const body = [
		`<div class="summary" id="${RECORDED}">${groups.map(([group, list]) => renderSummary(group, list, measurement)).join('')}${renderSizeCard(measurement)}</div>`,
		figures,
		renderRequests(pageRequests),
		`<div class="legend muted"><div class="row">${renderColours(figures + sizes)}</div>${sample}${renderTable(runs)}</div>`,
		sizes,
	];

	return renderPage(pr, {
		kind: 'Performance',
		heading: headVerdict(measurement),
		summary: describeVerdict(measurement),
		detail: note,
		style: STYLE,
		body: body.join(''),
		notes,
		making: {
			ran: describeRuns(measurement),
			versions: machine,
			synthetic: describeSynthetic(measurement),
			details: renderMethods(pr, methods, added, runs, conditionsOf(measurement)),
			commands: repeatMeasurement(pr, app, methods, added, { built: built?.folder ?? null, served }),
			compare: 'Your times differ with your computer, so compare before with after, not with the figures here.',
		},
	});
}
