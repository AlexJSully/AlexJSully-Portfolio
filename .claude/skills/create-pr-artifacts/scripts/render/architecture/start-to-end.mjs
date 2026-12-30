// Tells what happens to each record from start to end: the synthetic data that goes in, then what comes out of each stage on
// both commits, as the run printed it. The boxes of the diagram and the text beside it are written from the same outcomes.
import { roomOf } from '../../lib/core/text/text-room.mjs';
import { linesOf, linesOfFile } from '../../lib/runs/read-stages.mjs';
import { renderBothSides } from '../diagram/focus.mjs';
import { SAMPLE, markSamples, signLine } from '../diagram/sample.mjs';
import { renderFold } from '../parts/section.mjs';
import { holdCode } from '../text/code.mjs';
import { escapeHtml, inlineCode } from '../text/html.mjs';
import { COMMITS, STEPS, renderMark, sayWay } from './record-steps.mjs';

/** The least share of the lines that goes in and that has to come out again, for a reader to follow the marks on the others. */
const LEAST_KEPT = 0.5;

/** The most lines that say what happens to a record in one box, under the line that names it. */
const MOST_CHANGED = SAMPLE.lines - 1;

/** The sign of a place where unchanged lines are left out. */
const GAP = { text: '…' };

/** Style of the records. */
export const STORY_STYLE = `
.story{display:grid;gap:14px;margin:16px 0 0;padding:0;list-style:none}
.story>li{padding-top:10px;border-top:1px solid var(--line)}
.story h3{font-size:15px}
.story h4{margin:0 0 4px;font-size:13px}
.story h4 span{color:var(--muted);font-weight:400}
.way-of{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;margin-bottom:6px}
.told,.reads-in,.what-happens{display:grid;gap:4px}
.leg{display:grid;grid-template-columns:132px repeat(2,minmax(0,1fr));gap:6px 18px}
.leg>strong{color:var(--muted);font-size:13px;font-weight:600;overflow-wrap:anywhere}
.leg>.both{grid-column:span 2}
.leg>.parts{padding:8px 10px;margin:-8px 0;border-radius:6px;background:var(--changed-bg)}
.outcome+.data-in,.outcome+.reason,.reason+.data-in{margin-top:6px}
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

/** Returns lines without a mark. */
const plain = (lines) => lines.map((text) => ({ text }));

/** Marks what a stage does to a record, unless hardly a line of it stays, where every line would carry a mark. */
function markStage(before, after) {
	const [older, newer] = markSamples([{ sample: before }, { sample: after }]);
	const kept = newer.filter(({ change }) => !change);

	if (kept.length < before.length * LEAST_KEPT) {
		return plain(after);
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

/** Returns the marked lines with one line around them, or all of them where none has a mark. */
function keepChanged(lines) {
	if (!lines.some(({ change }) => change)) {
		return lines;
	}

	const isNear = (index) => lines.slice(Math.max(0, index - 1), index + 2).some(({ change }) => change);

	return lines.flatMap((line, index) => {
		if (isNear(index)) {
			return line;
		}

		return index === 0 || isNear(index - 1) ? GAP : [];
	});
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

/** Returns lines that fit in a box, with a sign where more follow. */
const cutLines = (lines, most) => (lines.length > most ? [...lines.slice(0, most - 1), GAP] : lines);

/** Returns the lines of a box that say what a stage does to a record: only what differs, or the reason why it stops. */
function markBox({ is, count, reason, value }, last, key) {
	const [sign, words] = STEPS[is];
	const head = { text: `${sign} ${words}${count > 1 ? `, ${count} times` : ''}`.trim(), is };
	const width = SAMPLE.characters;
	const lines = {
		altered: () => keepChanged(markStage(last ? linesOf(last, key, width) : [], linesOf(value, key, width))),
		new: () => plain(linesOf(value, key, width)),
		refused: () => plain(wrapText(reason)),
	}[is]?.();

	return [head, ...cutLines(lines ?? [], MOST_CHANGED)];
}

/** Says what a stage of one commit does to a record, with the data where the stage alters it. */
function renderOutcome({ is, count, reason, value }, last, { key, path }) {
	if (is === 'absent') {
		return `<p class="muted">${STEPS.absent[1]}.</p>`;
	}

	const isShown = value && ['altered', 'new'].includes(is);
	const data = isShown ? renderData(markStage(last ? linesOf(last, key) : [], linesOf(value, key)), path) : '';
	const words = is === 'left' ? `${STEPS.left[1]}. The code gives no reason.` : STEPS[is][1];

	return `<p class="outcome">${renderMark(is)} ${words}${count > 1 ? `, ${count} times` : ''}${reason === undefined ? '' : ', in the words of the code:'}</p>${reason === undefined ? '' : `<p class="reason"><code translate="no">${escapeHtml(reason)}</code></p>`}${data}`;
}

/**
 * What each stage does to one record.
 *
 * @typedef {Map<string, { label: string, isPart: boolean, html: [string, string], marks: [import('../diagram/sample.mjs').SampleLine[], import('../diagram/sample.mjs').SampleLine[]] }>} Outcomes
 *     By the id of the stage: its name, whether the commits differ there, and what a reader sees and what its box holds,
 *     each before and after the change.
 */

/**
 * Returns what each stage does to one record on both commits.
 *
 * @param {ReturnType<typeof import('../../lib/runs/read-stages.mjs').followRecords>[number]} record The record.
 * @param {{ path: string, text: string } | undefined} input Its file, which a record that a stage makes does not have.
 * @param {{ stages: { id: string, label: string }[], key: string }} run The stages, and the field that names a record.
 * @returns {Outcomes} The outcomes.
 */
export function outcomesOf(record, input, { stages, key }) {
	const last = { base: null, head: null };
	const outcomes = new Map();

	for (const [index, { id, label }] of stages.entries()) {
		const isStart = index === 0 && input;
		const each = COMMITS.map(({ side }) => {
			const step = record[side][id];

			if (!step) {
				return { html: '<p class="muted">There is no such place.</p>', marks: [] };
			}

			const made = isStart
				? {
						html: renderData(plain(linesOfFile(input)), input.path),
						marks: cutLines(plain(linesOfFile(input, SAMPLE.characters)), SAMPLE.lines),
					}
				: {
						html: renderOutcome(step, last[side], { key, path: input?.path ?? 'data.json' }),
						marks: markBox(step, last[side], key),
					};

			last[side] = step.value ?? last[side];

			return made;
		});
		const html = each.map((made) => made.html);

		outcomes.set(id, {
			label,
			isPart: record.partsAt.includes(id) || html[0] !== html[1],
			html,
			marks: each.map(({ marks }) => marks),
		});
	}

	return outcomes;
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

/**
 * Says why a record is there, and what is not in it.
 *
 * @param {{ why: string, lacks?: string[] } | undefined} input Its file.
 * @returns {string} HTML.
 */
export function renderWhy(input) {
	if (!input) {
		return '<p class="muted">It is in no file. A stage made it.</p>';
	}

	const lacks = (input.lacks ?? []).map((field) => `\`${field}\``);

	return `<div class="told"><p>${inlineCode(input.why)}</p>${lacks.length > 0 ? `<p><strong>Not in this record:</strong> ${inlineCode(lacks.join(', '))}</p>` : ''}</div>`;
}

