// The form of the contract, which says what the people who use this project have to change, and its checks.
import { holdsName, lettersOf } from '../code-names.mjs';
import { changedFileAt, changedLines } from '../excerpts.mjs';
import { checkCovers } from './change.mjs';
import { checkPlace, isInside, listOf } from './checker.mjs';

/** The most of each thing that the form holds. */
const MAX_ENTRIES = 20;
const MAX_NAME = 120;
const MAX_SIGNATURE = 300;
const MAX_CALL = 400;
const MAX_TEXT = 160;
const MAX_ACTION = 80;
const MAX_WHERE = 80;
const MAX_LINES = 40;

/** How a caller who changes nothing notices it, the one that is easiest to miss first. */
const NOTICES = ['silent', 'run', 'build', 'result', 'safe'];

/** The commits that an entry can point to, with the field for each. */
const SIDES = { before: 'base', after: 'head' };

const FIELDS = [
	'covers',
	'where',
	'notice',
	'find',
	'use',
	'action',
	'calls',
	'ifNothing',
	'what',
	'before',
	'after',
	'stillThere',
	'stillWorks',
];

/** A name of more than one word, which a language has no keyword like. */
const JOINED_NAME = /[a-z\d][A-Z]|\w[_-]\w/;

/** The start of a heading that tells something instead of saying what to do. */
const NO_INSTRUCTION = /^(?:`|if\b|you\b|your\b|the\b|it\b)/i;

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

/** Checks that a name which an entry calls removed or renamed is gone from its place, or from where its file moved to. */
async function checkGone(check, { before, stillThere }, path, { files, getFile }) {
	const { name, file, lines } = before;
	const base = (await getFile('base', file))?.split('\n');
	const changed = changedFileAt(files, 'base', file);
	const place = changed?.path ?? file;
	const patch = changed?.patch;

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
	} else if (!stillThere && holdsName((await getFile('head', place)) ?? '', name)) {
		check.add(
			`${path}.stillThere`,
			`is missing: "${name}" is still in ${place} on the head commit. Say what has that name there, or correct the entry`,
		);
	}
}

/** Checks that the old name of something removed or renamed still works where the entry says so. */
async function checkStillWorks(check, { before, stillWorks }, path, context) {
	if (!stillWorks) {
		check.add(
			`${path}.notice`,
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

/** Checks that the head commit has what a caller is told to use, in whatever way it spells the name. */
async function checkUse(check, { use, before, after }, path, { files, getFile }) {
	const known = [];

	for (const file of new Set([after?.file, before?.file].filter(Boolean))) {
		known.push((await getFile('head', file)) ?? '');
	}

	known.push(...files.map(({ patch = '' }) => patch.replace(/^-.*$/gm, '')));

	const code = lettersOf(known.join(' '));
	const words = use.match(/[\w-]*[A-Za-z][\w-]*/g) ?? [];
	const missing = words.filter((word) => !code.includes(lettersOf(word)));
	// A word such as `await` is of the language, and stands beside a name that the project has.
	const unknown = missing.length < words.length ? missing.filter((word) => JOINED_NAME.test(word)) : missing;

	if (unknown.length > 0) {
		check.add(`${path}.use`, `holds ${unknown.join(', ')}, which the head commit does not have`);
	}
}

/** Checks that the code of a caller is in the file that it is said to be from, on each commit. */
async function checkRealCalls(check, calls, path, { getFile }) {
	const { file } = calls ?? {};

	if (file === undefined || !check.text(file, `${path}.file`, 400)) {
		return;
	}

	if (!isInside(file)) {
		check.add(`${path}.file`, 'must be a path inside the repository');

		return;
	}

	for (const [when, side] of Object.entries(SIDES)) {
		const known = new Set((await getFile(side, file))?.split('\n').map((line) => line.trim()));
		const missing = String(calls[when] ?? '')
			.split('\n')
			.map((line) => line.trim())
			.find((line) => line && !known.has(line));

		if (missing) {
			check.add(
				`${path}.${when}`,
				`${JSON.stringify(missing)} is not a line of ${file} in the ${side} commit; copy whole lines, or leave out \`file\`, and the page says that the code is an example`,
			);
		}
	}
}

