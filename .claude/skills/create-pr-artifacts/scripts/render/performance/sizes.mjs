// Draws the sizes of files on both commits: by kind, and for each file that changed.
import { renderFold, renderSection } from '../parts/section.mjs';
import { escapeHtml, plural, scrollable } from '../text/html.mjs';
import { formatBytes, formatChange, sayPair, toneOf } from './figures.mjs';

/** The most files listed one by one. */
const MAX_FILES = 5;

/** Styles of the size charts. */
export const SIZES_STYLE = `
.head-row{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;margin-bottom:12px}
.bar--base{box-sizing:border-box;border:2px solid var(--older)}.bar--head{background:var(--tone)}
.bars{display:grid;gap:12px;margin-bottom:12px}
tbody th{font-weight:400}
.group{display:grid;grid-template-columns:104px minmax(0,1fr);gap:0 12px;align-items:center}
.group h3{font-size:13px;font-weight:600}
.pair{display:grid;gap:2px;border-left:1px solid var(--muted)}
.line{display:flex;align-items:center;gap:7px;font-size:13px;font-variant-numeric:tabular-nums;padding-right:64px}
.bar{height:16px;border-radius:0 4px 4px 0;width:var(--w);min-width:1px;flex:none}
.line span{white-space:nowrap}
#unit-raw:checked~.head-row [for="unit-raw"],#unit-gzip:checked~.head-row [for="unit-gzip"]{background:var(--card);border-color:var(--muted);color:var(--fg)}
#unit-raw:focus-visible~.head-row [for="unit-raw"],#unit-gzip:focus-visible~.head-row [for="unit-gzip"]{outline:2px solid var(--accent)}
#unit-raw:checked~.bars--gzip,#unit-gzip:checked~.bars--raw{display:none}
.delta{display:grid;grid-template-columns:1fr 1fr;min-width:180px}
.delta i{height:12px;margin-top:4px;width:var(--w);min-width:2px;background:var(--tone)}
.delta .less{justify-self:end;border-radius:4px 0 0 4px}
.delta .more{grid-column:2;border-radius:0 4px 4px 0}
.change--better{color:var(--better)}.change--worse{color:var(--worse)}
@media (max-width:600px){.files tr>:nth-child(2){display:none}.group{grid-template-columns:1fr}}
@media (forced-colors:active){.bar,.delta i{forced-color-adjust:none}:where(#unit-raw:checked~.head-row [for="unit-raw"],#unit-gzip:checked~.head-row [for="unit-gzip"]){outline:2px solid Highlight;outline-offset:-2px}}
`;

/** Adds up one unit over every group. */
export function total(groups, unit) {
	return Object.values(groups).reduce((sum, size) => sum + size[unit], 0);
}

/** Renders base and head bars for each kind of file, all on one scale. */
function renderBars(base, head, unit) {
	const names = [...new Set([...Object.keys(base), ...Object.keys(head)])];
	const size = (groups, name) => groups[name]?.[unit] ?? 0;
	const scale = Math.max(1, ...names.flatMap((name) => [size(base, name), size(head, name)]));
	const line = (side, name, bytes, said) =>
		`<div class="line" data-tip="${escapeHtml(`${name}, ${side === 'base' ? 'before' : 'after'}: ${bytes.toLocaleString('en-CA')} bytes`)}"><div class="bar bar--${side}" style="--w:${((bytes / scale) * 100).toFixed(2)}%"></div><span>${said}</span></div>`;
	const groups = names
		.sort((a, b) => size(head, b) - size(head, a))
		.map((name) => {
			const sizes = [size(base, name), size(head, name)];
			const [before, after] = sayPair(sizes, formatBytes);

			return `<div class="group"><h3>${name}</h3><div class="pair tone--${toneOf(...sizes)}">${line('base', name, sizes[0], before)}${line('head', name, sizes[1], after)}</div></div>`;
		});

	return `<div class="bars bars--${unit}">${groups.join('')}</div>`;
}

/**
 * Renders the size chart with a switch between compressed and stored size, and its table.
 *
 * @param {string} heading Heading of the card.
 * @param {Record<string, { raw: number, gzip: number }>} base Size of each kind of file before.
 * @param {Record<string, { raw: number, gzip: number }>} head Size of each kind of file after.
 * @returns {string} HTML.
 */
export function renderSizes(heading, base, head) {
	const names = [...new Set([...Object.keys(base), ...Object.keys(head)])];
	const cells = (name, unit) =>
		sayPair(
			[base, head].map((groups) => groups[name]?.[unit] ?? 0),
			formatBytes,
		).map((said) => `<td class="num">${said}</td>`);
	const rows = names.map(
		(name) =>
			`<tr><th scope="row">${name}</th>${['gzip', 'raw'].flatMap((unit) => cells(name, unit)).join('')}</tr>`,
	);

	const table = `<div class="scroll"${scrollable(heading)}><table><thead><tr><th>Kind</th><th class="num">Before, gzip</th><th class="num">After, gzip</th><th class="num">Before, raw</th><th class="num">After, raw</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`;

	return renderSection(
		heading,
		`<input class="sr" type="radio" name="unit" id="unit-gzip" aria-label="Size of the files: Compressed" checked><input class="sr" type="radio" name="unit" id="unit-raw" aria-label="Size of the files: Uncompressed"><div class="head-row"><div class="tabs"><label for="unit-gzip">Compressed</label><label for="unit-raw">Uncompressed</label></div></div>${renderBars(base, head, 'gzip')}${renderBars(base, head, 'raw')}${renderFold('The same as a table', table)}`,
	);
}

