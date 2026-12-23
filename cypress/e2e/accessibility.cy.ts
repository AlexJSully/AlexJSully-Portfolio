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

	it('passes the scan with the policy dialog open', () => {
		visitHomeWithoutBanner();
		cy.contains('footer a', 'Privacy').click();

		// The dialog's container fades in, and axe measures contrast against whatever opacity it has reached.
		cy.get('[role="dialog"]').parent().should('have.css', 'opacity', '1');
	});

	it('passes the scan with every project shown', () => {
		visitHomeWithoutBanner();
		cy.contains('button', 'View More Projects').click();

		cy.contains('h2', 'All Projects').should('exist');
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

		cy.get('header').then(([header]) => {
			cy.focused().should(([link]) => {
				expect(link.getBoundingClientRect().top).to.be.at.least(header.getBoundingClientRect().bottom);
			});
		});
	});

	[
		{ height: 256, state: 'at 400% zoom', width: 320 },
		{ customize: true, height: 400, state: 'with its switches open in a short window', width: 640 },
	].forEach(({ customize, height, state, width }) => {
		it(`hides no focused element behind the consent banner ${state}`, () => {
			cy.viewport(width, height);
			setReducedMotion('reduce');
			visitHome();
			if (customize) {
				cy.contains('button', 'Customize').click();
				cy.contains('button', 'Save choices').should('exist');
			}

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
