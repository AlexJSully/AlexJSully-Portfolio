import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { countPages, openTestBrowser, serve } from '../../test-support/browser.mjs';
import { compareLooks, compareText } from './compare-scenes.mjs';

const NEVER = () => assert.fail('base must not be shown again');

/** What a command printed. */
const printed = (text, status = 0) => ({ kind: 'cli', recording: { status, pieces: [{ at: 0, text }] } });

describe('compareText', () => {
	it('finds no difference in the same output, whatever folder and port it names', async () => {
		const base = printed('serving ~/base/out on http://localhost:4100/\n');
		const head = printed('serving ~/head/out on http://localhost:4200/\n');

		assert.equal(await compareText(base, head, NEVER), null);
	});

	it('names the first line that differs, also when only the exit code does', async () => {
		const base = printed('a\nb\n');

		assert.equal(await compareText(base, printed('a\nB\n'), async () => base), 'line 2 is "B", and was "b"');
		assert.match(
			await compareText(base, printed('a\nb\n', 3), async () => base),
			/is "exit code 3", and was "exit code 0"/,
		);
		assert.equal(
			await compareText({ text: 'a' }, { text: 'a\nb' }, async () => ({ text: 'a' })),
			'line 2 is "b", and was nothing',
		);
	});

	it('does not count a line that changes between two runs of base, but counts another one beside it', async () => {
		const base = printed('3 rows\nin 12.5 ms\n');
		const again = async () => printed('3 rows\nin 13.1 ms\n');

		assert.equal(await compareText(base, printed('3 rows\nin 9 ms\n'), again), null);
		assert.match(await compareText(base, printed('4 rows\nin 9 ms\n'), again), /line 1 is "4 rows"/);
	});

	it('does not count another random id, but counts a word beside it', async () => {
		const made = (id, name) => printed(`{"id":"${id}","name":"${name}"} in ${id.length} ms\n`);
		const base = made('a3f9-bc', 'Sam');
		const again = async () => made('9be2-aa', 'Sam');

		assert.equal(await compareText(base, made('77d0-1f', 'Sam'), again), null);
		assert.match(await compareText(base, made('77d0-1f', 'Kim'), again), /^line 1 is /);
		assert.match(await compareText(base, made('none', 'Sam'), again), /^line 1 is /);
	});
});

