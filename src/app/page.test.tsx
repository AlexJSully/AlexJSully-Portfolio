import { render, screen } from '@testing-library/react';
import Home from './page';

describe('Home', () => {
	it('renders the landing banner, the projects grid, and the publications list', () => {
		render(<Home />);

		expect(screen.getByRole('heading', { level: 1, name: 'Alexander Joo-Hyun Sullivan' })).toBeInTheDocument();
		expect(screen.getByRole('heading', { name: 'Featured Projects' })).toBeInTheDocument();
		expect(screen.getByRole('heading', { name: 'Featured Publications' })).toBeInTheDocument();
	});
});
