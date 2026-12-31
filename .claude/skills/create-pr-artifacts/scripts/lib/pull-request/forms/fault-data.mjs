// The data that sets off a fault: where it stands among what a situation is played with, and its checks.
import { basename } from 'node:path';
import { listOf } from './checker.mjs';

/** The most characters of each part. */
const MAX_LOOK = 200;
const MAX_TEXT = 300;

/** What to fill in for a situation. */
export const BLANK_DATA = { from: 'demo/order.json', look: '', text: '' };

/** What the form does not show. */
export const DATA_RULE = `\`data\` of a situation shows the reader what goes in, and what in it matters, above what comes out. \`from\` names where it stands: the \`path\` of one of \`files\`, the \`call\` of a request with a body, or the \`name\` of a service with its answers. \`look\` is a part of one of its lines, which the page marks. \`text\` says in up to ${MAX_TEXT} characters, with a source, what that line is, and why the old code goes wrong on it, or for a \`control\` why it does not. Where other data sets the fault off too, it says which, such as any document with an error. **Put the data in a file of its own that the command reads, never as a text inside a program**: a reader cannot find it there. Name the file for what it holds. A situation with a \`command\` or \`requests\` needs \`data\`, and one with a \`page\` only when more than its steps decides it. When the fault comes with any data, or with none, write \`{"skip":"the reason"}\` with a source, which the page shows.`;

/** Returns a value as the text that a page shows. */
const asText = (value) => (typeof value === 'string' ? value : JSON.stringify(value, null, 2));

/**
 * One text that goes into a situation.
 *
 * @typedef {{ name: string, path?: string, text: string }} Given
 */

/** Lists everything that goes into a situation and that a page can show. */
const listGiven = ({ files, services }, { requests, answers }) => [
	...listOf(files).map((file) => ({ name: file?.path, path: file?.path, text: String(file?.text ?? '') })),
	...listOf(requests)
		.filter((request) => request?.body !== undefined)
		.map(({ call, body }) => ({ name: call, text: asText(body) })),
	...[
		...listOf(answers),
		...listOf(services).flatMap((service) =>
			listOf(service?.answers).map((answer) => ({ ...answer, service: service.name })),
		),
	]
		.filter((answer) => answer?.body !== undefined)
		.map(({ service, body }) => ({ name: service, text: asText(body) })),
];

/** Returns whether one line of a text holds some words. */
const holds = (text, words) => text.split('\n').some((line) => line.includes(words));

/**
 * Finds the data that a situation points at.
 *
 * @param {{ files?: unknown, services?: unknown }} form The files and the services of the form.
 * @param {Record<string, any>} item The situation.
 * @returns {Given | undefined} The text that holds what the page marks, or nothing when none does.
 */
export const findData = (form, item) =>
	listGiven(form, item).find(({ name, text }) => name === item.data.from && holds(text, item.data.look));

/** Returns whether a command, or a file that was added beside it, names a file. */
const isNamed = (path, command, files) =>
	command.includes(basename(path)) ||
	listOf(files).some((file) => file?.path !== path && String(file?.text ?? '').includes(basename(path)));

/**
 * Checks the data of a situation.
 *
 * @param {import('./checker.mjs').Checker} check Collects the problems.
 * @param {Record<string, any>} item The situation.
 * @param {string} at Its path in the data file.
 * @param {{ files?: unknown, services?: unknown }} form The files and the services of the form.
 */
export function checkFaultData(check, item, at, form) {
	const path = `${at}.data`;
	const { data, page, command, title: about } = item;

	if (data === undefined) {
		if (page === undefined) {
			check.add(
				path,
				'is missing: show the data that goes in, or write {"skip":"the reason"} when none decides it',
			);
		}

		return;
	}

	if (data?.skip !== undefined) {
		check.keys(data, path, ['skip']);
		check.statement(data.skip, `${path}.skip`, MAX_TEXT, { needsSource: true, about });

		return;
	}

	check.keys(data, path, Object.keys(BLANK_DATA));

	const { from, look, text } = data ?? {};
	const names = [...new Set(listGiven(form, item).map(({ name }) => name))];

	if (!names.includes(from)) {
		check.add(`${path}.from`, `must be one of ${names.join(', ') || '`files`, which has none'}`);

		return;
	}

	if (!check.text(look, `${path}.look`, MAX_LOOK)) {
		return;
	}

	const found = findData(form, item);

	if (!found) {
		check.add(`${path}.look`, `"${look}" is not in one line of ${from}`);

		return;
	}

	if (found.path && command && !isNamed(found.path, String(command), form.files)) {
		check.add(
			`${path}.from`,
			`${found.path} is named neither by the command nor by another file, so nothing shows that it is read; let the command read the data from a file of its own`,
		);
	}

	check.statement(text, `${path}.text`, MAX_TEXT, {
		beside: [{ name: 'The data that goes in', form: { [from]: found.text } }],
		needsSource: true,
		about,
	});
}
