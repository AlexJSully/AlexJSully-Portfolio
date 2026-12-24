import { Button } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { colors } from '@styles/tokens';
import { act, render, screen } from '@testing-library/react';
import ThemeRegistry from './ThemeRegistry';

/** The computed style of the site's keyboard focus ring. */
const ringStyle = { outlineColor: colors.link, outlineOffset: '2px', outlineStyle: 'solid', outlineWidth: '2px' };

/** Reports the breakpoints visible to descendants of the provider. */
function BreakpointProbe() {
	const theme = useTheme();

	return (
		<>
			<span data-testid='keys'>{theme.breakpoints.keys.join(',')}</span>
			<span data-testid='xxl'>{theme.breakpoints.up('xxl')}</span>
		</>
	);
}

describe('ThemeRegistry', () => {
	it('renders its children', () => {
		render(
			<ThemeRegistry>
				<p>child content</p>
			</ThemeRegistry>,
		);

		expect(screen.getByText('child content')).toBeInTheDocument();
	});

	it('exposes the ultra-wide breakpoint to descendants', () => {
		render(
			<ThemeRegistry>
				<BreakpointProbe />
			</ThemeRegistry>,
		);

		// Anchored, because `createTheme` replaces `breakpoints.values` wholesale: a dropped default
		// breaks MUI internals that hardcode `up('sm')`, and an added key changes the cascade.
		expect(screen.getByTestId('keys')).toHaveTextContent(/^xs,sm,md,lg,xl,xxl$/);
		expect(screen.getByTestId('xxl')).toHaveTextContent(/^@media \(min-width:2560px\)$/);
	});

	it('draws the site focus ring on a focused MUI button', async () => {
		render(
			<ThemeRegistry>
				<Button>Focus me</Button>
			</ThemeRegistry>,
		);
		const button = screen.getByRole('button', { name: 'Focus me' });

		// Async, because the button's ripple updates state after the focus event.
		await act(async () => button.focus());

		expect(button).toHaveStyle(ringStyle);
	});

	it('draws the site focus ring on a focused link that has no style of its own', () => {
		render(
			<ThemeRegistry>
				<a href='/'>Focus me</a>
			</ThemeRegistry>,
		);
		const link = screen.getByText('Focus me');

		link.focus();

		expect(link).toHaveStyle(ringStyle);
	});

	it("shows a button's label in the case it is written in", () => {
		render(
			<ThemeRegistry>
				<Button>iOS</Button>
			</ThemeRegistry>,
		);

		expect(screen.getByRole('button', { name: 'iOS' })).toHaveStyle({ textTransform: 'none' });
	});

	it('draws the site focus ring on a focused MUI button before hydration', () => {
		const { container, unmount } = render(
			<ThemeRegistry>
				<Button>Focus me</Button>
			</ThemeRegistry>,
		);
		const markup = container.innerHTML;
		unmount();
		// Raw markup has no React handlers, like server-rendered HTML that has not hydrated.
		render(<div dangerouslySetInnerHTML={{ __html: markup }} />);
		// By text, because a role query computes styles, which jsdom caches and does not refresh on focus.
		const button = screen.getByText('Focus me');

		button.focus();

		expect(button).toHaveStyle(ringStyle);
	});
});
