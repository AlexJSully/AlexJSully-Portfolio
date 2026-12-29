// Renders what every page of recorded situations has: how a situation was played, who played the services, and what the
// model wrote for it.
import { sayStep } from '../lib/browser/say-step.mjs';
import { nameThings } from '../lib/browser/scene-setup.mjs';
import { markSamples } from './diagram/sample.mjs';
import { MADE_UP, escapeHtml, inlineCode, plural, renderMadeUp } from './page.mjs';

/** Who runs a service, in the words of a reader. */
const KINDS = {
	cloud: 'a cloud service',
	'third-party': 'a service of someone else',
	internal: 'another service of the same people',
	own: "the project's own server",
};

/** The most lines of what came out that a page shows. */
const MOST_LINES = 24;

/** Style of these parts. */
export const SITUATION_STYLE = `
.way{margin:4px 0 12px;color:var(--muted)}
.source{margin:0;padding:8px 12px;border:1px solid var(--line);border-radius:6px;background:var(--inset);color:var(--fg);white-space:pre-wrap;overflow-wrap:anywhere}
.source{max-height:420px;overflow:auto}
.played{display:grid;gap:8px;margin:0;padding:0;list-style:none}
.fold{margin-top:10px}
.fold>*+*{margin-top:8px}
`;

/** Says which command, requests or steps play a situation. */
function describeWay({ command, requests, page }, { scene, screen }) {
	if (command) {
		return `Run \`${command}\``;
	}

	if (requests) {
		return `Send ${requests.map(({ call }) => `\`${call}\``).join(', then ')} to the project's server, which has just started`;
	}

	const steps = nameThings(page.steps, scene?.things).map((step) => sayStep(step, screen?.show === 'phone'));

	return [`Open \`${page.path}\``, ...steps].join('. ');
}

/**
 * Renders how a situation was played.
 *
 * @param {import('../lib/runs/run-case.mjs').Case} item The situation.
 * @param {Record<string, any>} run The run, with the scene and the screen of its pages.
 * @returns {string} HTML.
 */
export function renderWay(item, run) {
	return `<p class="way">${inlineCode(`${describeWay(item, run)}.`)}</p>`;
}

/**
 * Marks what comes out of a situation when it depends on something that was made up for the page.
 *
 * @param {import('../lib/runs/stand-in.mjs').Service[]} services The services that stand-ins play.
 * @param {{ path: string }[]} files The files that were added to both commits.
 * @returns {string} HTML, empty when nothing was made up.
 */
export function markMadeUp(services, files) {
	const sources = [
		...services.map(({ name }) => `made-up answers of ${name}`),
		...(files.length > 0 ? ['files that were written for this page'] : []),
	];

	return sources.length > 0
		? renderMadeUp(`What comes out depends on ${new Intl.ListFormat('en-CA').format(sources)}.`)
		: '';
}

/** Writes an answer of a stand-in as JSON. Says only that a late one is late, because how late is made up as well. */
function writeAnswer({ afterMs, ...answer }) {
	return `${JSON.stringify(answer)}${afterMs === undefined ? '' : ' // answers late'}`;
}

/**
 * Says who played the services, with the answers behind a fold.
 *
 * @param {import('../lib/runs/stand-in.mjs').Service[]} services The services.
 * @param {{ title: string, answers?: object[] }[]} cases The situations, which can have answers of their own.
 * @returns {string} HTML, empty when there are none.
 */
