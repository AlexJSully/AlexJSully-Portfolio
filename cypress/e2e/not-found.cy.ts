/**
 * Opens an unknown path on the HTML rendered at `/_not-found`, which the production build serves for every unknown path.
 * `next dev` renders each one at its own address, where the server's path and the browser's cannot differ.
 */
function visitUnknownPath(): void {
	cy.intercept('/no-such-page', (request) => {
		request.url = 'http://localhost:3000/_not-found';
	}).as('page');
	cy.visit('http://localhost:3000/no-such-page', { failOnStatusCode: false });
	cy.wait('@page');
}

describe('404 page', () => {
	afterEach(() => {
		cy.a11yCheck();
	});

	it('hydrates to the requested path without an error', () => {
		cy.on('window:before:load', (win) => {
			cy.spy(win.console, 'error').as('consoleError');
		});
		visitUnknownPath();
		// Stars render only after mount, so their presence marks a hydrated page.
		cy.get('[data-testid="star"]').should('exist');

		cy.contains('main p', /^\/no-such-page\?! What is that\?!$/).should('be.visible');
		// An uncaught error, such as a text mismatch, already fails the test; an attribute mismatch is only logged.
		cy.get('@consoleError').should('not.have.been.called');
	});

	it('shows the requested path before React loads', () => {
		cy.intercept('/_next/static/chunks/**/*.js', { forceNetworkError: true }).as('script');
		visitUnknownPath();
		cy.wait('@script');

		cy.contains('main span', /^\/no-such-page/).should('be.visible');
	});
});
