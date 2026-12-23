'use client';

import { logAnalyticsEvent } from '@configs/firebase';
import { Box, type SxProps, type Theme } from '@mui/material';
import Link from 'next/link';
import type { ReactElement, ReactNode } from 'react';

interface PublicationLinkProps {
	/** The link's accessible name, where its content alone does not say where it goes. */
	'aria-label'?: string;
	/** The link's content. */
	children: ReactNode;
	/** The publication's DOI, without the `https://doi.org/` prefix. */
	doi: string;
	/** Link styles. */
	sx?: SxProps<Theme>;
}

/** Renders a link that opens a publication's DOI page in a new tab and logs the click to analytics. */
export default function PublicationLink({
	'aria-label': ariaLabel,
	children,
	doi,
	sx,
}: Readonly<PublicationLinkProps>): ReactElement {
	return (
		<Box
			aria-label={ariaLabel}
			component={Link}
			href={`https://doi.org/${doi}`}
			onClick={() => {
				logAnalyticsEvent(`publication-${doi}`, {
					name: `publication-${doi}`,
					type: 'click',
				});
			}}
			prefetch
			rel='noopener noreferrer'
			sx={sx}
			target='_blank'
		>
			{children}
		</Box>
	);
}
