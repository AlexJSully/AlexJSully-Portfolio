'use client';

import { usePathname } from 'next/navigation';
import type { ReactElement } from 'react';

/** Renders the path of the current URL in green. */
export default function RequestedPath(): ReactElement {
	return <span style={{ color: '#25fd00' }}>{usePathname()}</span>;
}
