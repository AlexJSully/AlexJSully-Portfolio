import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { pageProblems } from '../lib/core/text/guard.mjs';
import { mountAsGitHub, openTestBrowser } from '../test-support/browser.mjs';
import { assertClear } from '../test-support/contrast.mjs';
import { PULL } from '../test-support/pull-request.mjs';
import { renderVisualDiff } from './visual-diff.mjs';

const PR = {
	...PULL,
	files: [
		{ path: 'src/a.css', additions: 2, deletions: 1 },
		{ path: 'src/a.ts', additions: 2, deletions: 1 },
	],
};

const IMAGE = 'data:image/webp;base64,AAAA';

/** Builds one captured size, with overrides for the head page. */
function view(size, head = {}, rest = {}) {
	const quiet = { log: { console: [], requests: [], blocked: [] }, steps: [], emails: 0 };

	return {
		size,
		width: 1000,
		height: 500,
		base: IMAGE,
		head: IMAGE,
		regions: [{ x: 100, y: 50, width: 200, height: 100, pixels: 1 }],
		names: ['button "Send"'],
		unstable: 0,
		sides: { base: quiet, head: { ...quiet, ...head } },
		...rest,
	};
}

/** Builds a captured state. */
const state = (views, rest = {}) => ({
	title: 'Contact form',
	summary: 'The button turns green.',
	steps: [],
	views,
	...rest,
});

