// Renders what every page of recorded situations has: how a situation was played, who played the services, and what the
// model wrote for it.
import { isStored, isTyped } from '../../lib/browser/capture.mjs';
import { joinWaits, sayStep } from '../../lib/browser/say-step.mjs';
import { nameThings } from '../../lib/browser/scene-setup.mjs';
import { withoutBackticks } from '../../lib/core/text/code-span.mjs';
import { markSamples } from '../diagram/sample.mjs';
import { PORT, quote, serveCommands, setUp } from '../page/methods.mjs';
import { holdCode } from '../text/code.mjs';
import { SYNTHETIC, capitalize, escapeHtml, inlineCode, plural, renderSynthetic, scrollable } from '../text/html.mjs';
import { renderFold, renderSection } from './section.mjs';

/** Who runs a service, in the words of a reader. */
const KINDS = {
	cloud: 'a cloud service',
	'third-party': 'a service of someone else',
	internal: 'another service of the same people',
	own: "the project's own server",
};

/** Port of the first stand-in in the commands that repeat a page. */
const STAND_IN_PORT = 4010;

/** The most lines of what came out that a page shows. */
const MOST_LINES = 24;

/** Style of these parts. */
export const SITUATION_STYLE = `
.way{margin:4px 0 12px;color:var(--muted)}
.listing{margin:0;padding:8px 12px;border:1px solid var(--line);border-radius:6px;background:var(--inset);color:var(--fg);max-height:420px;overflow:auto;tab-size:4}
.played{display:grid;gap:8px;margin:0;padding:0;list-style:none}
`;

/** Says which command, requests or steps play a situation. */
function describeWay({ command, requests, page }, { scene, screen }) {
	if (command) {
		return `Run \`${command}\``;
	}

	if (requests) {
		return `Send ${requests.map(({ call }) => `\`${call}\``).join(', then ')} to the project's server, which has just started`;
	}

	const steps = joinWaits(nameThings(page.steps, scene?.things)).map((step) =>
		sayStep(step, screen?.show === 'phone'),
	);

	return [`Open \`${page.path}\``, ...steps].join('. ');
}

/**
 * Renders how a situation was played.
 *
 * @param {import('../../lib/runs/run-case.mjs').Case} item The situation.
 * @param {Record<string, any>} run The run, with the scene and the screen of its pages.
 * @param {string} [lead] What to write before it.
 * @returns {string} HTML.
 */
export function renderWay(item, run, lead = 'How the scripts played it: ') {
	return `<p class="way">${inlineCode(`${lead}${describeWay(item, run)}.`)}</p>`;
}

/** Names what is synthetic for a situation and can decide what comes out of it. */
function listSynthetic({ services, files, scene }, { requests = [], page }) {
	const steps = page?.steps ?? [];

	return [
		...services.map(({ name }) => `synthetic answers of ${name}`),
		...(files.length > 0 ? ['files that were written for this page'] : []),
		...(requests.some(({ body }) => body !== undefined) ? ['synthetic content of its requests'] : []),
		...(page && scene && scene.synthetic !== false ? ['a synthetic scene'] : []),
		...(steps.some(isStored) ? ['synthetic saved data'] : []),
		...(steps.some(isTyped) ? ['synthetic text that is typed in'] : []),
	];
}

/**
 * Marks what comes out of a situation when it depends on something that is synthetic for the page.
 *
 * @param {{ services: import('../../lib/runs/stand-in.mjs').Service[], files: { path: string }[], scene?: { synthetic?: boolean } }} given
 *     The services that stand-ins play, the files that were added to both commits, and the scene of the pages.
 * @param {import('../../lib/runs/run-case.mjs').Case} item The situation.
 * @returns {string} HTML, empty when nothing is synthetic.
 */
export function markSynthetic(given, item) {
	const sources = listSynthetic(given, item);

	return sources.length > 0
		? renderSynthetic(`What comes out depends on ${new Intl.ListFormat('en-CA').format(sources)}.`)
		: '';
}

/** Returns the commands that play one situation. */
function repeatCase({ title, command, requests, page }) {
	const about = `# ${withoutBackticks(title)}`;

	if (command) {
		return [about, command];
	}

	if (requests) {
		return [
			about,
			...requests.map(({ call, body }) => {
				const [method, path] = call.split(' ');
				const isText = typeof body === 'string';
				const sent =
					body === undefined
						? ''
						: ` -H 'content-type: ${isText ? 'text/plain' : 'application/json'}' -d ${quote(isText ? body : JSON.stringify(body))}`;

				return `curl -i -X ${method}${sent} ${quote(`http://localhost:${PORT}${path}`)}`;
			}),
		];
	}

	return [`${about}: open http://localhost:${PORT}${page.path}, and follow its steps above.`];
}

