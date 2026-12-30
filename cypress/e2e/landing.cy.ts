/** Hosts of every third-party service the consent banner gates, stubbed so tests never send real analytics. */
const TRACKERS =
	/google-analytics\.com|googletagmanager\.com|firebase(installations|logging)?\.googleapis\.com|vercel-scripts\.com|_vercel\/speed-insights|youtube|icons\.duckduckgo\.com|sentry\.io/;

/**
 * Waits for hydration, then for one idle period or 2 seconds, whichever comes first, so an assertion that something
 * did not happen runs after the client has had its chance to do it.
 */
function waitForHydratedIdle(): void {
	// Stars render only after mount, so their presence marks a hydrated page.
	cy.get('[data-testid="star"]').should('exist');
	cy.window().then(
		(win) => new Cypress.Promise<void>((resolve) => win.requestIdleCallback(() => resolve(), { timeout: 2000 })),
	);
}

describe('Landing Page', () => {
	afterEach(() => {
		cy.a11yCheck();
	});

	it('initialises without console errors or uncaught exceptions', () => {
		const uncaught: Error[] = [];
		cy.on('window:before:load', (win) => {
			cy.spy(win.console, 'error').as('consoleError');

			win.addEventListener('error', (event) => {
				uncaught.push(event.error ?? new Error(event.message));
			});
			win.addEventListener('unhandledrejection', (event) => {
				const reason = (event as PromiseRejectionEvent).reason;
				uncaught.push(reason instanceof Error ? reason : new Error(String(reason)));
			});
		});

		cy.visit('http://localhost:3000');
		cy.get('[data-testid="profile_pic"]').should('exist');
		waitForHydratedIdle();

		cy.get('@consoleError').then((spy: unknown) => {
			const calls = (spy as sinon.SinonSpy).getCalls();
			const messages = calls.map((c) =>
				c.args.map((a: unknown) => (a instanceof Error ? a.message : String(a))).join(' '),
			);

			expect(messages, `unexpected console.error calls:\n${messages.join('\n')}`).to.have.lengthOf(0);
		});

		cy.then(() => {
			expect(
				uncaught,
				`unexpected uncaught errors:\n${uncaught.map((e) => e.message).join('\n')}`,
			).to.have.lengthOf(0);
		});
	});

	it('keeps project and publication data out of the JavaScript it loads', () => {
		/** Text from the data modules that the page does not show: a project's description and the end of an abstract. */
		const dataOnlyText = [
			'Verily Me provides patients with personalized health recommendations',
			'powered by machine learning and artificial intelligence',
		];

		// The Markdown home page carries both, so this fails when the text is edited and the check below would pass on nothing.
		cy.request('http://localhost:3000/index.md')
			.its('body')
			.should('include', dataOnlyText[0])
			.and('include', dataOnlyText[1]);

		cy.visit('http://localhost:3000');
		waitForHydratedIdle();
		cy.document().then((doc) => {
			const scripts = Array.from(doc.scripts, ({ src }) => src).filter((src) => src.includes('/_next/static/'));

			expect(scripts).to.not.be.empty;
			scripts.forEach((src) => {
				cy.request({ log: false, url: src }).then(({ body }) => {
					dataOnlyText.forEach((text) => {
						expect(String(body).includes(text), `"${text}" in ${src}`).to.equal(false);
					});
				});
			});
		});
	});

	it('centres every line of a project name that wraps', () => {
		// At this width, the card is narrower than the longest project names.
		cy.viewport(1536, 864);
		cy.visit('http://localhost:3000');
		waitForHydratedIdle();
		cy.contains('button', 'Essential only').click();
		cy.contains('button', 'View more projects').click();

		cy.get('[data-testid="project-publication-figure-retrieval-grid"]').should(([card]) => {
			const title = card.getElementsByTagName('h3')[0];
			const range = title.ownerDocument.createRange();
			range.selectNodeContents(title);
			const lines = Array.from(range.getClientRects());
			const { left, right } = card.getBoundingClientRect();

			expect(lines.length, 'lines of the name').to.be.greaterThan(1);
			lines.forEach((line) => {
				expect((line.left + line.right) / 2, 'centre of a line').to.be.closeTo((left + right) / 2, 1);
			});
		});
	});

	it('asks for consent before storing or sending anything optional', () => {
		cy.intercept(TRACKERS, { statusCode: 204 }).as('tracker');
		cy.visit('http://localhost:3000');

		cy.get('section[aria-label="Your privacy choices"]').should('be.visible');
		waitForHydratedIdle();
		cy.getCookies().should((cookies) => {
			expect(cookies.map((cookie) => cookie.name).filter((name) => name.startsWith('_ga'))).to.be.empty;
		});
		cy.window()
			.then((win) => win.navigator.serviceWorker.getRegistrations())
			.should('have.length', 0);
		cy.get('@tracker.all').should('have.length', 0);
	});

	it('remembers "Essential only" and reopens from Cookie settings', () => {
		cy.intercept(TRACKERS, { statusCode: 204 }).as('tracker');
		cy.visit('http://localhost:3000');
		waitForHydratedIdle();

		cy.contains('button', 'Essential only').click();
		cy.get('section[aria-label="Your privacy choices"]').should('not.exist');
		cy.getCookie('cookie-consent')
			.its('value')
			.should('match', /^v2\.a0\.m0\.o0\.l0\.t\d+$/);

		cy.reload();
		// Clicking before hydration lets Cypress's scroll styling trip a hydration warning, so this also gates the click below.
		waitForHydratedIdle();
		cy.get('section[aria-label="Your privacy choices"]').should('not.exist');
		cy.get('@tracker.all').should('have.length', 0);

		// The page scrolls smoothly, so wait for the link to settle in the viewport before clicking it.
		cy.contains('footer a', 'Cookie settings').scrollIntoView();
		cy.contains('footer a', 'Cookie settings')
			.should(($link) => {
				expect($link[0].getBoundingClientRect().bottom).to.be.at.most(Cypress.config('viewportHeight'));
			})
			.click({ scrollBehavior: false });
		cy.get('section[aria-label="Your privacy choices"]').should('be.visible');
		cy.location('hash').should('eq', '');
		cy.get('[role="switch"][aria-labelledby$="analytics-label"]').should('not.be.checked');
	});

	it('starts analytics only after "Accept all", with no advertising cookies', () => {
		// The stub answers with an empty 204, which Firebase Installations reads as JSON because the response is OK.
		// Only that parse failure, caused by the stub rather than the site, is ignored; any other error still fails.
		cy.on('uncaught:exception', (error) => !error.message.includes('Unexpected end of JSON input'));
		cy.intercept(TRACKERS, { statusCode: 204 }).as('tracker');
		cy.visit('http://localhost:3000');
		waitForHydratedIdle();
		cy.get('@tracker.all').should('have.length', 0);

		cy.contains('button', 'Accept all').click();

		cy.getCookie('cookie-consent')
			.its('value')
			.should('match', /^v2\.a1\.m1\.o1\.l1\.t\d+$/);
		cy.wait('@tracker');
		cy.getCookies().should((cookies) => {
			expect(cookies.map((cookie) => cookie.name).filter((name) => name.startsWith('_gcl'))).to.be.empty;
		});
	});
});
