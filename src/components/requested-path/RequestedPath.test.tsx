import { render } from '@testing-library/react';
import { usePathname } from 'next/navigation';
import RequestedPath from './RequestedPath';

// Framework context the test renderer cannot supply.
jest.mock('next/navigation', () => ({
	usePathname: jest.fn(),
}));

describe('RequestedPath', () => {
	it('renders the path of the current URL', () => {
		(usePathname as jest.MockedFunction<typeof usePathname>).mockReturnValue('/some-path');

		const { container } = render(<RequestedPath />);

		expect(container).toHaveTextContent('/some-path');
	});
});
