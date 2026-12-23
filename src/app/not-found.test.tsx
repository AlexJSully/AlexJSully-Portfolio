import { render, screen } from '@testing-library/react';
import { usePathname } from 'next/navigation';
import NotFound from './not-found';

jest.mock('next/navigation', () => ({
	...jest.requireActual('next/navigation'),
	usePathname: jest.fn(),
}));

describe('NotFound', () => {
	const mockUsePathname = usePathname as jest.MockedFunction<typeof usePathname>;

	beforeEach(() => {
		jest.clearAllMocks();
	});

	it('renders 404 page and navigation', () => {
		mockUsePathname.mockReturnValue('/some-path');
		render(<NotFound />);

		// The only heading, so the page has one title.
		expect(screen.getByRole('heading')).toHaveAccessibleName('Page not found');
		expect(screen.getByRole('heading')).toHaveTextContent('404');
		expect(screen.getByRole('link', { name: 'Go back home!' })).toHaveAttribute('href', '/');
		expect(screen.getByText('/some-path')).toBeInTheDocument();
	});
});
