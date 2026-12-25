import ThemeRegistry from '@components/ThemeRegistry';
import policy from '@data/policy';
import { colors } from '@styles/tokens';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { closePanel, openPanel } from '@util/panelState';
import PolicyDialog from './PolicyDialog';

describe('PolicyDialog', () => {
	afterEach(() => {
		act(() => {
			closePanel('privacy');
		});
		window.history.replaceState(null, '', '/');
	});

	it('opens from a link, and closes again', async () => {
		render(<PolicyDialog />);

		act(() => {
			openPanel('privacy');
		});

		expect(await screen.findByRole('dialog', { name: policy.title })).toBeInTheDocument();

		fireEvent.click(screen.getByRole('button', { name: 'Close privacy and cookie policy' }));

		await waitFor(() => {
			expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		});
	});

	it('mutes the date it was last updated', async () => {
		window.history.replaceState(null, '', '/#privacy');
		render(
			<ThemeRegistry>
				<PolicyDialog />
			</ThemeRegistry>,
		);

		expect(await screen.findByText(/^Last updated/)).toHaveStyle({ color: colors.textMuted });
	});

	it('is named by its heading alone, leaving out the close button beside it', async () => {
		window.history.replaceState(null, '', '/#privacy');
		render(<PolicyDialog />);

		const titleId = (await screen.findByRole('dialog')).getAttribute('aria-labelledby');
		const named = Array.from(document.querySelectorAll('[id]')).filter(({ id }) => id === titleId);

		expect(named).toEqual([screen.getByRole('heading', { level: 2, name: policy.title })]);
	});

	it('stays closed when the URL has no #privacy fragment', () => {
		render(<PolicyDialog />);

		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
	});

	it('opens on load when the fragment is #privacy, showing when it was last updated', async () => {
		window.history.replaceState(null, '', '/#privacy');

		render(<PolicyDialog />);

		expect(await screen.findByRole('dialog', { name: policy.title })).toBeInTheDocument();
		expect(screen.getByText('December 25, 2026')).toHaveAttribute('datetime', policy.lastUpdated);
	});

	it('opens when a link changes the fragment to #privacy', async () => {
		render(<PolicyDialog />);

		act(() => {
			window.history.replaceState(null, '', '/#privacy');
			window.dispatchEvent(new HashChangeEvent('hashchange'));
		});

		expect(await screen.findByRole('dialog', { name: policy.title })).toBeInTheDocument();
	});

	it('closes and clears the fragment when the close button is clicked', async () => {
		window.history.replaceState(null, '', '/#privacy');
		render(<PolicyDialog />);

		fireEvent.click(await screen.findByRole('button', { name: 'Close privacy and cookie policy' }));

		await waitFor(() => {
			expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		});
		expect(window.location.hash).toBe('');
	});

	it('moves focus to the main content on close when the element that opened it has gone', async () => {
		render(
			<>
				<main id='main-content' />
				<PolicyDialog />
			</>,
		);
		// An opener outside React, removed while the dialog is open, as a first-visit choice removes the banner's link.
		const opener = document.createElement('button');
		document.body.appendChild(opener);
		opener.focus();

		act(() => {
			openPanel('privacy');
		});
		await screen.findByRole('dialog', { name: policy.title });
		opener.remove();
		fireEvent.click(screen.getByRole('button', { name: 'Close privacy and cookie policy' }));

		await waitFor(() => {
			expect(screen.getByRole('main')).toHaveFocus();
		});
	});
});
