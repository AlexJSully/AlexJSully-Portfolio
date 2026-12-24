/** Selector of the consent banner. */
const BANNER = 'section[aria-label="Your privacy choices"]';

/** Emulates a visitor's motion preference; an empty value restores the browser's own. */
function setReducedMotion(value: 'reduce' | ''): void {
	cy.then(() =>
		Cypress.automation('remote:debugger:protocol', {
			command: 'Emulation.setEmulatedMedia',
			params: { features: [{ name: 'prefers-reduced-motion', value }] },
		}),
	);
}

/** Opens the home page and waits for hydration, which the stars mark because they render only after mount. */
function visitHome(): void {
	cy.visit('http://localhost:3000');
	cy.get('[data-testid="star"]').should('exist');
}

/** Opens the home page and dismisses the consent banner by refusing every optional service. */
function visitHomeWithoutBanner(): void {
	visitHome();
	cy.contains('button', 'Essential only').click();
}

/** Tells whether an element is out of the window or touched by the consent banner. */
function isObscured(element: HTMLElement, banner: HTMLElement): boolean {
	const { bottom, left, right, top } = element.getBoundingClientRect();
	const cover = banner.getBoundingClientRect();
	const inWindow = top < element.ownerDocument.documentElement.clientHeight && bottom > 0;
	const underBanner = top < cover.bottom && bottom > cover.top && left < cover.right && right > cover.left;

	return !inWindow || underBanner;
}

/** Tells whether the consent banner, the header, and the window's edges hide every part of an element. */
function isEntirelyHidden(element: HTMLElement, banner: HTMLElement): boolean {
	const { bottom, left, right, top } = element.getBoundingClientRect();
	const cover = banner.getBoundingClientRect();
	const { documentElement } = element.ownerDocument;
	const header = documentElement.querySelector('header');
	const shownTop = Math.max(top, header?.getBoundingClientRect().bottom ?? 0);
	const shownBottom = Math.min(bottom, documentElement.clientHeight);
	const underBanner =
		shownTop >= cover.top && shownBottom <= cover.bottom && left >= cover.left && right <= cover.right;

	return shownTop >= shownBottom || underBanner;
}

/** Asserts that an element starts below the fixed header. */
function expectBelowHeader([element]: JQuery<HTMLElement>): void {
	const [header] = element.ownerDocument.getElementsByTagName('header');

	expect(element.getBoundingClientRect().top).to.be.at.least(header.getBoundingClientRect().bottom);
}

/** Opens the banner's switches. */
function openSwitches(): void {
	cy.contains('button', 'Customize').click();
	cy.contains('button', 'Save choices').should('exist');
}

