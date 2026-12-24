import GoHomeLink from '@components/go-home-link/GoHomeLink';
import { Stack } from '@mui/material';
import type { ReactElement, ReactNode } from 'react';

/** Style of a status page's text under the heading, which breaks inside a word that is wider than the page. */
export const statusTextSx = {
	fontSize: '1.5rem',
	fontWeight: 'bold',
	overflowWrap: 'anywhere',
	textAlign: 'center',
} as const;

/** Style of a status page's heading. */
export const statusTitleSx = { ...statusTextSx, color: 'error.main', fontSize: '2.5rem' } as const;

interface StatusPageProps {
	/** The page's heading and text. */
	children: ReactNode;
	/** Text of the link home. */
	homeLabel: string;
}

/** Renders the centred layout of the error and 404 pages: their text, then a link home. */
export default function StatusPage({ children, homeLabel }: Readonly<StatusPageProps>): ReactElement {
	return (
		<Stack
			spacing={2}
			sx={{
				alignItems: 'center',
				boxSizing: 'border-box',
				flexGrow: 1,
				justifyContent: 'center',
				minHeight: '60vh',
				// Keeps text taller than the page's minimum height below the fixed header.
				paddingTop: 'var(--header-clearance)',
				paddingX: 2,
				position: 'relative',
				width: '100%',
				zIndex: 100,
			}}
		>
			{children}

			<GoHomeLink>{homeLabel}</GoHomeLink>
		</Stack>
	);
}