export function renderServices(services, cases) {
	if (services.length === 0) {
		return '';
	}

	const rows = services.map(
		({ name, kind }) =>
			`<li><strong>${escapeHtml(name)}</strong>, ${KINDS[kind]}, was played by a stand-in on this computer, with made-up answers.${kind === 'own' ? ' A call without such an answer reached the real code.' : ''}</li>`,
	);
	const outside = services.filter(({ kind }) => kind !== 'own');
	const isOnPage = ({ hosts = [] }) => hosts.length > 0;
	const limits = [
		'How long an answer takes is not shown, because that says nothing about the real service.',
		...(outside.some(isOnPage)
			? [
					"The page ran in a browser that reaches nothing outside this computer. What the project's own server calls is not in this record.",
				]
			: []),
		...(outside.some((service) => !isOnPage(service))
			? [
					'The project was given the addresses of the stand-ins. A call to another address, such as one that is fixed in the code, is not in this record and can have reached a real service.',
				]
			: []),
	];
	const own = cases.filter(({ answers = [] }) => answers.length > 0);
	const text = [
		...services.map(({ name, answers }) => `// ${name}\n${answers.map(writeAnswer).join('\n')}`),
		...own.map(({ title, answers }) => `// First, in "${title}"\n${answers.map(writeAnswer).join('\n')}`),
	].join('\n\n');

	return `<section class="card"><h2>Who answered the calls ${MADE_UP}</h2><ul class="played">${rows.join('')}</ul><p class="muted">${limits.join(' ')}</p><details class="fold"><summary>Show the made-up answers</summary><pre class="source" tabindex="0" translate="no">${escapeHtml(text)}</pre></details></section>`;
}

/**
 * Renders the files that the model added to both commits.
 *
 * @param {{ path: string, text: string }[]} files The files.
 * @returns {string} HTML, empty when there are none.
 */
export function renderAdded(files) {
	return files.length > 0
		? `<section class="card"><details><summary>Show ${files.length === 1 ? 'the file' : plural(files.length, 'file')} added to both commits to record this</summary>${files.map(({ path, text }) => `<p><code translate="no">${escapeHtml(path)}</code></p><pre class="source" tabindex="0" translate="no">${escapeHtml(text)}</pre>`).join('')}</details></section>`
		: '';
}

/**
 * Counts the lines of each version to show, so that both stop at the same place. A line that both have is otherwise
 * marked as gone where only the cut leaves it out.
 */
function findEnds(older, newer) {
	const marked = markSamples([{ sample: older }, { sample: newer }]);
	let ends = [0, 0];

	for (;;) {
		const changed = marked.map((lines, side) => {
			const kept = lines.findIndex(({ change }, index) => index >= ends[side] && !change);

			return (kept === -1 ? lines.length : kept) - ends[side];
		});
		const isCut = changed.some((count, side) => ends[side] + count > MOST_LINES);

		ends = ends.map((end, side) => Math.min(end + changed[side], MOST_LINES));

		if (isCut || ends.includes(MOST_LINES) || ends[0] === older.length) {
			return ends;
		}

		ends = ends.map((end) => end + 1);
	}
}

/**
 * Cuts two texts down to the lines around the first that differs.
 *
 * @param {string} before What came out before.
 * @param {string} after What came out after.
 * @returns {{ before: string, after: string }} Both, with a line for what is left out.
 */
export function cutOutputs(before, after) {
	const texts = [before, after].map((text) => text.split('\n'));
	const [older, newer] = texts;
	const first = older.findIndex((line, index) => line !== newer[index]);
	const start = Math.max(
		0,
		(first === -1 ? Math.min(older.length, newer.length) : first) - Math.floor(MOST_LINES / 3),
	);
	const from = texts.some(({ length }) => length > MOST_LINES) ? start : 0;
	const shown = texts.map((lines) => lines.slice(from));
	const ends = findEnds(...shown);
	const rests = shown.map((lines, side) => lines.slice(ends[side]));
	const more = rests[0].join('\n') === rests[1].join('\n') ? '' : ', with more differences';
	const [cutBefore, cutAfter] = shown.map((lines, side) =>
		[
			...(from > 0 ? [`… ${plural(from, 'line')} above`] : []),
			...lines.slice(0, ends[side]),
			...(rests[side].length > 0 ? [`… ${plural(rests[side].length, 'more line')}${more}`] : []),
		].join('\n'),
	);

	return { before: cutBefore, after: cutAfter };
}
