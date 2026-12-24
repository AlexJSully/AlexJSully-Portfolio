import { ROUTES } from '@constants/routes';
import { render, screen } from '@testing-library/react';
import StatusPage from './StatusPage';

describe('StatusPage', () => {
	it('shows its content, followed by a link home with the given text', () => {
		render(
			<StatusPage homeLabel='Take me home'>
				<h1>Lost</h1>
			</StatusPage>,
		);
		const link = screen.getByRole('link', { name: 'Take me home' });

		expect(link).toHaveAttribute('href', ROUTES.home);
		expect(screen.getByRole('heading', { name: 'Lost' }).compareDocumentPosition(link)).toBe(
			Node.DOCUMENT_POSITION_FOLLOWING,
		);
	});
});
