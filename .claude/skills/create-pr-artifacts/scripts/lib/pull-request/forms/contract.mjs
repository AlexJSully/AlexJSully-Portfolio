// The form of the contract, which says what the people who use this project have to change, and its checks.
import { holdsName } from '../code-names.mjs';
import { changedLines } from '../excerpts.mjs';
import { checkCovers } from './change.mjs';
import { checkPlace, listOf } from './checker.mjs';

/** The most of each thing that the form holds. */
const MAX_ENTRIES = 20;
const MAX_NAME = 120;
const MAX_SIGNATURE = 300;
const MAX_CALL = 400;
const MAX_TEXT = 300;
const MAX_LINES = 40;

/** What a change means for a caller, worst first. */
export const EFFECTS = ['breaks', 'differs', 'safe'];

/** The commits that an entry can point to, with the field for each. */
const SIDES = { before: 'base', after: 'head' };

const FIELDS = [
	'covers',
	'effect',
	'where',
	'what',
	'ifYou',
	'ifNothing',
	'action',
	'before',
	'after',
	'calls',
	'stillThere',
	'stillWorks',
];

/** The most of the texts that a reader meets first: what a group is called, and who an entry is about. */
const MAX_WHERE = 80;
const MAX_IF_YOU = 120;

/** Returns the words of a signature that the code does not hold. */
function missingWords(signature, code) {
	const known = new Set(code.toLowerCase().match(/\w+/g));

	return [...new Set(signature.match(/\w+/g))].filter((word) => !known.has(word.toLowerCase()));
}

/** Reads the lines that a place points to, once its file and its lines are known to be right. Returns `null` otherwise. */
async function readPlace(check, place, side, path, context) {
	const earlier = check.problems.length;

	await checkPlace(
		check,
		{ ...place, side },
		{ file: `${path}.file`, lines: `${path}.lines`, removed: 'leave out `after` for something that is removed' },
		context,
	);

	if (check.problems.length > earlier) {
		return null;
	}

	const [first, last] = place.lines;

	if (last - first >= MAX_LINES) {
		check.add(`${path}.lines`, `may hold ${MAX_LINES} lines; point to those that define it`);

		return null;
	}

	return (await context.getFile(side, place.file)).split('\n').slice(first - 1, last);
}

/** Checks one side of an entry: that its name and its signature stand in the lines it points to. */
async function checkSide(check, place, side, path, context) {
	check.keys(place, path, ['name', 'signature', 'file', 'lines']);

	const isWritten = [
		check.text(place?.name, `${path}.name`, MAX_NAME),
		check.text(place?.signature, `${path}.signature`, MAX_SIGNATURE),
	].every(Boolean);
	const lines = await readPlace(check, place, side, path, context);

	if (!isWritten || !lines) {
		return;
	}

	const code = lines.join('\n');

	if (!holdsName(code, place.name)) {
		check.add(
			`${path}.name`,
			`"${place.name}" does not stand in lines ${place.lines.join(' to ')} of ${place.file}`,
		);

		return;
	}

	const missing = missingWords(place.signature, code);

	if (missing.length > 0) {
		check.add(
			`${path}.signature`,
			`holds ${missing.join(', ')}, which the lines do not; write it as the code does, or point to all lines that define it`,
		);
	}
}

/** Checks that a name which an entry calls removed or renamed is gone from its place. */
async function checkGone(check, { before, stillThere }, path, { files, getFile }) {
	const { name, file, lines } = before;
	const base = (await getFile('base', file))?.split('\n');
	const patch = files.find((changed) => changed.path === file)?.patch;

	if (!base || !Array.isArray(lines)) {
		return;
	}

	const removed = patch ? changedLines(patch).base : null;
	const isRemoved = base.some(
		(text, index) =>
			index + 1 >= lines[0] &&
			index + 1 <= lines[1] &&
			holdsName(text, name) &&
			(removed?.has(index + 1) ?? true),
	);

	if (!isRemoved) {
		check.add(
			`${path}.before`,
			`"${name}" is not on a line there that the pull request removes, so it is not gone`,
		);
	} else if (!stillThere && holdsName((await getFile('head', file)) ?? '', name)) {
		check.add(
			`${path}.stillThere`,
			`is missing: "${name}" is still in ${file} on the head commit. Say what has that name there, or correct the entry`,
		);
	}
}

/** Checks that the old name of something removed or renamed still works where the entry says so. */
async function checkStillWorks(check, { before, stillWorks }, path, context) {
	if (!stillWorks) {
		check.add(
			`${path}.effect`,
			`"${before.name}" is gone, so this breaks callers. It is safe only when the old name still works: show the line of the head commit that takes it in \`stillWorks\``,
		);

		return;
	}

	check.keys(stillWorks, `${path}.stillWorks`, ['file', 'lines']);

	const lines = await readPlace(check, stillWorks, 'head', `${path}.stillWorks`, context);

	if (lines && !holdsName(lines.join('\n'), before.name)) {
		check.add(`${path}.stillWorks`, `the old name "${before.name}" does not stand in these lines`);
	}
}

