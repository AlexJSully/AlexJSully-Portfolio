'use client';

import { Box } from '@mui/material';
import { usePathname } from 'next/navigation';
import { type ReactElement, type ReactNode, Suspense, use } from 'react';
import { browser } from 'react-dom';

/** Replaces the text before the script with the path of the current URL, without waiting for React to load. */
const SHOW_PATH_SCRIPT = 'document.currentScript.previousSibling.textContent = location.pathname';

/** Renders the path in the browser only, because the 404 page is prerendered at `/_not-found`. */
function BrowserPathname(): ReactNode {
	use(browser());

	return usePathname();
}

/** Renders the path of the current URL in green, or "This page" for a visitor without JavaScript. */
export default function RequestedPath(): ReactElement {
	return (
		<Box component='span' sx={{ color: '#25fd00' }}>
			<Suspense
				fallback={
					<>
						This page
						<script dangerouslySetInnerHTML={{ __html: SHOW_PATH_SCRIPT }} />
					</>
				}
			>
				<BrowserPathname />
			</Suspense>
		</Box>
	);
}