/** Tells the way of one record under its verdict. One that both commits treat alike is closed at first. */
function renderRecord({ record, input, outcomes }, index, stages) {
	const legs = [...outcomes.values()].map(({ label, html, isPart }, place) =>
		renderLeg(`${place === 0 && input ? 'Goes in as ' : ''}${inlineCode(label)}`, html, isPart),
	);
	const heading = `<h3>${index + 1}. <code translate="no">${escapeHtml(record.name)}</code>: ${sayWay(record, stages)}</h3>`;

	return `<li>${renderFold(heading, `<div class="way-of">${renderWhy(input)}${legs.join('')}</div>`, { isOpen: !record.isAlike })}</li>`;
}

/** Says on which commit something is read that the other one has no box for. */
const READ_ON = { base: ', only before the change', head: ', only after the change' };

/**
 * Shows something that the code reads beside the records.
 *
 * @param {{ label: string, path: string, text: string, why: string, only?: 'base' | 'head' }} read What is read.
 * @returns {string} HTML.
 */
export const renderRead = (read) =>
	`<div class="reads-in"><p class="muted">Read beside every record${READ_ON[read.only] ?? ''}:</p><h3>${inlineCode(read.label)}</h3><p>${inlineCode(read.why)}</p>${renderData(plain(linesOfFile(read)), read.path)}</div>`;

/**
 * Shows what happens to a record at one place, before and after the change.
 *
 * @param {string} name The record.
 * @param {string} label The place.
 * @param {[string, string]} html What happens on each commit.
 * @returns {string} HTML.
 */
export const renderHere = (name, label, html) =>
	`<div class="what-happens"><p><strong>What happens to <code translate="no">${escapeHtml(name)}</code> at ${inlineCode(label)}</strong></p>${renderBothSides(...html)}</div>`;

/**
 * Renders the way of every record as text, after what is read beside all of them.
 *
 * @param {{ told: { record: object, input?: object, outcomes: Outcomes }[], reads: Parameters<typeof renderRead>[0][], stages: { id: string }[] }} content
 *     Each record with its file and what each stage does to it, what is read, and the stages.
 * @returns {string} HTML.
 */
export function renderStory({ told, reads, stages }) {
	return `${reads.map(renderRead).join('')}<ol class="story">${told.map((item, index) => renderRecord(item, index, stages)).join('')}</ol>`;
}
