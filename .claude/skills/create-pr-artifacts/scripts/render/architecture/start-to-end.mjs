// Shows what goes into a flow of data and what comes out of it before and after the change, in the form that the data has.
import { shownFace } from '../diagram/diagram.mjs';
import { markSamples, renderLines, signLine } from '../diagram/sample.mjs';
import { escapeHtml, scrollable } from '../text/html.mjs';

/** A line that names a value, as in JSON, in YAML or in the head of a request. */
const NAMED = /^(\s*(?:- )?)("[^"]+"|[\w$.-]+)(:(?:\s.*|))$/;

/** The first line of a request, and that of an answer. */
const MESSAGE = /^(?:(?:GET|POST|PUT|PATCH|DELETE|HEAD) \/\S*|(?:HTTP\/[\d.]+ )?[1-5]\d\d [A-Z]\w+)/;

/** Style of the strip. */
export const ENDS_STYLE = `
.ends{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:10px;margin:12px 0 16px}
.ends>div{display:grid;gap:6px;align-content:start;min-width:0;padding:10px 12px;border:1px solid var(--line);border-top:3px solid var(--muted);border-radius:8px}
.ends .ends-after{border-top-color:var(--fg)}
.ends h3 span{color:var(--muted);font-weight:400}
.ends :is(td,th){padding:3px 8px;font:13px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;white-space:nowrap}
.ends .sign{width:1ch;padding-right:0}
`;

/** A number whose digits are grouped by commas, such as `1,234`. */
const GROUPED = /(?<![\d,])\d{1,3}(?:,\d{3})+(?![\d,])/g;

/**
 * Returns the cells of each line when all of them are the rows of one table.
 *
 * @param {string[]} texts The lines.
 * @returns {string[][] | null} The cells, or `null` for anything else.
 */
function cellsOf(texts) {
	for (const [separator, isPlain] of [
		// Two of them are the "or" of code.
		[/\s*(?<!\|)\|(?!\|)\s*/, () => true],
		// A comma with a space after it, or beside a name or a bracket, is part of a sentence or of code.
		[',', (text) => !/, |[:{}[\]()]/.test(text) && texts.some((other) => other.replace(GROUPED, '').includes(','))],
	]) {
		const rows = texts.map((text) => text.replace(/^\s*\|\s*|\s*\|\s*$/g, '').split(separator));

		if (
			rows.length > 1 &&
			rows[0].length > 1 &&
			texts.every(isPlain) &&
			rows.every((row) => row.length === rows[0].length)
		) {
			return rows;
		}
	}

	return null;
}

/** Renders rows as a table, of which the first one names the columns. */
function renderTable(rows, lines, name) {
	const cells = rows.map((row, index) => {
		const { change = '' } = lines[index];
		const tag = index === 0 ? 'th' : 'td';

		return `<tr${change && ` class="${change}"`}><td class="sign">${escapeHtml(signLine({ text: '', change: change || undefined }).trim())}</td>${row.map((cell) => `<${tag}>${escapeHtml(cell)}</${tag}>`).join('')}</tr>`;
	});

	return `<div class="scroll"${scrollable(name)}><table>${cells.join('')}</table></div>`;
}

/** Renders lines with the name of each value, and the first line of a request or an answer, in bold. */
function renderNamed(lines) {
	return renderLines(lines, (text, index) => {
		if (index === 0 && MESSAGE.test(text)) {
			return `<b>${escapeHtml(text)}</b>`;
		}

		const [, indent, name, rest] = NAMED.exec(text) ?? [];

		return name ? `${indent}<b>${escapeHtml(name)}</b>${escapeHtml(rest)}` : escapeHtml(text);
	});
}

/** Renders one version of a sample as a table when it is one, and as text otherwise. */
function renderForm(lines, name) {
	if (lines.length === 0) {
		return '<p class="muted">Nothing.</p>';
	}

	const rows = cellsOf(lines.map(({ text }) => text));

	return rows ? renderTable(rows, lines, name) : renderNamed(lines);
}

/**
 * Renders what goes in and what comes out before and after.
 *
 * @param {import('../diagram/diagram.mjs').Merged['nodes']} nodes The boxes.
 * @param {{ start: string, end: string }} [ends] The boxes where the data starts and ends, if the flow has them.
 * @returns {string} HTML, which is empty unless both boxes hold data.
 */
export function renderStartToEnd(nodes, ends) {
	const [start, end] = [ends?.start, ends?.end].map((id) => nodes.find((node) => node.id === id));

	if (![start, end].every((node) => node?.faces.some((face) => face?.sample))) {
		return '';
	}

	const panel = (heading, node, lines, style = '') =>
		`<div${style}><h3>${heading} <span>${escapeHtml(shownFace(node).label)}</span></h3>${renderForm(lines, heading)}</div>`;
	const [earlierIn, laterIn] = markSamples(start.faces);
	const [out, outNow] = markSamples(end.faces);
	const isSameInput = [...earlierIn, ...laterIn].every(({ change }) => !change) && start.faces.every(Boolean);

	return `<div class="ends">${
		isSameInput
			? panel('What goes in', start, laterIn)
			: panel('What went in before', start, earlierIn) + panel('What goes in after', start, laterIn)
	}${panel('What came out before', end, out)}${panel('What comes out after', end, outNow, ' class="ends-after"')}</div>`;
}
