// Tells what happens to each record from start to end: the synthetic data that goes in, then what comes out of each stage on
// both commits, as the run printed it.
import { linesOf } from '../../lib/runs/read-stages.mjs';
import { markSamples, signLine } from '../diagram/sample.mjs';
import { renderFold } from '../parts/section.mjs';
import { holdCode } from '../text/code.mjs';
import { escapeHtml, inlineCode, plural } from '../text/html.mjs';
import { STEPS, renderMark } from './record-steps.mjs';

/** Both commits, with what a reader calls each. */
const COMMITS = [
	{ side: 'base', when: 'before' },
	{ side: 'head', when: 'after' },
];

/** The least share of the lines that goes in and that has to come out again, for a reader to follow the marks on the others. */
const LEAST_KEPT = 0.5;

/** Style of the records. */
export const STORY_STYLE = `
.story{display:grid;gap:26px;margin:16px 0 0;padding:0;list-style:none}
.story>li{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;padding-top:16px;border-top:2px solid var(--edge)}
.story h3{font-size:17px}
.story h4{margin:0 0 4px;font-size:13px}
.story h4 span{color:var(--muted);font-weight:400}
.told,.reads-in{display:grid;gap:4px}
.leg{display:grid;grid-template-columns:132px repeat(2,minmax(0,1fr));gap:6px 18px}
.leg>strong{color:var(--muted);font-size:13px;font-weight:600;overflow-wrap:anywhere}
.leg>.both{grid-column:span 2}
.leg>.parts{padding:8px 10px;margin:-8px 0;border-radius:6px;background:var(--changed-bg)}
.leg p+.data-in,.leg .reason{margin-top:6px}
.data-in{margin:0;padding:6px 8px;max-height:460px;overflow:auto;border:1px solid var(--line);border-radius:6px;background:var(--inset);font-size:13px;line-height:1.6}
.data-in .datum{display:grid;grid-template-columns:2ch minmax(0,1fr);white-space:pre-wrap;overflow-wrap:anywhere}
.data-in .sign{display:block;width:auto;height:auto;background:none;font:inherit;font-weight:700}
.data-in .added{color:var(--new)}.data-in .removed{color:var(--removed)}
.reason{padding:6px 8px;border-left:3px solid var(--removed);background:var(--removed-bg);color:var(--fg);font-size:13px;white-space:pre-wrap;overflow-wrap:anywhere}
.outcome .sign{display:inline-grid;vertical-align:middle}
@media (max-width:760px){.leg{grid-template-columns:minmax(0,1fr);gap:8px}.leg>.both{grid-column:auto}.leg>.parts{margin:0}}
`;

/**
 * Renders data line by line, in the colours of its format.
 *
 * @param {import('../diagram/sample.mjs').SampleLine[]} lines The lines.
 * @param {string} path The file that it is from, whose ending is the format.
 * @returns {string} HTML.
 */
function renderData(lines, path) {
	const within = lines.map(({ text }) => text).join('\n');
	const written = lines.map((line, index) => {
		const text = holdCode({ path, line: index + 1, within }, escapeHtml(line.text));
		const sign = signLine({ text: '', change: line.change }).trim();

		return `<span class="datum"><span class="sign${line.change ? ` ${line.change}` : ''}">${sign}</span><span>${text || ' '}</span></span>`;
	});

	return `<pre class="data-in" translate="no" tabindex="0">${written.join('')}</pre>`;
}

/** Returns the lines that a file holds. */
const linesIn = ({ text }) =>
	text
		.trimEnd()
		.split('\n')
		.map((line) => ({ text: line }));

/** Marks what a stage does to a record, unless hardly a line of it stays, where every line would carry a mark. */
function markStage(before, after) {
	const [older, newer] = markSamples([{ sample: before }, { sample: after }]);
	const kept = newer.filter(({ change }) => !change);

	if (kept.length < before.length * LEAST_KEPT) {
		return after.map((text) => ({ text }));
	}

	const lines = [];

	for (const line of newer) {
		while (older[0]?.change) {
			lines.push(older.shift());
		}

		if (!line.change) {
			older.shift();
		}

		lines.push(line);
	}

	return [...lines, ...older];
}