/** Pairs a file that only base has with one that only head has, when one folder's name is all that differs. */
function joinRenamedFolders(files) {
	const joined = new Map();

	for (const old of files.filter(({ head }) => head === 0)) {
		const folders = old.name.split('/');

		for (const added of files.filter((file) => file.base === 0 && !joined.has(file))) {
			const others = added.name.split('/');
			const differing = folders.flatMap((folder, index) => (folder === others[index] ? [] : index));

			if (others.length === folders.length && differing.length === 1 && differing[0] < folders.length - 1) {
				const name = folders.with(differing[0], '*').join('/');

				joined.set(added, { ...added, name, base: old.base }).set(old, null);
				break;
			}
		}
	}

	return files.flatMap((file) => (joined.has(file) ? (joined.get(file) ?? []) : file));
}

/** Joins files of one folder and type whose names exist on one side only, when both sides have such files. */
function joinRenamed(files) {
	const groupOf = ({ name }) =>
		`${name.replace(/[^/]*$/, '')}*${/(?:\.(?:test|spec))?\.[^./]+$/.exec(name)?.[0] ?? ''}`;
	const unpaired = files.filter((file) => file.base === 0 || file.head === 0 || file.name === groupOf(file));
	const renamed = Object.entries(Object.groupBy(unpaired, groupOf)).filter(
		([, group]) => group.some(({ base }) => base === 0) && group.some(({ head }) => head === 0),
	);
	const joined = renamed.map(([name, group]) => {
		const sum = (side) => group.reduce((total, file) => total + file[side], 0);
		const count = (side) => group.filter((file) => file[side] > 0).reduce((total, file) => total + file.count, 0);

		return { name, base: sum('base'), head: sum('head'), count: Math.max(count('base'), count('head')) };
	});

	return [...files.filter((file) => !renamed.some(([, group]) => group.includes(file))), ...joined];
}

/**
 * Lists the files whose compressed size changed, the largest change first. Files that a build renames on
 * every change cannot be paired one by one, so they are compared together.
 *
 * @param {Record<string, { gzip: number, count: number }>} base Files of the base commit.
 * @param {Record<string, { gzip: number, count: number }>} head Files of the head commit.
 * @returns {{ name: string, base: number, head: number, count: number }[]} The changed files.
 */
export function changedFiles(base, head) {
	const files = [...new Set([...Object.keys(base), ...Object.keys(head)])].map((name) => ({
		name,
		base: base[name]?.gzip ?? 0,
		head: head[name]?.gzip ?? 0,
		count: Math.max(base[name]?.count ?? 0, head[name]?.count ?? 0),
	}));

	return joinRenamed(joinRenamedFolders(files))
		.filter((file) => file.base !== file.head)
		.sort((a, b) => Math.abs(b.head - b.base) - Math.abs(a.head - a.base));
}

/** Describes a file's change, naming one that exists on one side only. */
function describeFile(base, head) {
	const change = formatChange(base, head);

	if (base === 0) {
		return `${change}, new`;
	}

	return head === 0 ? `−${formatBytes(base)}, removed` : change;
}

/**
 * Renders the change of each file as a bar to the left (smaller) or right (larger).
 *
 * @param {ReturnType<typeof changedFiles>} files The changed files, the largest change first.
 * @returns {string} HTML, empty unless several files changed.
 */
export function renderFiles(files) {
	if (files.length < 2) {
		return '';
	}

	const shown = files.slice(0, MAX_FILES);
	const scale = Math.max(...shown.map(({ base, head }) => Math.abs(head - base)));
	const rows = shown.map(({ name, base, head, count }) => {
		const width = ((Math.abs(head - base) / scale) * 100).toFixed(1);
		const bar = `<div class="delta" aria-hidden="true"><i class="${head < base ? 'less' : 'more'} tone--${toneOf(base, head)}" style="--w:${width}%"></i></div>`;
		const label = `<code translate="no">${escapeHtml(name)}</code>${count > 1 ? ` <span class="muted">(${count} files)</span>` : ''}`;

		const [before, after] = sayPair([base, head], formatBytes);

		return `<tr data-tip="${escapeHtml(`Before ${before}, after ${after}`)}"><th scope="row">${label}</th><td>${bar}</td><td class="num"><span class="change change--${toneOf(base, head)}">${describeFile(base, head)}</span></td></tr>`;
	});
	const more = files.length - shown.length;

	const table = `<div class="scroll"${scrollable('Files that changed most')}><table><thead><tr><th>File</th><th>Smaller ← → larger</th><th class="num">Change</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`;

	return renderSection(
		'Files that changed most, compressed',
		`${table}${more > 0 ? `<p class="muted">${plural(more, 'more file')} changed by less.</p>` : ''}`,
		{ className: 'files' },
	);
}
