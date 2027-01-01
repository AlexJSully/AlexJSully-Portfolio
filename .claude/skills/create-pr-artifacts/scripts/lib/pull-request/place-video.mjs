// Finds where a video goes in the description of a pull request, and leaves every other word of it as it is.
import { CliError, EXIT } from '../core/cli-error.mjs';

/** A heading of a section for a video. */
const VIDEO_HEADING = /^#{1,6}\s.*\b(?:demos?|videos?|recordings?|screen ?casts?|walk-?throughs?)\b/i;
const HEADING = /^(#{1,6})\s/;
const FENCE = /^\s*(?:`{3,}|~{3,})/;

/** A ticket, as `#12`, `owner/name#12`, `ABC-12`, its address in a tracker, or a link that says or leads to one. */
const TRACKER = String.raw`https?://\S+/(?:issues?|browse|tickets?|tasks?|t|-/issues|_workitems/edit)/[\w/-]+`;
const NUMBER = String.raw`(?:(?:[\w.-]+/[\w.-]+)?#\d+|[A-Z][A-Z0-9]+-\d+)`;
const LINK = String.raw`\[(?:${NUMBER}\]\([^)\s]+|[^\]]+\]\(${TRACKER}[^)\s]*)\)`;
const TICKET = `(?:${NUMBER}|<?${TRACKER}>?|${LINK})`;
const LEADS = String.raw`(?:clos(?:e[sd]?|ing)|fix(?:e[sd]|ing)?|resolv(?:e[sd]?|ing)|relevant(?: to)?|relate[sd](?: to)?|refs?|references?|part of|follow[- ]?up to|implements?|addresses|see|for|issues?|tickets?|tasks?|stor(?:y|ies)|jira)`;

/** A line that only names tickets, with or without a word that says how they are related. */
const TICKET_LINE = new RegExp(
	String.raw`^[\s>*_-]*(?:${LEADS}[\s:*_]+)*${TICKET}(?:(?:\s*[,&]\s*|\s+and\s+|\s+)(?:${LEADS}[\s:*_]+)*${TICKET})*[\s.*_]*$`,
	'i',
);

/** Returns each line of a text with where it starts, and whether it is inside a block of code. */
function linesOf(text) {
	let start = 0;
	let isCode = false;

	return text.split('\n').map((whole) => {
		const line = { text: whole.replace(/\r$/, ''), start, end: start + whole.length, isCode };

		if (FENCE.test(whole)) {
			isCode = !isCode;
			line.isCode = true;
		}

		start += whole.length + 1;

		return line;
	});
}

/** Returns where the lines at the end of a part start that only name tickets, or `null` when it ends with other text. */
function ticketsAtEnd(lines) {
	let found = null;

	for (const line of lines.toReversed()) {
		if (line.text.trim() === '') {
			continue;
		}

		if (line.isCode || !TICKET_LINE.test(line.text)) {
			break;
		}

		found = line.start;
	}

	return found;
}

/** Returns the lines of the first section for a video, without its heading, or `null` when there is none. */
function videoSection(lines) {
	const at = lines.findIndex(({ text, isCode }) => !isCode && VIDEO_HEADING.test(text));

	if (at === -1) {
		return null;
	}

	const [, marks] = HEADING.exec(lines[at].text);
	const next = lines.findIndex(
		({ text, isCode }, index) => index > at && !isCode && (HEADING.exec(text)?.[1].length ?? 7) <= marks.length,
	);

	return { heading: lines[at].text, lines: lines.slice(at + 1, next === -1 ? undefined : next), at: lines[at].end };
}

/** Returns where a place is that the user named by a text of the description. */
function namedPlace(body, lines, { before, after }) {
	const text = before ?? after;
	const count = text ? body.split(text).length - 1 : 0;

	if (count !== 1) {
		throw new CliError(
			`${before === undefined ? '--after' : '--before'} has to be a text that the description holds once, and it holds this one ${count} times: "${text}"`,
			EXIT.usage,
		);
	}

	const start = body.indexOf(text);
	const line = lines.findLast((each) => each.start <= (before === undefined ? start + text.length - 1 : start));

	return before === undefined
		? { at: line.end, where: `after the line "${line.text.trim()}"` }
		: { at: line.start, where: `before the line "${line.text.trim()}"` };
}

/** Returns where a video goes when the user named no place. */
function usualPlace(body, lines) {
	const section = videoSection(lines);

	if (section) {
		return {
			at: ticketsAtEnd(section.lines) ?? section.lines.at(-1)?.end ?? section.at,
			where: `in the section "${section.heading.trim()}"`,
		};
	}

	const tickets = ticketsAtEnd(lines);

	return tickets === null
		? { at: body.length, where: 'at the end' }
		: { at: tickets, where: `before the line "${body.slice(tickets).trim().split(/\r?\n/)[0]}"` };
}

/**
 * Adds a paragraph to a description. The first of these that applies says where: the place that the user named, a section
 * for a video, before the tickets that the description ends with, or the end.
 *
 * @param {string} body The description.
 * @param {string} paragraph The paragraph.
 * @param {{ before?: string, after?: string }} [named] A text of the line that the user named.
 * @returns {{ head: string, tail: string, body: string, where: string }} What stands before and after the paragraph, the
 *     new description, and the place in words.
 * @throws {CliError} When the named text is not there exactly once.
 */
export function placeParagraph(body, paragraph, named = {}) {
	const lines = linesOf(body);
	const isNamed = named.before !== undefined || named.after !== undefined;
	const { at, where } = isNamed ? namedPlace(body, lines, named) : usualPlace(body, lines);
	const head = body.slice(0, at).trimEnd();
	const tail = body.slice(at).trimStart();
	const gap = body.includes('\r\n') ? '\r\n\r\n' : '\n\n';

	return { head, tail, body: [head, paragraph, tail].filter(Boolean).join(gap), where };
}
