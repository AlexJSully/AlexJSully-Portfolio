// Renders what every page of recorded situations has: how a situation was played, who played the services, and what the
// model wrote for it.
import { sayStep } from '../lib/browser/say-step.mjs';
import { nameThings } from '../lib/browser/scene-setup.mjs';
import { escapeHtml, inlineCode, plural } from './page.mjs';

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
	const limit = services.some(({ kind }) => kind !== 'own')
		? '<p class="muted">The project was given the addresses of the stand-ins. A call to another address, such as one that is fixed in the code, is not in this record and can have reached a real service.</p>'
		: '';
	const own = cases.filter(({ answers = [] }) => answers.length > 0);
	const text = [
		...services.map(
			({ name, answers }) => `// ${name}\n${answers.map((answer) => JSON.stringify(answer)).join('\n')}`,
		),
		...own.map(
			({ title, answers }) =>
				`// First, in "${title}"\n${answers.map((answer) => JSON.stringify(answer)).join('\n')}`,
		),
	].join('\n\n');

	return `<section class="card"><h2>Who answered the calls</h2><ul class="played">${rows.join('')}</ul>${limit}<details class="fold"><summary>Show the made-up answers</summary><pre class="source" tabindex="0" translate="no">${escapeHtml(text)}</pre></details></section>`;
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
 * Cuts two texts down to the lines around the first that differs.
 *
 * @param {string} before What came out before.
 * @param {string} after What came out after.
 * @returns {{ before: string, after: string }} Both, with a line for what is left out.
 */
export function cutOutputs(before, after) {
	const [older, newer] = [before, after].map((text) => text.split('\n'));
	const first = older.findIndex((line, index) => line !== newer[index]);
	const start = Math.max(
		0,
		(first === -1 ? Math.min(older.length, newer.length) : first) - Math.floor(MOST_LINES / 3),
	);
	const from = older.length > MOST_LINES || newer.length > MOST_LINES ? start : 0;
	const cut = (lines) => {
		const rest = lines.length - from - MOST_LINES;

		return [
			...(from > 0 ? [`… ${plural(from, 'line')} above`] : []),
			...lines.slice(from, from + MOST_LINES),
			...(rest > 0 ? [`… ${plural(rest, 'more line')}`] : []),
		].join('\n');
	};

	return { before: cut(older), after: cut(newer) };
}
