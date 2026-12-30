// Renders what a change does to data: the fields of each record, and where each one goes.
import { roomOf } from '../../lib/core/text/text-room.mjs';
import { compareRecord } from '../../lib/pull-request/record-changes.mjs';
import { linesOf } from '../../lib/runs/read-stages.mjs';
import { labelOf, shownFace } from '../diagram/diagram.mjs';
import { renderJump, renderVersions } from '../diagram/focus.mjs';
import { SAMPLE, renderSample } from '../diagram/sample.mjs';
import { renderSection } from '../parts/section.mjs';
import { escapeHtml, inlineCode, scrollable } from '../text/html.mjs';
import { STEPS } from './record-steps.mjs';

/** The sign, the word and the colour of each way in which a field changes. */
const STATUS = {
	same: ['', 'Same', ''],
	added: ['+', 'Added', 'added'],
	removed: ['−', 'Removed', 'removed'],
	renamed: ['~', 'Renamed', 'altered'],
	retyped: ['~', 'New type', 'altered'],
};

/** Style of the records and of the places they go to. */
export const DATA_STYLE = `
.fields{font-size:13px}
.about .fields :is(th,td){padding:5px 6px}
.fields caption{padding:0 0 4px;text-align:left;font-weight:600}
.fields th[scope=row]{font-weight:600;white-space:nowrap}
.fields .altered{color:var(--changed)}
.fields .is-same th,.fields .is-same td{color:var(--muted)}
.records{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,430px),1fr));gap:18px;align-items:start}
.linked{display:grid;gap:8px;margin-top:4px;padding-top:10px;border-top:1px solid var(--line)}
.linked .move{justify-self:start}
.flows{margin:0 0 16px;padding:0;list-style:none}
`;

/** Renders one version of a field. */
function renderField(field) {
	if (!field) {
		return '<td class="muted">none</td>';
	}

	return `<td><code translate="no">${escapeHtml(field.name)}</code>: <code translate="no">${escapeHtml(field.type)}</code></td>`;
}

/** Says what happens to the whole record. */
function describeRecord({ name, before, after }) {
	const change = [
		[!before, ', a new record'],
		[!after, ', a removed record'],
	].find(([applies]) => applies);

	return `${escapeHtml(name)}${change ? change[1] : ''}`;
}