/** Returns the commands that put stand-ins in the place of services. */
function repeatServices(services) {
	return services.flatMap(({ name, env = {}, hosts = [] }, index) => {
		const address = `http://localhost:${STAND_IN_PORT + index}`;
		const variables = Object.entries(env).map(
			([variable, value]) => `export ${variable}=${quote(value.replaceAll('{url}', address))}`,
		);

		return [
			...(variables.length > 0
				? [`# Start a server at ${address} that gives the answers of ${name}, shown above.`, ...variables]
				: []),
			...(hosts.length > 0
				? [`# In the browser, give calls to ${hosts.join(', ')} the answers of ${name}, shown above.`]
				: []),
		];
	});
}

/**
 * Returns how a page of recorded situations was made.
 *
 * @param {Record<string, any>} run The run, which holds the pull request, how it was built and served, and the `versions` of
 *     the programs that ran.
 * @param {{ services: import('../../lib/runs/stand-in.mjs').Service[], files: { path: string }[], cases: import('../../lib/runs/run-case.mjs').Case[] }} given
 *     What the page played.
 * @param {string} ran What the scripts did, in a sentence.
 * @returns {import('../page/methods.mjs').Making} How it was made.
 */
export function makingOf(run, { services, files, cases }, ran) {
	const synthetic = new Set(cases.flatMap((item) => listSynthetic({ services, files, scene: run.scene }, item)));
	const isServed = cases.some(({ requests, page }) => requests || page);
	const paths = files.map(({ path }) => path);

	return {
		ran: [ran],
		versions: run.versions,
		synthetic: [...synthetic].map((text) => `${capitalize(text)}.`),
		commands: [
			...setUp(run, run.app, paths),
			...repeatServices(services),
			...(isServed ? serveCommands(run.app, run.served ?? null) : []),
			'',
			...cases.flatMap(repeatCase),
		],
	};
}

/** Says how often each of several commits was played, such as `once`, `3 times` or `2 to 3 times`. */
export function countRuns(sides) {
	const counts = sides.map(({ runs }) => runs);
	const [fewest, most] = [Math.min(...counts), Math.max(...counts)];

	if (most === 1) {
		return 'once';
	}

	return `${fewest === most ? '' : `${fewest} to `}${most} times`;
}

/** Writes an answer of a stand-in as JSON. Says only that a late one is late, because nothing measured how late. */
function writeAnswer({ afterMs, ...answer }) {
	return `${JSON.stringify(answer)}${afterMs === undefined ? '' : ' // answers late'}`;
}

/**
 * Says who played the services, with the answers behind a fold.
 *
 * @param {import('../../lib/runs/stand-in.mjs').Service[]} services The services.
 * @param {{ title: string, answers?: object[] }[]} cases The situations, which can have answers of their own.
 * @returns {string} HTML, empty when there are none.
 */
export function renderServices(services, cases) {
	if (services.length === 0) {
		return '';
	}

	const rows = services.map(
		({ name, kind, why }) =>
			`<li><strong>${escapeHtml(name)}</strong>, ${KINDS[kind]}, was played by a stand-in on this computer, with synthetic answers.${kind === 'own' ? ' A call without such an answer reached the real code.' : ''} ${inlineCode(why)}</li>`,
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

	return renderSection(
		`Who answered the calls ${SYNTHETIC}`,
		`<ul class="played">${rows.join('')}</ul><p class="muted">${limits.join(' ')}</p>${renderFold('The synthetic answers', `<pre class="listing"${scrollable('The synthetic answers')} translate="no">${escapeHtml(text)}</pre>`)}`,
	);
}

/**
 * Renders the files that the model added to both commits.
 *
 * @param {{ path: string, text: string }[]} files The files.
 * @returns {string} HTML, empty when there are none.
 */
export function renderAdded(files) {
	return files.length > 0
		? renderSection(
				`${files.length === 1 ? 'The file' : plural(files.length, 'file')} added to both commits to record this`,
				files
					.map(({ path, text }) =>
						renderFold(
							`<code translate="no">${escapeHtml(path)}</code>`,
							`<pre class="listing"${scrollable(`Source of ${path}`)} translate="no">${holdCode({ path }, escapeHtml(text))}</pre>`,
						),
					)
					.join(''),
			)
		: '';
}

/**
 * Counts the lines of each version to show, so that both stop at the same place. A line that both have is otherwise
 * marked as gone where only the cut leaves it out.
 */
function findEnds(older, newer) {
	const marked = markSamples(older, newer);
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
