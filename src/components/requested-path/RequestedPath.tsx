'use client';

import { Box } from '@mui/material';
import { usePathname } from 'next/navigation';
import type { ReactElement } from 'react';

/** Renders the path of the current URL in green. */
export default function RequestedPath(): ReactElement {
	return (
		<Box component='span' sx={{ color: '#25fd00' }}>
			{usePathname()}
		</Box>
	);
}
