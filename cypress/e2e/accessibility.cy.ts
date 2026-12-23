/** Name of the media feature that carries a visitor's motion preference. */
const REDUCED_MOTION = 'prefers-reduced-motion';

/** Emulates a visitor's motion preference; an empty value restores the browser's own. */
function setReducedMotion(value: 'reduce' | ''): void {
	cy.then(() =>
		Cypress.automation('remote:debugger:protocol', {
			command: 'Emulation.setEmulatedMedia',
			params: { features: [{ name: REDUCED_MOTION, value }] },
		}),
	);
}

/** Opens the home page and waits for hydration, which the stars mark because they render only after mount. */
function visitHome(): void {
	cy.visit('http://localhost:3000');
	cy.get('[data-testid="star"]').should('exist');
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
		visitHome();
		cy.contains('button', 'Essential only').click();
		cy.contains('footer a', 'Privacy').click();

		// The dialog's container fades in, and axe measures contrast against whatever opacity it has reached.
		cy.get('[role="dialog"]').parent().should('have.css', 'opacity', '1');
	});

	it('passes the scan with every project shown', () => {
		visitHome();
		cy.contains('button', 'Essential only').click();
		cy.contains('button', 'View More Projects').click();

		cy.contains('h2', 'All Projects').should('exist');
	});

	it('keeps a focused link clear of the fixed header', () => {
		setReducedMotion('reduce');
		visitHome();
		cy.contains('button', 'Essential only').click();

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
		{ height: 844, screen: 'on a phone', width: 390 },
		// A 1280 by 1024 window zoomed to 400%.
		{ height: 256, screen: 'at 400% zoom', width: 320 },
	].forEach(({ height, screen, width }) => {
		it(`hides no focused element behind the consent banner ${screen}`, () => {
			cy.viewport(width, height);
			setReducedMotion('reduce');
			visitHome();

			cy.get('section[aria-label="Your privacy choices"]').then(([banner]) => {
				cy.get('main a:visible, main button:visible, footer a, footer button').should(($controls) => {
					const hidden = $controls.toArray().filter((control) => {
						control.focus();
						const { bottom, top } = control.getBoundingClientRect();
						const cover = banner.getBoundingClientRect();
						const inViewport = top < height && bottom > 0;

						return !inViewport || (top < cover.bottom && bottom > cover.top);
					});

					expect($controls).to.have.length.above(0);
					expect(hidden.map((control) => control.textContent)).to.deep.equal([]);
				});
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
		visitHome();
		cy.contains('button', 'Essential only').click();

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