describe('Accessibility', () => {
	afterEach(() => {
		cy.a11yCheck();
		setReducedMotion('');
	});

	it('titles the 404 page and names its link as shown', () => {
		cy.visit('http://localhost:3000/no-such-page', { failOnStatusCode: false });

		cy.title().should('match', /^Page not found \|/);
		cy.contains('a', 'Go back home!').should('be.visible');
	});

	it('keeps a long 404 path inside the window and its heading below the header', () => {
		cy.viewport(375, 667);
		const path = `/${'a'.repeat(60)}-${'long-segment-'.repeat(9)}`;
		cy.visit(`http://localhost:3000${path}`, { failOnStatusCode: false });
		cy.contains('button', 'Essential only').click();

		cy.contains('main span', path).should(([shown]) => {
			const { left, right } = shown.getBoundingClientRect();
			expect(left).to.be.at.least(0);
			expect(right).to.be.at.most(375);
		});
		cy.get('main h1').should(expectBelowHeader);
	});

	it('draws the same focus ring on every kind of link', () => {
		visitHomeWithoutBanner();
		// After a key press, a scripted focus counts as keyboard focus.
		cy.press(Cypress.Keyboard.Keys.TAB);

		[
			'header a[aria-label="Home"]',
			'header a[aria-label="See projects"]',
			'header a[aria-label="See socials"]',
			'a[aria-label="Project: Verily Me"]',
			'a[aria-label="Project name: Verily Me"]',
			'a[aria-label="Employer: Verily"]',
			'footer a[href="/#privacy"]',
		].forEach((selector) => {
			cy.get(selector)
				.first()
				.focus()
				.should('have.css', 'outline', 'rgb(138, 180, 255) solid 2px')
				.and('have.css', 'outline-offset', '2px');
		});

		// A publication's title link covers its whole card, so its ring is drawn around the card instead.
		cy.get('#publications article h3 a')
			.first()
			.focus()
			.should('have.css', 'outline-style', 'none')
			.and(([link]) => {
				const ring = getComputedStyle(link, '::after');
				expect(ring.outlineStyle).to.equal('solid');
				expect(ring.outlineColor).to.equal('rgb(138, 180, 255)');
			});
	});

	it('gives the two contact buttons the same height', () => {
		visitHomeWithoutBanner();

		cy.contains('footer a', 'Email me').then(([email]) => {
			cy.contains('footer a', 'Resume').should(([resume]) => {
				expect(resume.getBoundingClientRect().height).to.equal(email.getBoundingClientRect().height);
			});
		});
	});

	it('gives the button that saves the choices a 44px touch target on a phone', () => {
		cy.viewport(375, 667);
		visitHome();
		openSwitches();

		cy.contains('button', 'Save choices').should(([save]) => {
			expect(save.getBoundingClientRect().height).to.be.at.least(44);
		});
	});

	it('passes the scan with the policy dialog open', () => {
		visitHomeWithoutBanner();
		cy.contains('footer a', 'Privacy').click();

		// The dialog's container fades in, and axe measures contrast against whatever opacity it has reached.
		cy.get('[role="dialog"]').parent().should('have.css', 'opacity', '1');
	});

	it('passes the scan with every project shown', () => {
		visitHomeWithoutBanner();
		cy.contains('button', 'View more projects').click();

		cy.contains('h2', 'All Projects').should('exist');
		// The mark's own file is a single dark shape, which the button's dark fill would hide.
		cy.get('[data-testid="project-scigrade-grid"] a svg path')
			.first()
			.should('have.css', 'fill', 'rgb(255, 255, 255)');
	});

	it('keeps a focused link clear of the fixed header', () => {
		setReducedMotion('reduce');
		visitHomeWithoutBanner();

		// At the top of the viewport, the header covers the link without the browser counting it as out of view.
		cy.get('#publications article h3 a')
			.first()
			.then(($link) => {
				$link[0].ownerDocument.defaultView?.scrollBy(0, $link[0].getBoundingClientRect().top);
			})
			.focus();

		cy.focused().should(expectBelowHeader);
	});

	it('hides no focused element behind the consent banner at 400% zoom', () => {
		// A 1280 by 1024 window zoomed to 400%.
		cy.viewport(320, 256);
		setReducedMotion('reduce');
		visitHome();

		cy.get(BANNER).then(([banner]) => {
			cy.get('main a:visible, main button:visible, footer a, footer button').should(($controls) => {
				const hidden = $controls.toArray().filter((control) => {
					control.focus();

					return isObscured(control, banner);
				});

				expect($controls).to.have.length.above(0);
				expect(hidden.map((control) => control.textContent)).to.deep.equal([]);
			});
		});
	});

	[
		{ height: 400, page: '/', width: 640 },
		{ height: 660, page: '/no-such-page', width: 1000 },
		{ height: 844, page: '/no-such-page', width: 390 },
	].forEach(({ height, page, width }) => {
		it(`shows part of every focused element beside the open switches on ${page} at ${width}x${height}`, () => {
			cy.viewport(width, height);
			setReducedMotion('reduce');
			cy.visit(`http://localhost:3000${page}`, { failOnStatusCode: false });
			cy.get('[data-testid="star"]').should('exist');
			openSwitches();

			cy.get(BANNER).then(([banner]) => {
				cy.get('main a:visible, main button:visible, footer a').each(($control) => {
					cy.wrap($control, { log: false })
						.focus()
						.should(([control]) => {
							const name = control.getAttribute('aria-label') ?? control.textContent;
							expect(isEntirelyHidden(control, banner), `${name} entirely hidden`).to.equal(false);
						});
				});
			});
		});
	});

	it('keeps a focused footer link clear of the consent banner when the window is resized', () => {
		// The banner starts in the page, and is fixed over it once the window is taller.
		cy.viewport(640, 340);
		setReducedMotion('reduce');
		visitHome();
		cy.contains('footer a', 'Cookie settings').focus();

		cy.viewport(640, 400);

		cy.get(BANNER).should('have.css', 'position', 'fixed');
		cy.get(BANNER).then(([banner]) => {
			cy.focused().should(([link]) => {
				expect(isObscured(link, banner), 'obscured').to.equal(false);
			});
		});
	});

	it('keeps a focused link clear of the consent banner when its switches load', () => {
		cy.viewport(640, 400);
		setReducedMotion('reduce');
		visitHome();

		// Holds back the switches' script, so the link takes focus before they make the banner taller.
		cy.intercept('/_next/static/chunks/**', (request) => {
			request.on('response', (response) => {
				response.setDelay(1000);
			});
		});
		cy.contains('button', 'Customize').click();
		cy.get(BANNER).should('have.focus');
		cy.contains('[role="status"]', 'Loading choices…').should('be.visible');
		cy.contains('button', 'Save choices').should('not.exist');
		cy.get('main a[aria-label^="Project name: "]').first().focus();
		cy.contains('button', 'Save choices').should('exist');

		cy.get(BANNER).then(([banner]) => {
			cy.focused().should(([link]) => {
				expect(link.getAttribute('aria-label')).to.match(/^Project name: /);
				expect(isObscured(link, banner), 'obscured').to.equal(false);
			});
		});
	});

	it('shows the heading a navbar link goes to while the switches are open', () => {
		cy.viewport(1000, 800);
		setReducedMotion('reduce');
		visitHome();
		openSwitches();

		cy.get('a[aria-label="See publications"]').focus();
		cy.press(Cypress.Keyboard.Keys.ENTER);

		cy.focused().should('have.id', 'publications');
		cy.get(BANNER).then(([banner]) => {
			cy.get('#publications h2').should(([heading]) => {
				expect(isObscured(heading, banner), 'obscured').to.equal(false);
			});
		});
	});

	[
		{ height: 844, width: 390 },
		// A 1280 by 800 window zoomed to 200%.
		{ height: 400, width: 640 },
		{ height: 1024, width: 768 },
	].forEach(({ height, width }) => {
		it(`shows every focused footer link beside the consent banner at ${width}x${height}`, () => {
			cy.viewport(width, height);
			setReducedMotion('reduce');
			visitHome();

			cy.get(BANNER).then(([banner]) => {
				cy.get('footer a').each(($link) => {
					cy.wrap($link)
						.focus()
						.should(([link]) => {
							expect(isObscured(link, banner), 'obscured').to.equal(false);
						});
				});
			});

			// The banner has moved for the last link, and still takes a click where it now is.
			cy.contains('button', 'Essential only').click();
			cy.get(BANNER).should('not.exist');
		});
	});

	[
		{ height: 660, width: 1000 },
		{ height: 844, width: 390 },
		{ height: 400, width: 640 },
	].forEach(({ height, width }) => {
		it(`adds no space to the page for the consent banner at ${width}x${height}`, () => {
			cy.viewport(width, height);
			visitHome();
			// Set once the banner has been measured.
			cy.get('html').should('not.have.css', 'scroll-padding-bottom', 'auto');

			cy.document().then(({ documentElement }) => {
				const heightWithBanner = documentElement.scrollHeight;
				cy.contains('button', 'Essential only').click();
				cy.get(BANNER).should('not.exist');

				cy.then(() => expect(heightWithBanner).to.equal(documentElement.scrollHeight));
			});
		});
	});

	it('keeps the keyboard out of a project video, where Escape would not reach the page', () => {
		cy.intercept('https://www.youtube-nocookie.com/**', {
			body: '<!doctype html><html lang="en"><title>Video</title><button>Play</button></html>',
			headers: { 'content-type': 'text/html' },
		});
		// Embedded videos only.
		cy.setCookie('cookie-consent', `v2.a0.m1.o0.l0.t${Math.floor(Date.now() / 1000)}`);
		visitHome();

		cy.get('a[aria-label="Project: Verily Me"]').focus();
		cy.get('iframe[aria-label="YouTube video for Verily Me"]').should('be.visible');
		cy.press(Cypress.Keyboard.Keys.TAB);

		cy.focused().should('have.attr', 'aria-label', 'Project name: Verily Me').type('{esc}');
		cy.get('iframe').should('not.exist');
	});

	it('shows where focus went after a navbar link', () => {
		visitHomeWithoutBanner();

		[
			{ id: 'projects-grid', link: 'See projects' },
			{ id: 'publications', link: 'See publications' },
			{ id: 'socials', link: 'See socials' },
		].forEach(({ id, link }) => {
			cy.get(`a[aria-label="${link}"]`).focus();
			cy.press(Cypress.Keyboard.Keys.ENTER);
			cy.focused().should('have.id', id).and('have.css', 'outline-style', 'solid');
		});
	});

	it('moves nothing on its own for a visitor who prefers reduced motion', () => {
		setReducedMotion('reduce');
		visitHome();

		cy.document().should((doc) => {
			expect(doc.getAnimations()).to.have.length(0);
		});
		cy.get('html').should('have.css', 'scroll-behavior', 'auto');
	});
});
