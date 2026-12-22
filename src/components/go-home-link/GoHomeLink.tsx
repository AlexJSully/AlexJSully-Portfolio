'use client';

import PillButton, { accentFillSx } from '@components/pill-button/PillButton';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ReactElement, ReactNode } from 'react';

interface GoHomeLinkProps {
	/** The button label. */
	children: ReactNode;
}

/** Renders a pill button linking to the home page, which reloads the page instead when the visitor is already at `/`. */
export default function GoHomeLink({ children }: Readonly<GoHomeLinkProps>): ReactElement {
	const pathname = usePathname();

	return (
		<PillButton
			aria-label='Go home'
			component={Link}
			href='/'
			onClick={() => {
				if (pathname === '/' && typeof window !== 'undefined') {
					window.location.reload();
				}
			}}
			prefetch
			sx={accentFillSx}
		>
			{children}
		</PillButton>
	);
}
