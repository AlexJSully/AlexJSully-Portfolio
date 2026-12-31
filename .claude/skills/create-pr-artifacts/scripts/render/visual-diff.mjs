// Renders every visual state of a pull request on one page, each with its screenshots, the pins on what
// changed, and what the pages printed and requested.
import { describeStored, describeTyped, isStored, isTyped } from '../lib/browser/capture.mjs';
import { choosePins } from '../lib/browser/compare-images.mjs';
import { sayStep } from '../lib/browser/say-step.mjs';
import { describeSetup } from '../lib/browser/scene-setup.mjs';
import { withoutBackticks } from '../lib/core/text/code-span.mjs';
import { shortSha } from '../lib/core/text/short-sha.mjs';
import { kindOf } from '../lib/pull-request/applicability.mjs';
import { renderChip } from './colours/chip.mjs';
import { PORT, serveCommands, setUp } from './page/methods.mjs';
import { renderPage } from './page/page.mjs';
import { RECORDED } from './page/sources.mjs';
import { compareStyle, renderChoices, renderComparison, renderModes } from './parts/compare.mjs';
import { renderFold, renderSection } from './parts/section.mjs';
import { TABS_STYLE, renderTabs } from './parts/tabs.mjs';
import { ON_FOCUS } from './parts/tip.mjs';
import { renderViewer } from './parts/viewer.mjs';
import { escapeHtml, inlineCode, plural, renderSynthetic, scrollable } from './text/html.mjs';

/** Limits that keep a page with many requests readable. */
const MAX_LOG_ROWS = 25;
const MAX_FILES = 12;

/** A region covering more of the screen than this gets a pin without an outline. */
const MOST_OF_THE_SCREEN = 0.5;

/** The nearest a pin's centre comes to an edge, in percent, so that its number is not cut off. */
const PIN_MARGIN = 4;

/** Width and height of a pin in pixels. */
const PIN_SIZE = 24;

/** Width in pixels of each picture when both stand side by side on a wide screen. */
const SPLIT_WIDTH = 512;

const STYLE = `
.pins-toggle{display:inline-flex;gap:6px;align-items:center;font-size:13px;cursor:pointer}
.only-size{font-size:13px;font-weight:600;white-space:nowrap}
@media (max-width:600px){.choices .about-size,.pins-toggle .wide{display:none}.pins-toggle{gap:4px;font-size:13px}.pins-toggle input{margin:0}.pins-toggle>span{display:inline-block}.pins-toggle>span::first-letter{text-transform:uppercase}}
.unchanged{margin-top:10px}
.state>p{margin-bottom:12px}
main:has([name=size][value=desktop]:checked) .size--mobile,main:has([name=size][value=mobile]:checked) .size--desktop{display:none}
.size--mobile .compare{max-width:420px;margin:auto}
main:has([name^=mode][value=split]:checked) .size--mobile .compare{max-width:780px}
main:has(#pins:not(:checked)) .pins{display:none}
.region{position:absolute;border:2px dashed var(--accent);border-radius:6px}
.region[data-active=true]{border-style:solid;box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 30%,transparent)}
.pin,.pin-list i{display:grid;place-items:center;width:${PIN_SIZE}px;height:${PIN_SIZE}px;border-radius:50%;background:var(--accent);color:var(--on-accent);font:700 13px/1 system-ui,sans-serif}
.pin{position:absolute;transform:translate(-50%,-50%);padding:0;border:2px solid #fff;cursor:pointer;pointer-events:auto;box-shadow:0 2px 6px rgb(0 0 0/.35)}
.pin:hover,.pin[data-active=true]{transform:translate(-50%,-50%) scale(1.2);z-index:1}
.pin:active{transform:translate(-50%,-50%)}
.pin-list{display:grid;gap:4px;margin:10px 0 0;padding:0;list-style:none}
.pin-list+p{margin-top:8px;font-size:13px}
.pin-list button{display:flex;flex-wrap:wrap;gap:4px 8px;align-items:center;width:100%;padding:5px 9px;border:1px solid var(--edge);border-radius:7px;background:var(--inset);color:var(--fg);font:inherit;font-size:13px;text-align:left;cursor:pointer}
.pin-list button:hover{border-color:var(--accent)}
.pin-list button:active{background:var(--accent-bg)}
.pin-list button[data-active=true]{border-color:var(--accent);background:var(--accent-bg)}
.pin-list i{flex:none;width:20px;height:20px}
.steps{padding-left:22px}
.files{margin:0;padding:0;list-style:none}
.files li{display:flex;flex-wrap:wrap;gap:2px 10px;padding:4px 0;overflow-wrap:anywhere}
.files li+li{border-top:1px solid var(--line)}
.files .added{color:var(--new)}.files .removed{color:var(--removed)}
`;