describe('compareLooks', () => {
	let browser;
	let server;
	let loads = 0;

	/** Pages by address. The noise has another colour on every load, and the panel stays closed once it was closed. */
	const PAGES = {
		'/base/narrow': '<meta name="viewport" content="width=device-width"><h1>Menu</h1>',
		'/head/narrow':
			'<meta name="viewport" content="width=device-width"><style>@media (max-width:600px){h1{color:red}}</style><h1>Menu</h1>',
		'/base/late': '<button onclick="this.textContent = \'Saved\'">Save</button>',
		'/head/late': '<button onclick="this.textContent = \'Stored\'">Save</button>',
		'/base/look': '<button>Save</button>',
		'/head/look': '<button style="color:red">Save</button><button id="new">Undo</button>',
		'/base/go': '<button>Save</button>',
		'/head/go': '<button id="go">Save</button>',
		'/base/sum': '<button onclick="this.nextSibling.textContent = 10">Add</button><p></p>',
		'/head/sum': '<button style="color:red" onclick="this.nextSibling.textContent = 12">Add</button><p></p>',
		'/base/slow': '<h1>Ready</h1>',
		'/head/slow':
			'<h1>Loading</h1><script>setTimeout(() => { document.querySelector("h1").textContent = "Ready"; }, 1800)</script>',
		'/base/restyled': '<h1>Ready</h1>',
		'/head/restyled':
			'<h1 style="color:red">Loading</h1><script>setTimeout(() => { document.querySelector("h1").textContent = "Ready"; }, 1200)</script>',
		'/base/toast': '<button>Save</button><p></p>',
		'/head/toast':
			'<button onclick="const { nextSibling: p } = this; p.textContent = 10; setTimeout(() => { p.textContent = null; }, 1800)">Save</button><p></p>',
		'/base/panel': `<button onclick="localStorage.setItem('closed', 1)">Close</button>`,
		'/head/panel': `<button onclick="localStorage.setItem('closed', 1)">Close</button>`,
		'/base/after':
			'<p></p><script>document.querySelector("p").textContent = localStorage.closed ?? "Open"</script>',
		'/head/after':
			'<p></p><script>document.querySelector("p").textContent = localStorage.closed ? "Closed" : "Open"</script>',
	};

	before(async () => {
		browser = await openTestBrowser();
		server = await serve((request, response) => {
			loads += 1;
			response.setHeader('content-type', 'text/html');
			response.end(
				`<!doctype html><body style="font:40px sans-serif">${PAGES[request.url] ?? '<h1>Same</h1>'}<div style="width:200px;height:90px;background:hsl(${(loads * 67) % 360} 90% 50%)"></div>`,
			);
		});
	});

	after(async () => {
		await browser?.close();
		await server?.stop();
	});

	const scene = (path, steps = [], more = {}) => ({
		base: { kind: 'page', url: `${server.url}/base/${path}`, steps },
		head: { kind: 'page', url: `${server.url}/head/${path}`, steps },
		...more,
	});
	const click = { action: 'click', selector: 'button' };

	it('leaves no page open when one of them cannot open', async () => {
		const pages = countPages(browser, { failing: 3 });

		try {
			await assert.rejects(compareLooks(browser, [scene('same')]), /no room/);
			assert.equal(pages.open(), 0);
		} finally {
			pages.stop();
		}
	});

	it('finds nothing on a page that only changes by itself', async () => {
		assert.deepEqual(await compareLooks(browser, [scene('same', [{ action: 'hover', selector: 'h1' }])]), [null]);
	});

	it('compares a scene at phone size as a phone shows it', async () => {
		const phone = ({ base, head }) => ({ base: { ...base, size: 'phone' }, head: { ...head, size: 'phone' } });
		const [wide, narrow] = await compareLooks(browser, [scene('narrow'), phone(scene('narrow'))]);

		assert.equal(wide, null);
		assert.ok(narrow);
	});

	it('names the step after which a page first differs, and what differs', async () => {
		assert.deepEqual(await compareLooks(browser, [scene('late', [click])]), [
			{ where: 'after `click button`, at button "Stored"', isRestyled: false, isUnproven: false },
		]);
	});

	it('does not count what one commit still loads when it opens, and counts what a step shows for a moment', async () => {
		const [loading, passing] = await compareLooks(browser, [
			scene('slow', [{ action: 'hover', selector: 'h1' }]),
			scene('toast', [click]),
		]);

		assert.equal(loading, null);
		assert.match(passing.where, /^after `click button`, at /);
	});

	it('plays on after a difference and in a scene it does not compare, for the scenes that follow', async () => {
		const found = await compareLooks(browser, [scene('panel', [click], { compared: false }), scene('after')]);

		assert.deepEqual(found, [
			null,
			{ where: 'when it opens, at p "Closed"', isRestyled: false, isUnproven: false },
		]);
	});

	it('counts a step that base cannot do', async () => {
		assert.deepEqual(await compareLooks(browser, [scene('go', [{ action: 'click', selector: '#go' }])]), [
			{ where: 'after `click #go`, which the base commit cannot do', isRestyled: false, isUnproven: false },
		]);
	});

	it('stores the values of the steps before it opens a page', async () => {
		const found = await compareLooks(browser, [scene('after', [{ action: 'store', value: 'closed=1' }])]);

		assert.equal(found[0].where, 'when it opens, at p "Closed"');
	});

	it('tells a page that only looks different from one with something new to use', async () => {
		const [same, added] = await compareLooks(browser, [
			scene('look', [click]),
			scene('look', [click, { action: 'click', selector: '#new' }]),
		]);

		assert.deepEqual([same.isRestyled, added.isRestyled], [true, false]);
		assert.match(added.where, /^when it opens, at /);
	});

	it('does not take what a page still loads for the effect of its first step', async () => {
		const [found] = await compareLooks(browser, [scene('restyled', [{ action: 'hover', selector: 'h1' }])]);

		assert.match(found.where, /^when it opens, at /);
		assert.equal(found.isRestyled, true);
	});

	it('counts another result of a step on a page that also looks different', async () => {
		const [found] = await compareLooks(browser, [scene('sum', [click])]);

		assert.match(found.where, /^when it opens, at /);
		assert.equal(found.isRestyled, false);
	});

	it('says when head cannot repeat a step before anything differs', async () => {
		const missing = { action: 'click', selector: '#gone' };

		assert.deepEqual(await compareLooks(browser, [scene('same', [missing])]), [
			{
				where: 'head could not repeat its steps after `click #gone`',
				isRestyled: false,
				isUnproven: true,
			},
		]);
	});
});