/** Checks that the code of a caller shows the edit from `find` to `use`, or the two results of the same call. */
async function checkCalls(check, entry, path, context) {
	const { notice, find, use, calls } = entry;
	const { before, after } = calls ?? {};
	const at = `${path}.calls`;

	check.keys(calls, at, [...Object.keys(SIDES), 'file']);

	await checkRealCalls(check, calls, at, context);

	const isFound = check.text(find, `${path}.find`, MAX_NAME);
	const isResult = notice === 'result';

	if (!check.text(before, `${at}.before`, MAX_CALL)) {
		return;
	}

	if (isResult) {
		if (after !== undefined && after !== before) {
			check.add(
				`${at}.after`,
				'is for code that has to change. The same call stays, and what it gives is never typed: leave this out, and say what differs in `what` and `ifNothing`',
			);
		}
	} else if (!after) {
		if (use) {
			check.add(`${at}.after`, 'needs the code with `use`; it is empty only when the whole of `before` goes');
		}
	} else if (!check.text(after, `${at}.after`, MAX_CALL)) {
		return;
	} else if (before === after) {
		check.add(`${at}.after`, 'is the same as `before`, so it does not show what to change or what differs');

		return;
	}

	if (isFound && !holdsName(before, find)) {
		check.add(`${path}.find`, `"${find}" does not stand in \`calls.before\``);
	}

	if (isResult) {
		if (use) {
			check.add(`${path}.use`, 'is for code that has to change; leave it out when only the result differs');
		}

		return;
	}

	if (isFound && after && holdsName(after, find) && !holdsName(use ?? '', find)) {
		check.add(`${path}.find`, `"${find}" is still in \`calls.after\``);
	}

	if (use && after) {
		if (!check.text(use, `${path}.use`, MAX_NAME)) {
			return;
		}

		if (!holdsName(after, use)) {
			check.add(`${path}.use`, `"${use}" does not stand in \`calls.after\``);
		} else {
			await checkUse(check, entry, path, context);
		}
	}
}

/** Checks the texts of an entry. */
function checkTexts(check, { notice, where, what, action, ifNothing, stillThere, ...entry }, path) {
	const beside = Object.entries(SIDES).flatMap(([when, side]) =>
		entry[when] || !(entry.before || entry.after)
			? [{ file: entry[when]?.file, side, lines: entry[when]?.lines }]
			: [],
	);

	check.prose(where, `${path}.where`, MAX_WHERE);
	check.statement(what, `${path}.what`, MAX_TEXT, { beside, about: where });

	if (notice !== 'safe') {
		if (check.prose(action, `${path}.action`, MAX_ACTION) && NO_INSTRUCTION.test(action)) {
			check.add(
				`${path}.action`,
				'has to start with what to do, because it is the heading, such as "Test `line` instead of `hasPosition`"',
			);
		}

		check.statement(ifNothing, `${path}.ifNothing`, MAX_TEXT, { beside, about: action });
	}

	if (stillThere) {
		check.statement(stillThere, `${path}.stillThere`, MAX_TEXT, { beside, about: action ?? where });
	}
}