/** What a reader calls each size. */
const SIZE_NAMES = { desktop: 'Desktop', mobile: 'Phone' };

/** Highlights a pin, its outline, and its row together, or stops highlighting them. */
const SELECT_PIN = escapeHtml(
	"var id=this.dataset.pin,on=this.dataset.active!=='true';this.closest('.size').querySelectorAll('[data-pin]').forEach(function(e){var is=on&&e.dataset.pin===id;e.dataset.active=is;if(e.ariaPressed)e.ariaPressed=String(is)})",
);

/**
 * One size of a visual state.
 *
 * @typedef {object} CapturedView
 * @property {'desktop' | 'mobile'} size Which size.
 * @property {number} width Width in pixels.
 * @property {number} height Height in pixels.
 * @property {string | null} base Base screenshot as a data URI, or `null` where the page has no room for the pictures of this size.
 * @property {string | null} head Head screenshot as a data URI, or `null` with `base`.
 * @property {import('../lib/browser/compare-images.mjs').Region[]} regions What changed, largest first.
 * @property {string[]} names Name of the element in each pinned region.
 * @property {{ name: string, away: number }[]} [apart] The things of the scene that the steps leave at different places, and
 *     how many pixels lie between.
 * @property {boolean} [isBeyondShift] Whether the regions leave out what only moved with the view.
 * @property {number} unstable Squares that also differ between two captures of base.
 * @property {Record<'base' | 'head', { log: import('../lib/browser/browser.mjs').PageLog, steps: { title: string, status: string, actual?: string }[], emails: number }>} sides
 *     What each commit's page did.
 */

/** @typedef {{ title: string, summary: string, steps: import('../lib/browser/capture.mjs').Step[], setup?: import('../lib/browser/scene-setup.mjs').Setup, views: CapturedView[] }} CapturedState A state at every size, and the scene it starts from. */

/** Says in which part of a picture a region is, for example `top left`. */
function partOf({ x, y, width, height }, view) {
	const third = (middle, whole, names) => names[Math.min(2, Math.floor((middle / whole) * 3))];
	const across = third(x + width / 2, view.width, ['left', '', 'right']);
	const down = third(y + height / 2, view.height, ['top', '', 'bottom']);

	return [down, across].filter(Boolean).join(' ') || 'middle';
}

/** Returns a text without the marks of its code and its sources, for a place that shows only plain text. */
const sayPlain = (text) => withoutBackticks(text.replace(/\s*\[\^[^\]]+\]/g, ''));

