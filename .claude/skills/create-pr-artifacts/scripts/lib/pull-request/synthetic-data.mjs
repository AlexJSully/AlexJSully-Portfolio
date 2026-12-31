// Finds every piece of data that a page shows or is made with, refuses what can be about a real person or system, and
// asks an auditor about each piece.
import { CliError } from '../core/cli-error.mjs';
import { privateValueProblems } from '../core/text/guard.mjs';
import { eachOnce, findHosts, findPersonal, textsIn } from '../core/text/private-data.mjs';
import { ownerOf } from '../project/docs-hosts.mjs';
import { listOf } from './forms/checker.mjs';
import { isInProject } from './proofs/names.mjs';

/** What to write in place of a value that can be real. Every message about one holds it. */
const WRITE_SYNTHETIC =
	'write synthetic data in its place: a plainly fictional name, and a value that is kept for nobody, such as 555-0100, robin@example.com, 192.0.2.1 or https://shop.example';

/**
 * One piece of data.
 *
 * @typedef {object} Piece
 * @property {string} path Its path in the data file.
 * @property {string} name What it is, for a person.
 * @property {string} text All of it.
 */

/** Actions of a step whose value is data and no key, place or time. */
const TYPED = ['fill', 'type', 'select', 'store'];

/** Returns a value as text. */
const asText = (value) => (typeof value === 'string' ? value : JSON.stringify(value, null, 1));

/** Returns one piece, or none when it holds nothing. */
function piece(path, name, value) {
	const isEmpty =
		value === undefined ||
		value === null ||
		value === '' ||
		(typeof value === 'object' && !Object.keys(value).length);

	return isEmpty ? [] : [{ path, name, text: asText(value) }];
}

/** Returns the files of a list, each as one piece. */
const filesIn = (files, path) =>
	listOf(files).flatMap((file, index) => piece(`${path}[${index}]`, `The file ${file?.path}`, file?.text));

/** Returns what leads to each stand-in, and what it answers. */
const answersOf = (services, path) =>
	listOf(services).flatMap((service, index) => [
		...piece(`${path}[${index}].env`, `The settings that lead to the stand-in for ${service?.name}`, service?.env),
		...piece(`${path}[${index}].answers`, `The answers of the stand-in for ${service?.name}`, service?.answers),
	]);

/** Returns what is typed and stored on a page, and its address. */
function pageOf(page, path, name) {
	const typed = listOf(page?.steps)
		.filter((step) => TYPED.includes(step?.action))
		.map(({ value }) => value);

	return piece(path, name, typed.length > 0 || page?.path?.includes('?') ? { path: page.path, typed } : null);
}

/** Returns the data of recorded situations. */
const casesOf = (cases, path) =>
	listOf(cases).flatMap((item, index) => {
		const at = `${path}[${index}]`;

		return [
			...listOf(item?.requests).flatMap((request, place) =>
				piece(`${at}.requests[${place}]`, `The request ${request?.call}`, request),
			),
			...piece(`${at}.answers`, `The answers of stand-ins in "${item?.title}"`, item?.answers),
			...piece(`${at}.command`, `The command of "${item?.title}"`, item?.command),
			...pageOf(item?.page, `${at}.page`, `What is typed in "${item?.title}"`),
		];
	});

/** Returns the data of a form that plays situations. */
const playedIn = (form, path) => [
	...filesIn(form?.files, `${path}.files`),
	...answersOf(form?.services, `${path}.services`),
	...casesOf(form?.cases, `${path}.cases`),
];

/** Returns the data that a diagram of the data is made with. */
function recordedIn({ architecture }) {
	const path = 'architecture.data.recorded';
	const { inputs, reads, files, services, command } = architecture?.data?.recorded ?? {};

	return [
		...filesIn(inputs, `${path}.inputs`),
		...filesIn(reads, `${path}.reads`),
		...filesIn(files, `${path}.files`),
		...answersOf(services, `${path}.services`),
		...piece(`${path}.command`, 'The command that sends the records', command),
	];
}

/** Returns the data of a demo. */
const filmedIn = ({ demo }) => [
	...filesIn(demo?.files, 'demo.files'),
	...piece('demo.env', 'The settings of the demo', demo?.env),
	...piece('demo.prepare', 'The commands before the demo', demo?.prepare),
	...piece('demo.start', 'The command that serves the demo', demo?.start),
	...listOf(demo?.scenes).flatMap((item, index) => [
		...piece(`demo.scenes[${index}].command`, `The command of "${item?.title}"`, item?.command),
		...piece(`demo.scenes[${index}].text`, `The card "${item?.title}"`, item?.text),
		...pageOf(item, `demo.scenes[${index}].steps`, `What is typed in "${item?.title}"`),
	]),
];

/**
 * Lists every piece of data that the pages show or are made with. The code of the project is none.
 *
 * @param {Record<string, any>} data The data file.
 * @returns {Piece[]} The pieces.
 */
export function syntheticIn(data) {
	const { scene, performance, contract } = data;

	return [
		...piece('scene.store', 'What the pages have stored', scene?.store),
		...piece('scene.set', 'The script that puts the scene in place', scene?.set),
		...recordedIn(data),
		...playedIn(data.network, 'network'),
		...playedIn(data['bug-fix'], 'bug-fix'),
		...filesIn(performance?.files, 'performance.files'),
		...pageOf(performance?.page, 'performance.page', 'What is typed on the measured page'),
		...listOf(performance?.timing).flatMap((timing, index) =>
			piece(
				`performance.timing[${index}].command`,
				`What runs for "${timing?.name}"`,
				timing?.command ?? timing?.request,
			),
		),
		...listOf(data['visual-diff']?.states).flatMap((state, index) =>
			pageOf(state, `visual-diff.states[${index}]`, `What is typed for "${state?.title}"`),
		),
		...filesIn(contract?.files, 'contract.files'),
		...answersOf(contract?.services, 'contract.services'),
		...listOf(contract?.entries).flatMap((entry, index) => [
			...(entry?.calls?.file
				? []
				: piece(`contract.entries[${index}].calls`, 'The example of a caller', entry?.calls)),
			...piece(`contract.entries[${index}].outcome`, 'What the code of a caller runs', entry?.outcome),
		]),
		...filmedIn(data),
	];
}

