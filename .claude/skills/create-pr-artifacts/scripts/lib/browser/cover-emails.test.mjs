import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { openTestBrowser } from '../../test-support/browser.mjs';
import { openPage } from './browser.mjs';
import { coverEmails } from './cover-emails.mjs';

const ADDRESS = 'jo@company.io';

/** Opens a page with some content, covers it, and passes it to `check`. */
async function withPage(browser, html, check) {
	const { page, close } = await openPage(browser, { viewport: { width: 400, height: 300 } });

	try {
		await page.setContent(html);
		const { emails, personal } = await coverEmails(page);

		await check(page, emails, personal);
	} finally {
		await close();
	}
}

/** Resolves once the page has drawn two frames. */
const drawn = (page) =>
	page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

/** Returns whether the characters of a field show as dots. */
const isHidden = (page, selector) =>
	page.locator(selector).evaluate((field) => getComputedStyle(field).webkitTextSecurity === 'disc');

describe('coverEmails', () => {
	let browser;

	before(async () => {
		browser = await openTestBrowser();
	});

	after(() => browser.close());

	it('covers text, now and later, and counts it', () =>
		withPage(browser, `<p>Write to ${ADDRESS}</p>`, async (page, count) => {
			assert.equal(await page.textContent('p'), `Write to ${'•'.repeat(ADDRESS.length)}`);
			await page.evaluate((address) => document.body.append(address), ADDRESS);
			await drawn(page);
			assert.ok(!(await page.textContent('body')).includes('@'));
			assert.equal(count(), 2);
		}));

	it('covers all of an address with letters beyond ASCII, or with a mark in front', () =>
		withPage(browser, `<p>josé@company.io _jo@company.io jo@münchen.de</p>`, async (page) => {
			assert.match(await page.textContent('p'), /^•+ •+ •+$/);
		}));

	it('covers an address as a web address writes it', () =>
		withPage(browser, '<p>/unsubscribe?to=jo%40company.io</p>', async (page, count) => {
			await drawn(page);
			assert.doesNotMatch(await page.textContent('p'), /jo|company/);
			assert.equal(count(), 1);
		}));

	it('covers what a field holds without changing it, and its placeholder', () =>
		withPage(
			browser,
			`<input id="a" value="${ADDRESS}"><input id="b" placeholder="${ADDRESS}"><textarea></textarea>`,
			async (page) => {
				assert.equal(await isHidden(page, '#a'), true);
				assert.equal(await page.inputValue('#a'), ADDRESS);
				assert.ok(!(await page.getAttribute('#b', 'placeholder')).includes('@'));
				assert.equal(await isHidden(page, 'textarea'), false);
				await page.evaluate((address) => {
					document.querySelector('textarea').value = address;
				}, ADDRESS);
				await drawn(page);
				assert.equal(await isHidden(page, 'textarea'), true);
				await page.fill('textarea', 'none');
				await drawn(page);
				assert.equal(await isHidden(page, 'textarea'), false);
			},
		));

	for (const [what, html] of [
		['inline elements', '<p id="x">Ask <span>ada</span>@<b>company</b>.io now</p>'],
		['a name whose end alone reads as an address', '<p id="x">Ask <b>ada.</b>lovelace@company.io now</p>'],
		[
			'items of a row',
			'<div id="x" style="display:flex">\n<i>Ask </i>\n<span>ada</span>\n<span>@company.io</span>\n<i> now</i></div>',
		],
	]) {
		it(`covers an address split over ${what}`, () =>
			withPage(browser, html, async (page) => {
				const text = await page.textContent('#x');

				assert.match(text.replace(/\s+/g, ' '), /^ ?Ask [• ]+ now ?$/);
			}));
	}

	it('leaves a label beside an address, and text of separate blocks, as they are', () =>
		withPage(
			browser,
			`<div id="x" style="display:flex"><b>Email</b><span>${ADDRESS}</span></div><p>ada</p><p>@company.io</p>`,
			async (page) => {
				assert.equal(await page.textContent('#x b'), 'Email');
				assert.equal(await page.textContent('p'), 'ada');
			},
		));

	it('covers an address that a later change completes', () =>
		withPage(browser, '<p><span>ada</span><i></i></p>', async (page) => {
			await page.evaluate(() => document.querySelector('i').append('@company.io'));
			await drawn(page);
			assert.match(await page.textContent('p'), /^•+$/);
		}));

	it('covers a shadow tree attached after its element was seen, open or closed', () =>
		withPage(browser, '<section></section><article></article>', async (page) => {
			const shown = await page.evaluate(async (address) => {
				const roots = [
					document.querySelector('section').attachShadow({ mode: 'open' }),
					document.querySelector('article').attachShadow({ mode: 'closed' }),
				];

				roots.forEach((root) => (root.innerHTML = `<i>${address}</i>`));
				await new Promise((done) => setTimeout(done, 50));

				return roots.map((root) => root.textContent);
			}, ADDRESS);

			assert.ok(!shown.join('').includes('@'), shown.join());
		}));

	it('covers frames, shadow trees, and the next page', () =>
		withPage(
			browser,
			`<iframe srcdoc="<p>${ADDRESS}</p>"></iframe><div><template shadowrootmode="open"><b>x</b></template></div>`,
			async (page) => {
				await page.evaluate((address) => {
					const host = document.createElement('section');

					host.attachShadow({ mode: 'open' }).innerHTML = `<i>${address}</i>`;
					document.body.append(host);
				}, ADDRESS);
				await drawn(page);
				assert.ok(!(await page.frames()[1].textContent('p')).includes('@'));
				assert.ok(!(await page.locator('section i').textContent()).includes('@'));

				await page.goto(`data:text/html,<p>${ADDRESS}</p>`);
				assert.ok(!(await page.textContent('p')).includes('@'));
			},
		));

	it('finds what can be about a real person in text and fields, now and later, and does not cover it', () =>
		withPage(
			browser,
			'<p>Call <b>(555)</b> <i>234-5678</i></p><input value="219-09-9999"><p id="late">no</p>',
			async (page, emails, personal) => {
				await page.evaluate(() => {
					document.querySelector('#late').firstChild.data = 'from 8.8.8.8';
				});
				await drawn(page);
				assert.deepEqual(
					personal().toSorted((one, other) => (one.value < other.value ? -1 : 1)),
					[
						{ kind: 'a phone number', value: '(555) 234-5678' },
						{ kind: 'a national identity number', value: '219-09-9999' },
						{ kind: 'a public network address', value: '8.8.8.8' },
					],
				);
				assert.equal(emails(), 0);
				assert.match(await page.textContent('p'), /234-5678/);
			},
		));

	it('takes the figures of a row for separate ones, and finds a number that is split over them', () => {
		const row = (...items) => `<div style="display:flex">${items.map((item) => `<b>${item}</b>`).join('')}</div>`;

		return withPage(
			browser,
			row('4.8', '3.9', '4.2') + row('(555)', '234-5678'),
			async (page, emails, personal) => {
				await drawn(page);
				assert.deepEqual(personal(), [{ kind: 'a phone number', value: '(555) 234-5678' }]);
			},
		);
	});

	it('takes no part of a synthetic number for a real one while it is typed', () =>
		withPage(browser, '<input id="a"><input id="b">', async (page, emails, personal) => {
			await page.locator('#a').pressSequentially('+1 416 555 0134', { delay: 40 });
			await drawn(page);
			assert.deepEqual(personal(), []);
			await page.locator('#b').pressSequentially('555-234-5678', { delay: 40 });
			await drawn(page);
			assert.deepEqual(personal(), [{ kind: 'a phone number', value: '555-234-5678' }]);
		}));

	it('finds a number that a change completes on a page that is one row', () =>
		withPage(
			browser,
			`<body style="display:flex"><main>${'word '.repeat(100)}</main><p>Call <b>(555)</b> <i></i></p></body>`,
			async (page, emails, personal) => {
				await page.evaluate(() => document.querySelector('i').append('234-5678'));
				await drawn(page);
				assert.deepEqual(personal(), [{ kind: 'a phone number', value: '(555) 234-5678' }]);
			},
		));

	it('finds nothing in synthetic data', () =>
		withPage(browser, '<p>Robin Example, 555-0100, 2026-12-30, 192.0.2.4</p>', async (page, emails, personal) => {
			await drawn(page);
			assert.deepEqual(personal(), []);
		}));
});