/** Finds an element with its words in the name of a region, as in `button#menu "Open"`. */
const ELEMENT_WITH_WORDS = /([a-z][^\s"]*) (".*?")(?= → |, |$)/g;

/** Renders the name of a region with the words that a reader sees on screen first, and the element that holds them after. */
function renderName(title) {
	const elements = [...title.matchAll(ELEMENT_WITH_WORDS)].map(([, element]) => element);

	return elements.length > 0
		? `${escapeHtml(title.replace(ELEMENT_WITH_WORDS, '$2'))} <code class="muted">${escapeHtml([...new Set(elements)].join(' → '))}</code>`
		: escapeHtml(title);
}

/** Renders the numbered pins of one size, and the list that explains them, whose name says what differs. */
function renderPins({ width, height, regions, names }, summary) {
	const percent = (value, whole, margin = 0) =>
		Math.min(100 - margin, Math.max(margin, Math.round((value / whole) * 10_000) / 100));
	const pins = [];
	const rows = [];
	const sizes = [];

	const { pinned, unpinned } = choosePins(regions);

	for (const [index, region] of pinned.entries()) {
		const number = index + 1;
		const isMost = (region.width * region.height) / (width * height) > MOST_OF_THE_SCREEN;
		const isShared = names.filter((name) => name === names[index]).length > 1;
		// Without words of its own, the element around a region this large says nothing about it.
		const title =
			isMost && !names[index].includes('"')
				? 'Most of the screen'
				: `${names[index]}${isShared ? `, ${partOf(region, { width, height })}` : ''}`;
		const x = percent(isMost ? region.x : region.x + region.width / 2, width, PIN_MARGIN);
		const y = percent(region.y, height, PIN_MARGIN);
		const control = `type="button" data-pin="${number}" data-active="false" aria-pressed="false" onclick="${SELECT_PIN}"`;

		// A pin hides the outline of a region that is no larger than the pin itself.
		const isUnderPin = Math.max(region.width, region.height) * Math.min(1, SPLIT_WIDTH / width) <= PIN_SIZE;

		if (!isMost && !isUnderPin) {
			pins.push(
				`<span class="region" data-pin="${number}" style="left:${percent(region.x, width)}%;top:${percent(region.y, height)}%;width:${percent(region.width, width)}%;height:${percent(region.height, height)}%"></span>`,
			);
		}

		pins.push(
			`<button ${control} class="pin" style="left:${x}%;top:${y}%" data-tip="${escapeHtml(title)}"${ON_FOCUS} aria-label="${escapeHtml(`Pin ${number}: ${title}`)}">${number}</button>`,
		);
		rows.push(`<li><button ${control}><i>${number}</i>${renderName(title)}</button></li>`);
		sizes.push(`<li>${plural(region.pixels, 'changed pixel')} in ${region.width}×${region.height}</li>`);
	}

	return {
		pins: pins.join(''),
		list:
			rows.length > 0
				? `<ol class="pin-list" aria-label="${escapeHtml(`Pins: ${sayPlain(summary)}`)}">${rows.join('')}</ol>${unpinned > 0 ? `<p class="muted">Pins mark the ${pinned.length} largest of ${regions.length} changes.</p>` : ''}${renderFold('Size of each change', `<ol class="steps">${sizes.join('')}</ol>`)}`
				: '',
	};
}

/** Counts the changes of a state, by size where the sizes differ. */
function countChanges(views) {
	const [first, ...others] = views.map(({ regions }) => regions.length);

	if (others.every((count) => count === first)) {
		return first > 0 ? plural(first, 'change') : 'no change';
	}

	return views
		.filter(({ regions }) => regions.length > 0)
		.map(({ size, regions }) => `${plural(regions.length, 'change')} on ${SIZE_NAMES[size]}`)
		.join(', ');
}

/** Why a page can be without some of its pictures. */
const NO_ROOM = 'because GitHub takes no larger page';

/** Returns whether a size has pictures with a change on them. */
const showsChange = ({ base, regions }) => base !== null && regions.length > 0;

/** Says that a size shows no change, or that its pictures are left out, with a button for a size that shows one. */
function renderUnchanged({ size, base, regions }, views) {
	const other = views.find(showsChange);
	const found = regions.length > 0 ? `${plural(regions.length, 'change')} on` : 'Nothing changed on';
	const reason = base === null && regions.length > 0 ? ` Its pictures are left out, ${NO_ROOM}.` : '';
	const button = other
		? `<button type="button" class="press" onclick="${escapeHtml(`document.querySelector('[name=size][value=${other.size}]').checked=true`)}">Show ${SIZE_NAMES[other.size]}, with ${plural(other.regions.length, 'change')}</button>`
		: '';

	return `<div class="row unchanged"><p class="muted">${found} ${SIZE_NAMES[size]}.${reason}</p>${button}</div>`;
}

/** Says that the steps leave the view itself at different places, which no two pictures laid on each other can show. */
function renderApart({ apart = [], isBeyondShift }) {
	if (apart.length === 0) {
		return '';
	}

	const [{ name, away }] = apart.toSorted((one, other) => other.away - one.away);

	return `<p class="muted">After these steps the two commits show the view at different places: ${escapeHtml(name)} is ${plural(away, 'pixel')} away from where it is on the other. Compare them in Split.${isBeyondShift ? ' The pins mark what else is different.' : ''}</p>`;
}

/** Renders one size of a state. */
function renderView(pr, { title, summary, views }, view) {
	if (view.base === null) {
		return `<div class="size size--${view.size}">${renderUnchanged(view, views)}</div>`;
	}

	const { pins, list } = renderPins(view, summary);
	const label = `${withoutBackticks(title)} on ${view.size}`;
	// A quick pull on the curtain would otherwise start dragging the image, which lets go of the curtain.
	const picture = (source, when) =>
		`<img draggable="false" src="${source}" width="${view.width}" height="${view.height}" alt="${escapeHtml(`${label}, ${when}`)}">`;
	const difference = view.regions.length > 0 ? `. What differs: ${sayPlain(summary)}` : '';
	const comparison = renderComparison({
		label,
		sides: {
			before: { name: `Before · ${shortSha(pr.baseSha)}`, picture: picture(view.base, 'before') },
			after: { name: `After · ${shortSha(pr.headSha)}`, picture: picture(view.head, `after${difference}`) },
		},
		pins,
	});

	return `<div class="size size--${view.size}">${renderApart(view)}${comparison}${list || renderUnchanged(view, views)}</div>`;
}

/** Gathers what the pages printed and requested on both commits. */
function collectLogs(views) {
	const of = (side, kind) =>
		views.flatMap(({ size, sides }) => sides[side].log[kind].map((entry) => ({ side, size, ...entry })));
	const messages = [...of('base', 'console'), ...of('head', 'console')];
	const requests = [...of('base', 'requests'), ...of('head', 'requests')];
	const count = (list, side) => list.filter((entry) => entry.side === side).length;
	const errors = messages.filter(({ level }) => level === 'error');
	const failed = requests.filter(({ ok }) => !ok);

	return {
		messages,
		requests: [...failed, ...requests.filter(({ ok }) => ok)],
		errors: { base: count(errors, 'base'), head: count(errors, 'head') },
		failed: { base: count(failed, 'base'), head: count(failed, 'head') },
	};
}

/** Renders a table of log entries, shortened when it is long. */
function renderLogTable(caption, headings, rows) {
	if (rows.length === 0) {
		return `<p class="muted">${caption}: none.</p>`;
	}

	const cells = (row) => row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('');
	const rest = rows.length > MAX_LOG_ROWS ? `, first ${MAX_LOG_ROWS} of ${rows.length}` : '';

	return `<div class="scroll"${scrollable(caption)}><table><caption class="muted">${caption}${rest}</caption><thead><tr>${headings.map((heading) => `<th>${heading}</th>`).join('')}</tr></thead><tbody>${rows
		.slice(0, MAX_LOG_ROWS)
		.map((row) => `<tr>${cells(row)}</tr>`)
		.join('')}</tbody></table></div>`;
}

/** Renders one state with its evidence. The heading of the page already names the only one. */
function renderState(pr, state, number, isOnly) {
	const { title, summary, steps: followed, setup, views } = state;
	const { messages, requests, errors, failed } = collectLogs(views);
	const steps = ['Open the page', ...followed.map((step) => sayStep(step, step.on === 'mobile'))];
	const isReal = setup?.synthetic === false;
	const start = [isReal ? '' : describeSetup(setup), describeStored(followed), describeTyped(followed)]
		.filter(Boolean)
		.join(' ');

	const logs = `${renderLogTable(
		'Console errors, warnings and dialogs',
		['Commit', 'Screen', 'Level', 'Message', 'Location'],
		messages.map(({ side, size, level, text, location }) => [side, size, level, text, location]),
	)}${renderLogTable(
		'Requests, failures first',
		['Commit', 'Screen', 'Method', 'Path', 'Status'],
		requests.map(({ side, size, method, path, status }) => [side, size, method, path, status || 'no answer']),
	)}`;

	return `<div class="state state--${number}">${isOnly ? '' : `<h3 class="sr">${inlineCode(title)}</h3><p>${inlineCode(summary)}</p>`}${isReal ? `<p class="muted">${inlineCode(describeSetup(setup))}</p>` : ''}${start && renderSynthetic(start)}${views.map((view) => renderView(pr, state, view)).join('')}${renderFold(`Steps to this state (${steps.length})`, `<ol class="steps">${steps.map((step) => `<li>${inlineCode(step)}</li>`).join('')}</ol>`, { isOpen: true })}${renderFold(`Console and network: ${plural(errors.head, 'console error')} and ${plural(failed.head, 'failed request')} after, ${errors.base} and ${failed.base} before`, logs)}</div>`;
}

/** Says what the pictures of one state leave out. */
function limitsOf({ views }) {
	const sides = views.flatMap((view) => Object.values(view.sides));
	const blocked = [...new Set(sides.flatMap(({ log }) => log.blocked))].sort();
	const emails = Math.max(...sides.map((side) => side.emails));
	const stuck = views.flatMap((view) => view.sides.base.steps).find(({ status }) => status === 'failed');
	const limits = [
		{ text: 'Screenshots show one screen of the page at each size, not the whole page.' },
		{ text: 'Both commits get the same random numbers, so that random decoration looks the same.' },
	];

	if (blocked.length > 0) {
		limits.push({
			text: `Requests to other hosts were blocked, so content from them is missing: ${blocked.join(', ')}.`,
		});
	}

	if (emails > 0) {
		limits.push({ text: 'Email addresses are covered with dots.' });
	}

	if (stuck) {
		limits.push({
			text: `The base commit could not do \`${stuck.title}\`, so its screenshot shows the page before that step.`,
			isOfState: true,
		});
	}

	const [older, newer] = ['base', 'head'].map((side) =>
		views.map((view) => view.sides[side].status).find((status) => status >= 400),
	);
	const errors =
		older === newer
			? [[older, 'both commits, and their screenshots show']]
			: [
					[older, 'base, and its screenshot shows'],
					[newer, 'head, and its screenshot shows'],
				];

	for (const [status, where] of errors.filter(([found]) => found)) {
		limits.push({ text: `The page answered with status ${status} on ${where} that.`, isOfState: true });
	}

	for (const { size } of views.filter(({ base, regions }) => base === null && regions.length > 0)) {
		limits.push({ text: `The pictures on ${SIZE_NAMES[size]} are left out, ${NO_ROOM}.`, isOfState: true });
	}

	for (const { size, unstable } of views) {
		if (unstable > 0) {
			limits.push({
				text: `Parts of the ${size} page that change by themselves between two captures of base were ignored.`,
			});
		}
	}

	return limits;
}

/** Lists the limits of all states, each once, with the states that it holds for where it does not hold for the whole page. */
function listLimits(states) {
	const found = states.flatMap((state) => limitsOf(state).map((limit) => ({ ...limit, title: state.title })));

	return [...Map.groupBy(found, ({ text }) => text)].map(([text, alike]) => {
		const titles = new Intl.ListFormat('en-CA').format(alike.map(({ title }) => `"${title}"`));

		return alike[0].isOfState && states.length > 1 ? `In ${titles}: ${text}` : text;
	});
}

/** Renders the choice between states, and the styles that show only the chosen one. */
function renderStateChoice(states) {
	if (states.length === 1) {
		return { choice: '', style: '' };
	}

	const { html, style } = renderTabs({
		name: 'state',
		noun: 'state',
		label: 'State to compare',
		tabs: states.map(({ title, views }) => `${inlineCode(title)}<span class="muted">${countChanges(views)}</span>`),
	});
	const rules = states.map(
		(_, index) => `main:has(#state-${index + 1}:checked) .state:not(.state--${index + 1}){display:none}`,
	);

	return { choice: html, style: [style, ...rules].join('\n') };
}

/** Renders the name of the only size there is. */
const renderOnlySize = ([[, text]], [[, note]]) =>
	`<span class="only-size">${text}<span class="muted">${note}</span></span>`;

/**
 * Renders the choice of a screen size, with what each size holds of the chosen state. It begins at the preferred size, or
 * at the one that changed when nothing did there, in the first state that has a change. Its styles hide the switch for the pins
 * wherever the chosen size has none.
 */
function renderSizeChoice(states, preferred) {
	const { views } = states[0];
	const texts = views.map(({ size }) => [size, SIZE_NAMES[size]]);
	const notes = views.map(({ size, width, height }, place) => [
		size,
		`<span class="about-size"> · ${width}×${height}${states
			.map(({ views: { [place]: view } }, index) => {
				const count = view.regions.length;

				return `<span class="count count--${index + 1}"> · ${count > 0 ? plural(count, 'change') : 'no change'}</span>`;
			})
			.join('')}</span>`,
	]);
	const chosen = (index) => (states.length > 1 ? `:has(#state-${index + 1}:checked)` : '');
	const rules = states.flatMap((state, index) => [
		...(states.length > 1 ? [`main${chosen(index)} .count:not(.count--${index + 1}){display:none}`] : []),
		...state.views
			.filter((view) => !showsChange(view))
			.map(
				({ size }) =>
					`main${chosen(index)}${views.length > 1 ? `:has([name=size][value=${size}]:checked)` : ''} .pins-toggle{display:none}`,
			),
	]);

	const changed = states
		.map((state) => state.views.filter(showsChange).map(({ size }) => size))
		.find((sizes) => sizes.length > 0) ?? [preferred];

	return {
		sizes:
			views.length === 1
				? renderOnlySize(texts, notes)
				: renderChoices(
						'size',
						'Screen size',
						Object.fromEntries(texts),
						changed.includes(preferred) ? preferred : changed[0],
						Object.fromEntries(notes),
					),
		style: rules.join('\n'),
	};
}

/** Says how the pictures were taken, and how to see the same. */
function describeMaking(pr, states) {
	const sizes = states[0].views.map(({ width, height }) => `${width}×${height}`).join(' and ');
	const all = states.flatMap(({ steps }) => steps);
	const scene = states[0].setup;

	return {
		ran: [
			`Scripts opened ${states.length === 1 ? 'the page' : `the page in ${states.length} states`} twice on each commit in a headless browser, at ${sizes} pixels, and compared the pictures pixel by pixel. The second picture tells a change from what moves by itself.`,
		],
		versions: pr.versions,
		synthetic: [
			...(scene && scene.synthetic !== false ? [`The scene that both commits start from: ${scene.about}`] : []),
			...(all.some(isStored) ? ['The saved data that the page starts from.'] : []),
			...(all.some(isTyped) ? ['The text that is typed in.'] : []),
		],
		commands: [
			...setUp(pr, pr.app),
			...serveCommands(pr.app, pr.served ?? null),
			'',
			...states.map(
				({ title, path }) =>
					`# ${withoutBackticks(title)}: open http://localhost:${PORT}${path}, and follow the steps to this state.`,
			),
		],
	};
}

/**
 * Renders the visual states of a pull request.
 *
 * @param {import('./page/page.mjs').PullRequest & { files: import('../lib/pull-request/github.mjs').ChangedFile[] }} pr The pull request.
 * @param {CapturedState[]} states The states, each with the same sizes.
 * @param {'desktop' | 'mobile'} [preferred] The size to begin at.
 * @returns {string} HTML.
 */
export function renderVisualDiff(pr, states, preferred = 'desktop') {
	const views = states.flatMap((state) => state.views);
	const { errors, failed } = collectLogs(views);
	const chip = (noun, { base, head }) => {
		// What both commits have is not of this pull request, and is told under the pictures.
		if (head === base) {
			return '';
		}

		return renderChip(head > base ? 'worse' : 'better', `${plural(head, noun)}, ${base} before`);
	};
	const { choice, style } = renderStateChoice(states);
	const { sizes, style: sizeStyle } = renderSizeChoice(states, preferred);
	const files = pr.files.filter(({ path }) => ['ui', 'asset'].includes(kindOf(path)));
	const shown = files
		.slice(0, MAX_FILES)
		.map(
			({ path, additions, deletions }) =>
				`<li><code translate="no">${escapeHtml(path)}</code><span class="added">+${additions}</span><span class="removed">−${deletions}</span></li>`,
		);
	const fileList =
		files.length > 0
			? renderSection(
					plural(files.length, 'changed interface file'),
					`<ul class="files">${shown.join('')}${files.length > MAX_FILES ? `<li>${files.length - MAX_FILES} more</li>` : ''}</ul>`,
				)
			: '';

	const tools = `${renderModes('states')}${sizes}<label class="pins-toggle end"><input type="checkbox" id="pins" autocomplete="off" checked><span><span class="wide">Show </span>pins</span></label>`;
	const pictures = states.map((state, index) => renderState(pr, state, index + 1, states.length === 1)).join('');

	return renderPage(pr, {
		kind: 'Visual diff',
		heading: states.length === 1 ? states[0].title : `${states.length} states of the interface, before and after`,
		summary:
			states.length === 1
				? states[0].summary
				: 'Choose a state, and look at its numbered pins, which mark what differs.',
		chips: [chip('console error', errors), chip('failed request', failed)],
		style: [compareStyle(), TABS_STYLE, STYLE, style, sizeStyle].join('\n'),
		body: `${renderSection('The pictures', `${choice}${renderViewer(tools, pictures)}`, { id: RECORDED })}${fileList}`,
		notes: listLimits(states),
		making: describeMaking(pr, states),
	});
}