/** Checks the text that lets a reader see whether an entry is about them. */
function checkIfYou(check, text, names, path) {
	if (!check.text(text, path, MAX_IF_YOU)) {
		return;
	}

	const said = names.reduce((rest, name) => rest.replaceAll(name, ' '), text.replace(/`[^`]*`/g, ' '));

	if (/^(?:if|you)\b/i.test(text)) {
		check.add(path, 'goes on from "If you", so start with what they do, such as "read `total` from an order"');
	} else if (!/\p{L}/u.test(said)) {
		check.add(path, 'is only a name; say what the reader does with it, such as "read `total` from an order"');
	}
}

/** Checks the texts of an entry. */
function checkTexts(check, { effect, where, what, ifYou, ifNothing, action, before, after, calls, stillThere }, path) {
	check.text(where, `${path}.where`, MAX_WHERE);
	check.text(what, `${path}.what`, MAX_TEXT);

	if (effect !== 'safe') {
		checkIfYou(check, ifYou, [before?.name, after?.name].filter(Boolean), `${path}.ifYou`);
		check.text(ifNothing, `${path}.ifNothing`, MAX_TEXT);
		check.text(action, `${path}.action`, MAX_TEXT);
	}

	if (stillThere) {
		check.text(stillThere, `${path}.stillThere`, MAX_TEXT);
	}

	if (calls) {
		check.keys(calls, `${path}.calls`, Object.keys(SIDES));
		Object.keys(SIDES)
			.filter((when) => calls[when])
			.forEach((when) => check.text(calls[when], `${path}.calls.${when}`, MAX_CALL));
	}
}

/** Checks one entry. */
async function checkEntry(check, entry, path, context) {
	const { before, after, effect } = entry;

	check.keys(entry, path, FIELDS);
	checkCovers(check, entry.covers, `${path}.covers`, context);
	checkTexts(check, entry, path);

	if (!EFFECTS.includes(effect)) {
		check.add(`${path}.effect`, `must be one of ${EFFECTS.join(', ')}`);
	}

	if (!before && !after) {
		check.add(path, 'needs `before`, `after`, or both');

		return;
	}

	const earlier = check.problems.length;

	for (const [when, side] of Object.entries(SIDES)) {
		if (entry[when]) {
			await checkSide(check, entry[when], side, `${path}.${when}`, context);
		}
	}

	if (check.problems.length === earlier && before && before.name !== after?.name) {
		await checkGone(check, entry, path, context);

		if (effect === 'safe') {
			await checkStillWorks(check, entry, path, context);
		}
	}
}

/** What to fill in, what the form does not show, and how it is checked. */
export const contract = {
	form: {
		summary: '',
		entries: [
			{
				covers: [''],
				effect: 'breaks',
				where: '',
				what: '',
				ifYou: '',
				ifNothing: '',
				action: '',
				before: { name: '', signature: '', file: '', lines: [1, 1] },
				after: { name: '', signature: '', file: '', lines: [1, 1] },
				calls: { before: '', after: '' },
			},
		],
	},
	rules: [
		`Contract: read first by someone who calls this project and has never seen its code, then by a reviewer. 1 to ${MAX_ENTRIES} entries, with at least one for each name in \`publicChanges\`. \`effect\` is \`breaks\` when a caller that did nothing stops working or loses something, \`differs\` when the same call gives another result, else \`safe\`. \`where\` is the heading that entries share, in the reader's words, such as "Issues that \`validate\` returns". \`what\` says what the thing is for. Unless it is safe, \`ifYou\` goes on from "If you", such as "read \`hasPosition\` from an issue", \`ifNothing\` says what then happens to code that stays as it is, and \`action\` what to do. \`calls\` is the same short call before and after. \`before\` is on the base commit and \`after\` on the head commit: leave out \`after\` for something removed, and \`before\` for something new. \`name\` and \`signature\` are spelled as in \`lines\`, which define it. For a gone name that the file still holds for something else, say what in \`stillThere\`. When the old name still works, \`stillWorks\` is the \`file\` and \`lines\` that take it.`,
	],
	/** Returns the behaviours it shows. */
	covers: ({ entries }) => entries.flatMap(({ covers }) => covers),
	/** Checks the filled-in form. */
	async check(check, data, path, context) {
		check.keys(data, path, Object.keys(contract.form));
		check.text(data.summary, `${path}.summary`, 400);

		const entries = check.list(data.entries, `${path}.entries`, 1, MAX_ENTRIES);

		for (const [index, entry] of entries.entries()) {
			await checkEntry(check, entry, `${path}.entries[${index}]`, context);
		}

		const names = entries.flatMap(({ before, after }) => [before?.name, after?.name]);

		for (const name of listOf(context.publicChanges).filter((item) => !names.includes(item))) {
			check.add(`${path}.entries`, `have none for "${name}", which \`change.publicChanges\` names`);
		}
	},
};