/** Returns the hosts of the pages with documentation that the data names. */
const documented = (sources) =>
	Object.values(sources ?? {})
		.flatMap((source) => [source?.docs, source?.link])
		.filter((address) => URL.canParse(address ?? ''))
		.map((address) => new URL(address).hostname);

/** Returns whether the code of the project, a source of the data, or an official documentation names a site. */
async function isKnownSite(host, sources, commits) {
	if (documented(sources).includes(host) || ownerOf(`https://${host}/`)) {
		return true;
	}

	return isInProject(host, { commits });
}

/**
 * Refuses data that can be about a real person or system. A problem names the place and the kind, and the value
 * only where it is the host of a site.
 *
 * @param {import('./forms/checker.mjs').Checker} check Collects the problems.
 * @param {Record<string, any>} data The data file.
 * @param {import('../project/commits.mjs').Commits} commits The two commits.
 */
export async function checkSyntheticData(check, data, commits) {
	const pieces = syntheticIn(data).map((item) => ({ ...item, personal: findPersonal(item.text) }));

	await Promise.all(
		pieces.map(async ({ path, text, personal }) => {
			const kinds = new Set([...personal.map(({ kind }) => `contains ${kind}`), ...privateValueProblems(text)]);
			const hosts = await Promise.all(
				findHosts(text).map(async (host) => ((await isKnownSite(host, data.sources, commits)) ? [] : [host])),
			);

			kinds.forEach((problem) => check.add(path, `${problem}; ${WRITE_SYNTHETIC}`));
			hosts
				.flat()
				.forEach((host) =>
					check.add(
						path,
						`names the site ${host}, which neither the project nor a source of the data names; ${WRITE_SYNTHETIC}`,
					),
				);
		}),
	);

	const told = new Set(pieces.flatMap(({ personal }) => personal.map(({ value }) => value)));

	for (const [name, part] of Object.entries(data)) {
		// Official documentation that a source quotes can hold a real number or address.
		const others = name === 'sources' ? [] : personalIn(part).filter(({ value }) => !told.has(value));

		(await foreignKinds(commits, others)).forEach((kind) =>
			check.add(name, `contains ${kind}; ${WRITE_SYNTHETIC}`),
		);
	}
}

/**
 * Returns what an auditor is asked about each piece of data.
 *
 * @param {Record<string, any>} data The data file, without a mistake in its form.
 * @returns {import('./proofs/proofs.mjs').Entry[]} One entry for each piece.
 */
export const proveSynthetic = (data) =>
	syntheticIn(data).map(({ path, name, text }) => ({
		path,
		text: `${name}: this data is synthetic. It is about no real person, account, organization or system, and has the form that the code reads.`,
		isCompound: true,
		evidence: [{ name, text }],
	}));

/**
 * Returns whether the code of the project holds a value, as it is shown or as digits alone. A network address counts only as
 * it is shown, because its digits alone can be any number.
 */
async function isInCode({ kind, value }, commits) {
	const spellings =
		kind === 'a public network address'
			? [value]
			: [...new Set([value, value.replace(/[^\da-f:.+]/gi, ''), value.replace(/\D/g, '')])];
	const found = await Promise.all(spellings.map((words) => isInProject(words, { commits })));

	return found.includes(true);
}

/** Returns the kinds of what was found that the code of the project does not hold, each once. */
async function foreignKinds(commits, found) {
	const kinds = await Promise.all(found.map(async (item) => ((await isInCode(item, commits)) ? [] : [item.kind])));

	return [...new Set(kinds.flat())];
}

/**
 * Refuses what a run gave or a page showed when it can be about a real person or system. A value that stands in the code
 * of the project may be shown, as that code may.
 *
 * @param {import('../project/commits.mjs').Commits} commits The two commits.
 * @param {import('../core/text/private-data.mjs').Personal[]} found What can be about one.
 * @param {string} where What holds it, for a person.
 * @throws {CliError} When the code holds not all of it. The message names the kinds, and no value.
 */
export async function requireSynthetic(commits, found, where) {
	const kinds = await foreignKinds(commits, found);

	if (kinds.length > 0) {
		throw new CliError(
			`${where} holds ${kinds.join(' and ')}, which the code of the project does not, so nothing of it was kept. Find the data that it came from, ${WRITE_SYNTHETIC}, and build again`,
		);
	}
}

/** A picture or a film as text, which holds no words. */
const ENCODED = /^data:[^,]+;base64,/;

/** Returns a value as JSON, where the name of a field stands before its number, without its pictures. */
const asJson = (value) =>
	JSON.stringify(value, (_key, inner) => (typeof inner === 'string' && ENCODED.test(inner) ? '' : inner), 1) ?? '';

/**
 * Finds what can be about a real person or system in every text and number of a value.
 *
 * @param {unknown} value The value, such as what a run recorded.
 * @returns {import('../core/text/private-data.mjs').Personal[]} What was found.
 */
export function personalIn(value) {
	const texts = [...new Set(textsIn(value))].filter((text) => !ENCODED.test(text)).join('\n');

	return eachOnce([texts, asJson(value)].flatMap(findPersonal));
}