/** Checks one entry. */
async function checkEntry(check, entry, path, context) {
	const { before, after, notice } = entry;

	check.keys(entry, path, FIELDS);
	checkCovers(check, entry.covers, `${path}.covers`, context);
	checkTexts(check, entry, path);

	if (!NOTICES.includes(notice)) {
		check.add(`${path}.notice`, `must be one of ${NOTICES.join(', ')}`);
	} else if (notice !== 'safe') {
		await checkCalls(check, entry, path, context);
	} else if (entry.calls) {
		check.add(
			`${path}.calls`,
			'is for code that has to change or gives another result; leave it out of a safe entry',
		);
	}

	if (!before && !after) {
		check.add(path, 'needs `before`, `after`, or both');

		return;
	}

	if (notice === 'safe' && !before) {
		check.add(path, 'is new and safe, so nobody uses it yet and nobody has to do anything; leave it out');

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

		if (notice === 'safe') {
			await checkStillWorks(check, entry, path, context);
		} else if (notice === 'result') {
			check.add(`${path}.notice`, `"${before.name}" is gone, so the same call does not work and needs an edit`);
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
				where: '',
				notice: 'silent',
				find: '',
				use: '',
				action: '',
				calls: { before: '', after: '' },
				ifNothing: '',
				what: '',
				before: { name: '', signature: '', file: '', lines: [1, 1] },
				after: { name: '', signature: '', file: '', lines: [1, 1] },
			},
		],
	},
	rules: [
		`Contract: someone who uses this project from their own code, and has never seen its code, has to be able to make each edit from the page alone. 1 to ${MAX_ENTRIES} entries, with at least one for each name in \`publicChanges\`, and one for each separate edit.`,
		`\`find\` is what a caller has in their code today, spelled as they type it and not as the definition does, and \`use\` is what goes there instead, or empty to leave it out. \`calls\` is that place in their code before and after, in up to ${MAX_CALL} characters: a call, the tag of a component, a request, a command line, or the lines of a settings file. Take it from where the pull request changes such a use, and keep only the lines that a reader needs to find the place. When every line of it is one of the project's own, add that \`file\` to \`calls\`. Without a \`file\` it is an example, which the page says: use only names that the definitions hold, and synthetic values. Put what a caller has to know about the new code in a comment of its language there, such as what a value means, or that a check which was never true now is. Leave \`calls.after\` empty only when all of \`before\` goes.`,
		`\`notice\` says how a caller who changes nothing finds out, and where callers differ, the one who finds out last: \`silent\` when nothing tells them, \`run\` when it stops with an error, \`build\` when a compiler or type check refuses it, \`result\` when the same call stays right and gives something else, and \`safe\` when there is nothing to do. At least one entry is not \`safe\`: a contract that asks nothing of anyone is refused. Read in the head commit what happens to an old name before you choose: code that refuses an unknown field or option is \`run\`, not \`silent\`. For \`result\`, leave out \`use\` and \`calls.after\`: the page shows the call alone, and \`what\` and \`ifNothing\` say what differs, with their sources. Never write down what comes out.`,
		`\`action\` is the heading of the edit and starts with a verb, such as "Test \`line\` instead of \`hasPosition\`", in up to ${MAX_ACTION} characters. \`ifNothing\` says what then happens, in one or two short sentences that do not repeat it or \`notice\`, and name the callers that something else tells, such as typed code. \`where\` is the thing it belongs to, which entries share, such as "Options of \`validate\`". \`what\` says for a reviewer what the thing was or is for. Each has up to ${MAX_TEXT} characters. A \`safe\` entry has only \`where\`, \`what\`, and its places.`,
		'`before` is on the base commit and `after` on the head commit: leave out `after` for something removed, and `before` for something new that callers now have to give. `name` and `signature` are spelled as in `lines`, which define it. For a gone name that the file still holds for something else, say what in `stillThere`. When the old name still works, `stillWorks` is the `file` and `lines` that take it.',
	],
	/** Returns the behaviours it shows. */
	covers: ({ entries }) => entries.flatMap(({ covers }) => covers),
	/** Checks the filled-in form. */
	async check(check, data, path, context) {
		check.keys(data, path, Object.keys(contract.form));
		check.statement(data.summary, `${path}.summary`, 400);

		const entries = check.list(data.entries, `${path}.entries`, 1, MAX_ENTRIES);
		const places = Object.entries(SIDES).flatMap(([when, side]) =>
			entries.map((entry) => [side, entry[when]?.file]).filter(([, file]) => file && isInside(file)),
		);

		// Reads the files together, because each is a call to GitHub, and the checks below take one after another.
		await Promise.all(places.map(([side, file]) => context.getFile(side, file)));

		for (const [index, entry] of entries.entries()) {
			await checkEntry(check, entry, `${path}.entries[${index}]`, context);
		}

		if (entries.length > 0 && entries.every(({ notice }) => notice === 'safe')) {
			check.add(
				`${path}.entries`,
				'ask nothing of anyone, so there is no contract to show; remove these names from `change.publicChanges`, or give `skip` with that reason',
			);
		}

		const names = entries.flatMap(({ before, after, find }) => [before?.name, after?.name, find]);

		for (const name of listOf(context.publicChanges).filter((item) => !names.includes(item))) {
			check.add(`${path}.entries`, `have none for "${name}", which \`change.publicChanges\` names`);
		}
	},
};