describe('renderVisualDiff', () => {
	it('can be published, and names the changed element at its place', () => {
		const html = renderVisualDiff(PR, [state([view('desktop'), view('mobile')])]);

		assert.deepEqual(pageProblems(html), []);
		assert.match(html, /style="left:20%;top:10%" data-tip="button &quot;Send&quot;"/);
		assert.match(html, /<p>The button turns green\.<\/p>/);
		assert.match(html, /<details class="fold"><summary>Size of each change<\/summary>.*1 changed pixel in 200×100/);
		assert.ok(html.includes('src/a.css') && !html.includes('src/a.ts'));
	});

	it('names the state in its heading, and says how many there are when there are more', () => {
		const one = renderVisualDiff(PR, [state([view('desktop')])]);
		const two = renderVisualDiff(PR, [state([view('desktop')]), state([view('desktop')], { title: 'Menu' })]);

		assert.match(one, /<h1>Contact form<\/h1>/);
		assert.doesNotMatch(one, /<h2[^>]*>Contact form/);
		assert.match(two, /<h1>2 states of the interface, before and after<\/h1>/);
	});

	it('counts the changes of a state as its sizes do', () => {
		const none = { regions: [], names: [] };
		const countOf = (...views) =>
			/<\/label>.*Menu<span class="muted">([^<]*)</.exec(
				renderVisualDiff(PR, [state(views), state(views, { title: 'Menu' })]),
			)[1];

		assert.equal(countOf(view('desktop'), view('mobile')), '1 change');
		assert.equal(countOf(view('desktop', {}, none), view('mobile')), '1 change on Phone');
		assert.equal(countOf(view('desktop', {}, none), view('mobile', {}, none)), 'no change');
	});

	it('puts several states on one page with a choice between them, and embeds each picture once', () => {
		const html = renderVisualDiff(PR, [
			state([view('desktop')]),
			state([view('desktop')], { title: 'Menu <open>' }),
		]);

		assert.match(html, /id="state-1" autocomplete="off" checked>Contact form</);
		assert.match(html, /id="state-2" autocomplete="off">Menu &lt;open&gt;</);
		assert.match(html, /main:has\(#state-2:checked\) \.state:not\(\.state--2\)\{display:none\}/);
		assert.equal(html.match(/<img draggable="false" /g).length, 4);
		assert.equal(html.match(/<img /g).length, 4);
	});

	it('begins at the size that changed when only a later state has a change', () => {
		const none = { regions: [], names: [] };
		const still = state([view('desktop', {}, none), view('mobile', {}, none)]);
		const changed = state([view('desktop', {}, none), view('mobile')], { title: 'Menu' });
		const chosen = (...states) => /name="size" value="(\w+)"[^>]* checked/.exec(renderVisualDiff(PR, states))[1];

		assert.equal(chosen(changed), 'mobile');
		assert.equal(chosen(still, changed), 'mobile');
	});

	it('shows a name in the title of a state as code', () => {
		const states = [state([view('desktop')], { title: 'The `Menu`' }), state([view('desktop')])];

		assert.doesNotMatch(renderVisualDiff(PR, states), /`Menu`/);
		assert.doesNotMatch(renderVisualDiff(PR, states.slice(0, 1)), /<h1>[^<]*`/);
	});

	it('says where a picture is left out, how much changed there, and opens at one that is shown', () => {
		const leftOut = { base: null, head: null };
		const html = renderVisualDiff(PR, [
			state([view('desktop'), view('mobile', {}, leftOut)]),
			state([view('desktop', {}, { ...leftOut, regions: [], names: [] }), view('mobile')], { title: 'Menu' }),
		]);

		assert.deepEqual(pageProblems(html), []);
		assert.equal(html.match(/<img draggable="false" /g).length, 4);
		assert.match(
			html,
			/size--mobile"><div class="row unchanged"><p class="muted">1 change on Phone\. Its pictures are left out, because GitHub takes no larger page\.<\/p><button[^>]*>Show Desktop, with 1 change<\/button>/,
		);
		assert.match(html, /<p class="muted">Nothing changed on Desktop\.<\/p><button[^>]*>Show Phone, with 1 change</);
		assert.match(html, /name="size" value="desktop"[^>]* checked/);
		assert.match(
			html,
			/<li>In &quot;Contact form&quot;: The pictures on Phone are left out, because GitHub takes no larger page\.<\/li>/,
		);
		assert.match(
			html,
			/:has\(#state-1:checked\):has\(\[name=size\]\[value=mobile\]:checked\) \.pins-toggle\{display:none\}/,
		);
	});

	it('offers no choice when there is one state', () => {
		assert.ok(!renderVisualDiff(PR, [state([view('desktop')])]).includes('id="state-1"'));
	});

	it('outlines no region that is most of the screen, and keeps its pin whole', () => {
		const regions = [{ x: 0, y: 0, width: 1000, height: 400, pixels: 9 }];
		const html = renderVisualDiff(PR, [state([view('desktop', {}, { regions, names: ['page'] })])]);
		const named = renderVisualDiff(PR, [state([view('desktop', {}, { regions, names: ['div "Results"'] })])]);

		assert.match(html, /style="left:4%;top:4%" data-tip="Most of the screen"/);
		assert.match(named, /style="left:4%;top:4%" data-tip="div &quot;Results&quot;"/);
		assert.ok(!html.includes('class="region"') && !named.includes('class="region"'));
	});

	it('outlines no region that its pin covers', () => {
		const outlines = (width) => {
			const regions = [{ x: 300, y: 200, width, height: 10, pixels: 9 }];

			return renderVisualDiff(PR, [state([view('desktop', {}, { regions, names: ['a'] })])]).includes(
				'class="region"',
			);
		};

		assert.deepEqual([20, 200].map(outlines), [false, true]);
	});

	it('says which state started from synthetic data', () => {
		const steps = [{ action: 'store', value: 'game=<1>' }];
		const html = renderVisualDiff(PR, [state([view('desktop')], { steps }), state([view('desktop')])]);

		assert.equal(html.match(/synthetic saved data \(<code translate="no">game<\/code>\)/g).length, 1);
	});

	it('tells changes with the same name apart by where they are', () => {
		const regions = [
			{ x: 10, y: 10, width: 50, height: 50, pixels: 9 },
			{ x: 900, y: 400, width: 50, height: 50, pixels: 8 },
		];
		const names = ['Beside the depot', 'Beside the depot'];
		const html = renderVisualDiff(PR, [state([view('desktop', {}, { regions, names })])]);

		assert.match(html, /data-tip="Beside the depot, top left"/);
		assert.match(html, /data-tip="Beside the depot, bottom right"/);
	});

	it('says what both commits start from', () => {
		const html = renderVisualDiff(PR, [
			state([view('desktop')], { setup: { about: 'the same city of two houses' } }),
		]);

		assert.match(html, /the same city of two houses/);
	});

	it('says what differs in the words for the picture after, and in the name of the list of pins', () => {
		const none = { regions: [], names: [] };
		const summary = 'The `Send` button turns green [^green].';
		const html = renderVisualDiff(PR, [state([view('desktop'), view('mobile', {}, none)], { summary })]);

		assert.match(html, /alt="Contact form on desktop, before"/);
		assert.match(html, /alt="Contact form on desktop, after\. What differs: The Send button turns green\."/);
		assert.match(html, /alt="Contact form on mobile, after"/);
		assert.match(html, /<ol class="pin-list" aria-label="Pins: The Send button turns green\.">/);
	});

	it('lists a change by the words on screen, and names its element after them', () => {
		const rowOf = (name) => {
			const html = renderVisualDiff(PR, [state([view('desktop', {}, { names: [name] })])]);

			return /<i>1<\/i>(.*?)<\/button>/.exec(html)[1];
		};

		assert.equal(rowOf('button#menu "Open"'), '&quot;Open&quot; <code class="muted">button#menu</code>');
		assert.equal(
			rowOf('button "6 left" → button "5 left"'),
			'&quot;6 left&quot; → &quot;5 left&quot; <code class="muted">button</code>',
		);
		assert.equal(rowOf('canvas#noise'), 'canvas#noise');
	});

	it('says to compare in Split when the steps leave the view at different places', () => {
		const apart = [
			{ name: 'the depot', away: 40 },
			{ name: 'the home', away: 160 },
		];
		const html = renderVisualDiff(PR, [state([{ ...view('desktop'), apart, isBeyondShift: true }])]);

		assert.match(
			html,
			/the home is 160 pixels away from where it is on the other\. Compare them in Split\..*The pins mark what else is different/,
		);
	});

	it('names a console error that is new or gone at the top, and one that both commits have under the pictures', () => {
		const log = { console: [{ level: 'error', text: 'boom', location: '' }], requests: [], blocked: [] };
		const same = view('desktop', { log });

		same.sides.base = same.sides.head;
		assert.match(
			renderVisualDiff(PR, [state([view('desktop', { log })])]),
			/chip--worse"><span class="sign" aria-hidden="true">✗<\/span>1 console error, 0 before/,
		);
		assert.doesNotMatch(renderVisualDiff(PR, [state([same])]), /class="chip[^>]*>1 console error/);
		assert.match(renderVisualDiff(PR, [state([same])]), /<\/div><\/div>.*Console and network: 1 console error/s);

		const fixed = view('desktop');

		fixed.sides.base = { ...fixed.sides.base, log };
		assert.match(
			renderVisualDiff(PR, [state([fixed])]),
			/chip--better"><span class="sign" aria-hidden="true">✓<\/span>0 console errors, 1 before/,
		);
	});

	it('lists failed requests first, and says when the list is cut', () => {
		const requests = Array.from({ length: 30 }, (_, index) => ({
			method: 'GET',
			path: `/${index}`,
			status: index === 29 ? 0 : 200,
			ok: index !== 29,
		}));
		const html = renderVisualDiff(PR, [state([view('desktop', { log: { console: [], requests, blocked: [] } })])]);

		assert.match(
			html,
			/first 25 of 30<\/caption>.*?<tbody><tr><td>head<\/td><td>desktop<\/td><td>GET<\/td><td>\/29<\/td><td>no answer/,
		);
	});

	it('lists the steps of every size', () => {
		const steps = [{ action: 'click', selector: '#menu', on: 'mobile' }];
		const html = renderVisualDiff(PR, [state([view('desktop'), view('mobile')], { steps })]);

		assert.match(html, /<li>Open the page<\/li><li>Tap <code translate="no">#menu<\/code> \(phone only\)<\/li>/);
	});

	it('says under the pins how many of the changes have one, only where some have none', () => {
		const regions = Array.from({ length: 30 }, (_, index) => ({
			x: index * 30,
			y: 0,
			width: 20,
			height: 20,
			pixels: 9,
		}));
		const many = view('desktop', {}, { regions, names: regions.map(() => 'button') });
		const html = renderVisualDiff(PR, [state([many])]);
		const pinned = html.match(/class="pin"/g).length;

		assert.ok(pinned < 30);
		assert.ok(html.includes(`<p class="muted">Pins mark the ${pinned} largest of 30 changes.</p>`));
		assert.doesNotMatch(renderVisualDiff(PR, [state([view('desktop')])]), /Pins mark/);
	});

	it('names the states of a limit once, and one limit for both commits', () => {
		const log = { console: [], requests: [], blocked: [] };
		const missing = (title) => {
			const captured = view('desktop', { log });

			for (const side of Object.values(captured.sides)) {
				side.status = 404;
			}

			return state([captured], { title });
		};
		const html = renderVisualDiff(PR, [missing('Long path'), missing('Banner'), state([view('desktop')])]);

		assert.equal(html.match(/answered with status 404/g).length, 1);
		assert.match(
			html,
			/<li>In (?:"|&quot;)Long path(?:"|&quot;) and (?:"|&quot;)Banner(?:"|&quot;): The page answered with status 404 on both commits, and their screenshots show that\.<\/li>/,
		);
	});

	it('says what the pictures leave out', () => {
		const log = { console: [], requests: [], blocked: ['fonts.test', 'fonts.test'] };
		const captured = view('desktop', { log, emails: 2 }, { unstable: 3 });

		captured.sides.base = { ...captured.sides.base, steps: [{ title: 'click #new', status: 'failed' }] };

		const html = renderVisualDiff(PR, [state([captured])]);

		assert.match(html, /missing: fonts\.test\./);
		assert.match(html, /Email addresses are covered/);
		assert.match(html, /change by themselves/);
		assert.match(html, /<li>The base commit could not do <code translate="no">click #new<\/code>/);
	});
});

describe('the ways to compare the states', () => {
	it('start with the curtain, also where the commits show the view at different places', () => {
		const apart = [{ name: 'the home', away: 160 }];

		for (const captured of [view('desktop'), { ...view('desktop'), apart }]) {
			const html = renderVisualDiff(PR, [state([captured])]);
			const ways = [...html.matchAll(/name="mode-states" value="(\w+)" autocomplete="off"( checked)?/g)];

			assert.deepEqual(
				ways.map(([, way, isChosen]) => [way, Boolean(isChosen)]),
				[
					['curtain', true],
					['split', false],
					['onion', false],
				],
			);
		}
	});
});

describe('the pins of a page', () => {
	const unchanged = { regions: [], names: [] };
	let browser;
	let page;

	before(async () => {
		browser = await openTestBrowser();
		page = await browser.newPage();
	});

	after(() => browser?.close());

	const pins = () => page.locator('.pin:visible').count();
	const toggle = () => page.getByLabel('Show pins');
	const size = (name) => page.locator(`label:has([name=size][value=${name}])`);

	it('opens at the size that changed, and offers to hide pins only where there are some', async () => {
		await mountAsGitHub(page, renderVisualDiff(PR, [state([view('desktop', {}, unchanged), view('mobile')])]));

		assert.equal(await pins(), 1);
		assert.match(await size('mobile').innerText(), /^Phone · 1000×500 · 1 change$/);
		assert.match(await size('desktop').innerText(), /^Desktop · 1000×500 · no change$/);

		await toggle().uncheck();
		assert.equal(await pins(), 0);
		await toggle().check();

		await size('desktop').click();
		assert.equal(await toggle().isVisible(), false);
		await page.getByRole('button', { name: 'Show Phone, with 1 change' }).click();
		assert.equal(await pins(), 1);
	});

	it('says which pin is picked, on the picture and in the list alike', async () => {
		await mountAsGitHub(page, renderVisualDiff(PR, [state([view('desktop')])]));

		const pressed = () =>
			page
				.locator('[data-pin]')
				.evaluateAll((parts) => parts.map((part) => [part.tagName, part.getAttribute('aria-pressed')]));
		const both = (value) => [
			['SPAN', null],
			['BUTTON', value],
			['BUTTON', value],
		];

		assert.deepEqual(await pressed(), both('false'));
		await page.locator('.pin').click();
		assert.deepEqual(await pressed(), both('true'));
		await page.locator('.pin-list button').click();
		assert.deepEqual(await pressed(), both('false'));
	});

	it('opens at the preferred size when something changed there, else at the other', async () => {
		const shownAt = async (views, preferred) => {
			await mountAsGitHub(page, renderVisualDiff(PR, [state(views)], preferred));

			return page.locator('[name=size]:checked').getAttribute('value');
		};
		const both = [view('desktop'), view('mobile')];

		assert.equal(await shownAt(both, 'mobile'), 'mobile');
		assert.equal(await shownAt(both, 'desktop'), 'desktop');
		assert.equal(await shownAt([view('desktop'), view('mobile', {}, unchanged)], 'mobile'), 'desktop');
	});

	it('fits all of its controls on the screen of a phone', async () => {
		const narrow = await browser.newPage({ viewport: { width: 390, height: 844 } });

		await mountAsGitHub(narrow, renderVisualDiff(PR, [state([view('desktop'), view('mobile')])]));

		const spare = await narrow.locator('.tools').evaluate((bar) => bar.clientWidth - bar.scrollWidth);

		await narrow.close();
		assert.equal(spare, 0);
	});

	it('shows a phone alone, without a choice of sizes', async () => {
		await mountAsGitHub(page, renderVisualDiff(PR, [state([view('mobile')])], 'mobile'));

		assert.equal(await page.locator('[name=size]').count(), 0);
		assert.equal(await page.locator('.only-size').innerText(), 'Phone · 1000×500 · 1 change');
		assert.equal(await pins(), 1);
		assert.equal(await toggle().isVisible(), true);
	});

	it('keeps the controls in view beside the end of a tall picture', async () => {
		await page.setViewportSize({ width: 900, height: 500 });
		await mountAsGitHub(
			page,
			renderVisualDiff(PR, [state([view('desktop', {}, { height: 2000 }), view('mobile')])]),
		);
		await page.locator('.size--desktop .compare').evaluate((element) => element.scrollIntoView({ block: 'end' }));

		const { y } = await page.locator('.tools').boundingBox();

		assert.ok(y >= 0 && y < 2, `the controls are at ${y}`);
		await toggle().uncheck();
		assert.equal(await pins(), 0);
	});

	it('says what each size holds of the chosen state', async () => {
		const states = [
			state([view('desktop'), view('mobile', {}, unchanged)]),
			state([view('desktop', {}, unchanged), view('mobile')], { title: 'Menu' }),
		];

		await mountAsGitHub(page, renderVisualDiff(PR, states));
		assert.match(await size('desktop').innerText(), /1 change$/);
		assert.equal(await toggle().isVisible(), true);

		await page.locator('label:has(#state-2)').click();
		assert.match(await size('desktop').innerText(), /no change$/);
		assert.equal(await toggle().isVisible(), false);
	});
});

describe('what stands on the page', () => {
	it('can be seen by everyone, in both themes, in any look, and in every state of its controls', () =>
		assertClear(
			renderVisualDiff(PR, [
				state([
					view(
						'desktop',
						{},
						{
							regions: [
								{ x: 300, y: 200, width: 200, height: 100, pixels: 90 },
								{ x: 10, y: 10, width: 20, height: 10, pixels: 9 },
							],
							names: ['div "Results"', 'button "Send"'],
						},
					),
					view('mobile'),
				]),
				state([view('desktop'), view('mobile')], { title: 'Menu' }),
			]),
		));
});
