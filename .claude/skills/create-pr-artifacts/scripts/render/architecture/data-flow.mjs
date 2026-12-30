// Renders what a change does to data: the fields of each record, and where each one goes.
import { compareRecord } from '../../lib/pull-request/record-changes.mjs';
import { linesOfFile } from '../../lib/runs/read-stages.mjs';
import { labelOf, shownFace } from '../diagram/diagram.mjs';
import { renderJump, renderVersions } from '../diagram/focus.mjs';
import { SAMPLE } from '../diagram/sample.mjs';
import { renderSection } from '../parts/section.mjs';
import { escapeHtml, inlineCode, scrollable } from '../text/html.mjs';
import { COMMITS, STEPS } from './record-steps.mjs';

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

/** Returns the record as it goes along an arrow of one commit, or nothing for an arrow that it does not take. */
function tokenOn({ from, to }, steps, number) {
	const [start, end] = [steps[from], steps[to]];

	return start?.count > 0 && end && end.is !== 'absent' ? { number, is: end.is, sign: STEPS[end.is][0] } : undefined;
}

/**
 * Returns the diagram of the data with what happens to one record: in each box, only what the stage does to it or what the
 * code reads there, and on each arrow that it takes, the record itself.
 *
 * @template {{ before: import('../diagram/diagram.mjs').Graph, after: import('../diagram/diagram.mjs').Graph }} Data
 * @param {Data} data The diagram.
 * @param {{ record: ReturnType<typeof import('../../lib/runs/read-stages.mjs').followRecords>[number], outcomes: import('./start-to-end.mjs').Outcomes, reads: { box: string, path: string, text: string }[], stages: { id: string, file: string, lines?: [number, number], only?: 'base' | 'head' }[], number: number }} run
 *     The record with what each stage does to it, what the code reads beside it, where the code of each stage is, and the
 *     number of the record on the page.
 * @returns {Data} The diagram.
 */
export function fillBoxes(data, { record, outcomes, reads, stages, number }) {
	const fill = (graph, place) => {
		const { side } = COMMITS[place];

		return {
			...graph,
			nodes: graph.nodes.map((node) => {
				const read = reads.find(({ box }) => box === node.id);
				const { file, lines, only } = stages.find(({ id }) => id === node.id) ?? {};
				const marks = read
					? linesOfFile(read, SAMPLE.characters).map((text) => ({ text }))
					: outcomes.get(node.id).marks[place];

				return {
					...node,
					marks,
					...(file && side === (only ?? 'head') ? { files: [{ path: file, lines }] } : {}),
				};
			}),
			edges: graph.edges.map((edge) => ({ ...edge, token: tokenOn(edge, record[side], number) })),
		};
	};

	return { ...data, before: fill(data.before, 0), after: fill(data.after, 1) };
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

/**
 * Renders the step of the data that belongs to a step of the parts, with a button that goes there.
 *
 * @param {import('./walk.mjs').Step} step The step of the data.
 * @param {{ view: string, index: number, told: string }} data Name of the comparison of the data, the position of the step among
 *     its picks, and what happens there as HTML, which is empty when no run says it.
 * @returns {string} HTML.
 */
export function renderLinkedStep(step, { view, index, told }) {
	return `<div class="linked"><h3><span class="muted">In the data</span> ${inlineCode(step.title)}</h3>${told || renderVersions(step.before, step.after)}${renderJump(view, index, 'See it in the data diagram')}</div>`;
}

/**
 * Lists each place that a record starts or stops going to. An arrow beside another one that stays is no new or dropped
 * place, so only the number of arrows is said to change.
 *
 * @param {import('../diagram/diagram.mjs').Merged} merged The boxes and arrows.
 * @param {import('../../lib/pull-request/record-changes.mjs').DataRecord[]} records The records.
 * @returns {string} HTML, which is empty when data goes where it went.
 */
export function renderDestinations({ nodes, edges }, records) {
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
 * Renders the fields of every record that the change touches.
 *
 * @param {import('../../lib/pull-request/record-changes.mjs').DataRecord[]} records The records.
 * @returns {string} HTML, which is empty without a record.
 */
export function renderDataChanges(records) {
	return records.length > 0
		? renderSection('What changes in the data', `<div class="records">${records.map(renderRecord).join('')}</div>`)
		: '';
}
