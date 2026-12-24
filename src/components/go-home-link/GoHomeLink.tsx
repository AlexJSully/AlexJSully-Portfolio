'use client';

import PillButton, { accentFillSx } from '@components/pill-button/PillButton';
import { ROUTES } from '@constants/routes';
import { isModifiedClick } from '@util/isModifiedClick';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { MouseEvent, ReactElement, ReactNode } from 'react';

interface GoHomeLinkProps {
	/** The button label. */
	children: ReactNode;
}

/**
 * Renders a pill button linking to the home page, which reloads the page instead when the visitor is already at `/`.
 * A click with a modifier key held is left to the browser.
 */
export default function GoHomeLink({ children }: Readonly<GoHomeLinkProps>): ReactElement {
	const pathname = usePathname();

	return (
		<PillButton
			component={Link}
			href={ROUTES.home}
			onClick={(event: MouseEvent) => {
				// A modified click opens the home page in a new tab or window, so this page is left as it is.
				if (pathname === ROUTES.home && !isModifiedClick(event)) {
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
