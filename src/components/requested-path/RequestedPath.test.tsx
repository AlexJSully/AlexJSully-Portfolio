import { render } from '@testing-library/react';
import { usePathname } from 'next/navigation';
import { renderToString } from 'react-dom/server';
import RequestedPath from './RequestedPath';

// Framework context the test renderer cannot supply.
jest.mock('next/navigation', () => ({
	usePathname: jest.fn(),
}));

describe('RequestedPath', () => {
	const mockUsePathname = usePathname as jest.MockedFunction<typeof usePathname>;

	afterEach(() => {
		document.body.replaceChildren();
		window.history.replaceState(null, '', '/');
	});

	/** Renders the HTML that the build writes for the 404 page. */
	function prerender(): string {
		mockUsePathname.mockReturnValue('/_not-found');

		return renderToString(<RequestedPath />);
	}

	/** Opens the prerendered HTML at `/some-path` with its inline script run, as a browser does before React loads. */
	function openPage(): HTMLElement {
		window.history.replaceState(null, '', '/some-path');

		const container = document.createElement('div');
		container.innerHTML = prerender();
		document.body.append(container);

		// Setting `innerHTML` runs no scripts, so a new copy of the script replaces the one it created.
		const script = document.createElement('script');
		script.textContent = container.querySelector('script')?.textContent ?? '';
		container.querySelector('script')?.replaceWith(script);

		return container;
	}

	it('renders the path of the current URL', () => {
		mockUsePathname.mockReturnValue('/some-path');

		const { container } = render(<RequestedPath />);

		expect(container).toHaveTextContent('/some-path');
	});

	it('prerenders "This page" in place of the path', () => {
		const html = prerender();

		expect(html).toContain('This page');
		expect(html).not.toContain('/_not-found');
	});

	it('shows the requested path before React loads', () => {
		const container = openPage();

		expect(container).toHaveTextContent('/some-path');
		expect(container).not.toHaveTextContent('This page');
	});

	it('hydrates to the requested path without a mismatch', () => {
		const onRecoverableError = jest.fn();
		const container = openPage();

		mockUsePathname.mockReturnValue('/some-path');
		render(<RequestedPath />, { container, hydrate: true, onRecoverableError });

		expect(onRecoverableError).not.toHaveBeenCalled();
		expect(container).toHaveTextContent(/^\/some-path$/);
	});
});
