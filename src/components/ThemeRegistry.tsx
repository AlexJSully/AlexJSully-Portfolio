'use client';

import { GlobalStyles } from '@mui/material';
import { ThemeProvider } from '@mui/material/styles';
import theme from '@styles/theme';
import { focusRing } from '@styles/tokens';
import { ReactElement, ReactNode } from 'react';

interface ThemeRegistryProps {
	/** The children to render inside the theme provider. */
	children: ReactNode;
}

/** The focus ring of every link; a constant element, so that rendering again does not insert the styles again. */
const linkFocusStyles = <GlobalStyles styles={{ 'a:focus-visible': focusRing }} />;

/**
 * Provides the MUI theme and the link focus ring to the app.
 *
 * `ThemeProvider` requires a client boundary, so children are passed through as a prop to keep
 * server-rendered subtrees on the server.
 */
export default function ThemeRegistry({ children }: Readonly<ThemeRegistryProps>): ReactElement {
	return (
		<ThemeProvider theme={theme}>
			{linkFocusStyles}
			{children}
		</ThemeProvider>
	);
}
