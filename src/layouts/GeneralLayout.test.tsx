import { act, render, screen } from '@testing-library/react';
import GeneralLayout from './GeneralLayout';

// Read before any test renders the layout, so it holds only what importing the layout loads.
const modulesLoadedWithLayout = new Set(Object.keys(require.cache));

describe('GeneralLayout', () => {
	beforeEach(() => {
		jest.useFakeTimers();
	});

	afterEach(() => {
		act(() => {
			jest.runOnlyPendingTimers();
		});
		jest.useRealTimers();
	});

	it('renders children and all layout components', () => {
		render(
			<GeneralLayout>
				<div>Hello</div>
			</GeneralLayout>,
		);

		expect(screen.getByText('Hello')).toBeInTheDocument();
		expect(screen.getByRole('banner')).toBeInTheDocument(); // Navbar
		expect(screen.getByRole('contentinfo')).toBeInTheDocument(); // Footer
		expect(screen.getByLabelText('Starry background')).toBeInTheDocument();
		expect(screen.getByRole('region', { name: 'Your privacy choices' })).toBeInTheDocument(); // ConsentBanner
	});

	it('loads with the page without the policy text, which only the idle policy dialog needs', () => {
		expect(modulesLoadedWithLayout.has(require.resolve('@components/footer/Footer'))).toBe(true);
		expect(modulesLoadedWithLayout.has(require.resolve('@data/policy'))).toBe(false);
	});

	it('places the consent banner before the navbar, so keyboard users reach it first', () => {
		render(
			<GeneralLayout>
				<div />
			</GeneralLayout>,
		);

		const banner = screen.getByRole('region', { name: 'Your privacy choices' });
		const navbar = screen.getByRole('banner');

		expect(banner.compareDocumentPosition(navbar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
	});

	it('wraps the page in a named main landmark that focus can return to, without a permanent tabindex', () => {
		render(
			<GeneralLayout>
				<div />
			</GeneralLayout>,
		);

		expect(screen.getByRole('main')).toHaveAttribute('id', 'main-content');
		expect(screen.getByRole('main')).not.toHaveAttribute('tabindex');
	});
});