/** Says what a stage of one commit does to a record, with the data where the stage alters it. */
function renderOutcome(step, last, { key, path }) {
	if (!step) {
		return '<p class="muted">There is no such place.</p>';
	}

	const { is, count, reason, value } = step;

	if (is === 'absent') {
		return '<p class="muted">It does not get here.</p>';
	}

	const isShown = value && ['altered', 'new'].includes(is);
	const data = isShown ? renderData(markStage(last ? linesOf(last, key) : [], linesOf(value, key)), path) : '';
	const words = is === 'left' ? `${STEPS.left[1]}. The code gives no reason.` : STEPS[is][1];

	return `<p class="outcome">${renderMark(is)} ${words}${count > 1 ? `, ${count} times` : ''}${reason === undefined ? '' : ', in the words of the code:'}</p>${reason === undefined ? '' : `<p class="reason"><code translate="no">${escapeHtml(reason)}</code></p>`}${data}`;
}

/** Renders one part of a story, once where both commits give the same. */
function renderLeg(word, [before, after], isPart = false) {
	const tone = isPart ? ' parts' : '';
	const cells =
		before === after
			? `<div class="both"><h4><span>The same before and after</span></h4>${after}</div>`
			: COMMITS.map(
					({ when }, index) =>
						`<div class="side${tone}"><h4>${when[0].toUpperCase()}${when.slice(1)}</h4>${[before, after][index]}</div>`,
				).join('');

	return `<div class="leg"><strong>${word}</strong>${cells}</div>`;
}

/** Tells the way of one record. */
function renderRecord(record, { inputs, stages, key }) {
	const { name, number, partsAt } = record;
	const input = inputs.find((each) => each.name === name);
	const [source, ...others] = stages;
	const last = { base: record.base[source.id].value, head: record.head[source.id].value };
	const told = others.map(({ id, label }) => {
		const htmls = COMMITS.map(({ side }) => {
			const step = record[side][id];
			const html = renderOutcome(step, last[side], { key, path: input?.path ?? 'data.json' });

			last[side] = step?.value ?? last[side];

			return html;
		});

		return renderLeg(inlineCode(label), htmls, partsAt.includes(id) || htmls[0] !== htmls[1]);
	});

	const lacks = (input?.lacks ?? []).map((field) => `\`${field}\``);
	const about = input
		? `<div class="told"><p>${inlineCode(input.why)}</p>${lacks.length > 0 ? `<p><strong>Not in this record:</strong> ${inlineCode(lacks.join(', '))}</p>` : ''}</div>`
		: '<p class="muted">It is in no file. A stage made it.</p>';
	const start = input
		? renderLeg(`Goes in as ${inlineCode(source.label)}`, Array(2).fill(renderData(linesIn(input), input.path)))
		: '';

	return `<li><h3>${number}. <code translate="no">${escapeHtml(name)}</code></h3>${about}${start}${told.join('')}</li>`;
}

/** Says on which commit something is read that the other one has no box for. */
const READ_ON = { base: ', only before the change', head: ', only after the change' };

/** Shows what the code reads beside the records, once, because it is the same for all of them. */
function renderReads(reads, labels) {
	const shown = reads.map(
		(read) =>
			`<div class="reads-in"><p class="muted">Read beside every record${READ_ON[read.only] ?? ''}:</p><h3>${inlineCode(labels.get(read.box))}</h3><p>${inlineCode(read.why)}</p>${renderData(linesIn(read), read.path)}</div>`,
	);

	return shown.join('');
}

/**
 * Renders the way of every record, those first that both commits treat differently.
 *
 * @param {{ inputs: { name: string, path: string, text: string, why: string, lacks?: string[] }[], reads: { box: string, path: string, text: string, why: string, only?: 'base' | 'head' }[], stages: { id: string, label: string }[], records: ReturnType<typeof import('../../lib/runs/read-stages.mjs').followRecords>, key: string, labels: Map<string, string> }} content
 *     The synthetic files, the stages, what the run printed, the field that names a record, and the name of each box.
 * @returns {string} HTML.
 */
export function renderStory({ inputs, reads, stages, records, key, labels }) {
	const numbered = records.map((record, index) => ({ ...record, number: index + 1 }));
	const { parted = [], alike = [] } = Object.groupBy(numbered, ({ isAlike }) => (isAlike ? 'alike' : 'parted'));
	const list = (shown) =>
		`<ol class="story">${shown.map((record) => renderRecord(record, { inputs, stages, key })).join('')}</ol>`;
	const rest =
		alike.length > 0
			? renderFold(`${plural(alike.length, 'record')} that both commits treat alike`, list(alike), {
					isOpen: true,
				})
			: '';

	return `${renderReads(reads, labels)}${list(parted)}${rest}`;
}
