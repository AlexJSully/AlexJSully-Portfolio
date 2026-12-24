'use client';

import { NEW_TAB_PROPS } from '@constants/index';
import { Box, type SxProps, type Theme } from '@mui/material';
import { logInteraction } from '@util/logInteraction';
import { doiUrl } from '@util/url/doiUrl';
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
			href={doiUrl(doi)}
			onClick={() => {
				logInteraction(`publication-${doi}`, 'click');
			}}
			prefetch
			sx={sx}
			{...NEW_TAB_PROPS}
		>
			{children}
		</Box>
	);
}
