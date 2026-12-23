'use client';

import { debounceConsoleLogLogo } from '@helpers/ascii';
import { useEffect } from 'react';

/** Prints the site's ASCII-art logo to the browser console once mounted, and renders nothing. */
export default function ConsoleLogo(): null {
	useEffect(() => {
		debounceConsoleLogLogo();
	}, []);

	return null;
}