/** Renders the fields of a record before and after, with what happens to each. */
function renderRecord(record) {
	const rows = compareRecord(record).map(({ status, before, after }) => {
		const [sign, word, tone] = STATUS[status];
		const alsoRetyped = status === 'renamed' && before.type !== after.type ? ', new type' : '';

		return `<tr class="is-${status}"><th scope="row" class="${tone}">${sign ? `${sign} ` : ''}${word}${alsoRetyped}</th>${renderField(before)}${renderField(after)}</tr>`;
	});

	return `<div class="scroll"${scrollable(`Fields of ${record.name}`)}><table class="fields"><caption>${describeRecord(record)}</caption><thead><tr><th>Field</th><th>Before</th><th>After</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
}

/** Splits a text into lines that fit in a box. */
function wrapText(text) {
	const lines = [''];

	for (const word of text.split(/\s+/)) {
		const joined = `${lines.at(-1)} ${word}`.trim();

		if (roomOf(joined, { isMonospace: true }) <= SAMPLE.characters) {
			lines[lines.length - 1] = joined;
		} else {
			lines.push(word);
		}
	}

	return lines;
}

/** Returns what a box holds of one record after a stage: its data, or words that say why it is not there. */
function contentAt({ is, reason, value }, key) {
	if (value) {
		return { sample: linesOf(value, key) };
	}

	const [sign, words] = STEPS[is];

	return {
		sample: [`${sign} ${words}`.trim(), ...(reason === undefined ? [] : wrapText(reason))],
		isEmpty: true,
	};
}

/**
 * Returns the diagram of the data with what the run recorded in its boxes.
 *
 * @template {{ before: import('../diagram/diagram.mjs').Graph, after: import('../diagram/diagram.mjs').Graph }} Data
 * @param {Data} data The diagram.
 * @param {{ record: ReturnType<typeof import('../../lib/runs/read-stages.mjs').followRecords>[number], reads: { box: string, text: string }[], key: string }} run
 *     The record that the boxes follow, what the code reads beside it, and the field that names a record.
 * @returns {Data} The diagram, with a `sample` in each box.
 */
export function fillBoxes(data, { record, reads, key }) {
	const fill = (graph, side) => ({
		...graph,
		nodes: graph.nodes.map((node) => {
			const read = reads.find(({ box }) => box === node.id);

			return {
				...node,
				...(read ? { sample: read.text.trimEnd().split('\n') } : contentAt(record[side][node.id], key)),
			};
		}),
	});

	return { ...data, before: fill(data.before, 'base'), after: fill(data.after, 'head') };
}

/**
 * Returns the graph with the name of its record on each arrow that carries one and has no words of its own.
 *
 * @param {import('../diagram/diagram.mjs').Graph} graph The graph.
 * @param {import('../../lib/pull-request/record-changes.mjs').DataRecord[]} records The records.
 * @returns {import('../diagram/diagram.mjs').Graph} The graph to draw.
 */
export function nameArrows(graph, records) {
	const edges = graph.edges.map((edge) => ({
		...edge,
		label: edge.label || records.find(({ id }) => id === edge.record)?.name,
	}));

	return { ...graph, edges };
}

/**
 * Renders the fields of the records that some arrows carry.
 *
 * @param {import('../diagram/diagram.mjs').Merged['edges']} edges The arrows.
 * @param {import('../../lib/pull-request/record-changes.mjs').DataRecord[]} records All records.
 * @returns {string} HTML.
 */
export function renderCarried(edges, records) {
	const carried = new Set(edges.flatMap(({ faces }) => faces.flatMap((face) => face?.record ?? [])));
	const shown = records.filter(({ id }) => carried.has(id));

	if (shown.length === 0) {
		return '';
	}

	return `<div class="records">${shown.map(renderRecord).join('')}</div>`;
}

/** Renders the data that goes into a step and the data that comes out of it. */
function renderSamples({ from, to }, nodes) {
	const at = (end) => nodes.find(({ id }) => id === end);

	return renderSample(`In ${labelOf(nodes, from)}`, at(from)) + renderSample(`In ${labelOf(nodes, to)}`, at(to));
}

/**
 * Renders what a step of the data shows beside its text: the data at both of its ends, and the records it carries.
 *
 * @param {import('./walk.mjs').Step} step The step.
 * @param {import('../diagram/diagram.mjs').Merged['edges']} edges The arrows it goes along.
 * @param {{ nodes: import('../diagram/diagram.mjs').Merged['nodes'], records: import('../../lib/pull-request/record-changes.mjs').DataRecord[] }} data
 *     The boxes and the records.
 * @returns {string} HTML.
 */
export function renderDataStep(step, edges, { nodes, records }) {
	return renderSamples(step, nodes) + renderCarried(edges, records);
}

/**
 * Renders the step of the data that belongs to a step of the parts, with a button that goes there.
 *
 * @param {import('./walk.mjs').Step} step The step of the data.
 * @param {number} index Its position in the walk.
 * @param {{ view: string, nodes: import('../diagram/diagram.mjs').Merged['nodes'] }} data Name of the comparison of the data, and
 *     its boxes.
 * @returns {string} HTML.
 */
export function renderLinkedStep(step, index, { view, nodes }) {
	const samples = renderSamples(step, nodes) || renderVersions(step.before, step.after);

	return `<div class="linked"><h3><span class="muted">In the data</span> ${inlineCode(step.title)}</h3>${samples}${renderJump(view, index, 'See it in the data diagram')}</div>`;
}

/**
 * Lists each place that a record starts or stops going to. An arrow beside another one that stays is no new or dropped
 * place, so only the number of arrows is said to change.
 */
function renderDestinations({ nodes, edges }, records) {
	const items = edges.flatMap((item) => {
		const { from, to } = item;
		const { change, record } = shownFace(item);

		if (!change) {
			return [];
		}

		const isBeside = edges.some(
			(edge) =>
				edge.from === from && edge.to === to && edge.faces.every((face) => face && face.record === record),
		);
		const isAdded = change === 'added';
		const goes = isAdded ? 'now goes' : 'no longer goes';
		const count = isAdded ? 'by one more arrow' : 'by one arrow fewer';
		const name = records.find(({ id }) => id === record)?.name ?? 'Data';

		return `<li><strong class="${change}">${isAdded ? '+' : '−'}</strong> ${escapeHtml(name)} ${isBeside ? 'goes' : goes} from ${inlineCode(labelOf(nodes, from))} to ${inlineCode(labelOf(nodes, to))}${isBeside ? ` ${count}` : ''}</li>`;
	});

	return items.length > 0 ? `<h3>Where it goes</h3><ul class="flows">${items.join('')}</ul>` : '';
}

/**
 * Renders every record, and each destination that is new or dropped.
 *
 * @param {import('../diagram/diagram.mjs').Merged} merged The boxes and arrows.
 * @param {import('../../lib/pull-request/record-changes.mjs').DataRecord[]} records The records.
 * @returns {string} HTML, which is empty when only the way that data is read changes.
 */
export function renderDataChanges(merged, records) {
	const destinations = renderDestinations(merged, records);

	if (!destinations && records.length === 0) {
		return '';
	}

	return renderSection(
		'What changes in the data',
		`${destinations}<div class="records">${records.map(renderRecord).join('')}</div>`,
	);
}
