import GoHomeLink from '@components/go-home-link/GoHomeLink';
import { Stack } from '@mui/material';
import type { ReactElement, ReactNode } from 'react';

/** Style of a status page's text under the heading. */
export const statusTextSx = { fontSize: '1.5rem', fontWeight: 'bold', textAlign: 'center' } as const;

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
			direction='column'
			spacing={2}
			sx={{
				alignItems: 'center',
				flexGrow: 1,
				justifyContent: 'center',
				minHeight: '60vh',
				position: 'relative',
				width: '100vw',
				zIndex: 100,
			}}
		>
			{children}

			<GoHomeLink>{homeLabel}</GoHomeLink>
		</Stack>
	);
}
