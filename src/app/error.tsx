'use client';

import StatusPage, { statusTextSx, statusTitleSx } from '@components/status-page/StatusPage';
import { Typography } from '@mui/material';
import { ReactElement, memo, useEffect } from 'react';

interface ErrorProps {
	/** The error that occurred. */
	error: Error;
}

/**
 * Renders the fallback UI for an error thrown inside a route segment.
 *
 * Logs the error with `console.error`, which the Sentry setup in `src/configs/sentry.ts` reports once the visitor has
 * allowed Analytics. The root layout is still intact here, so the page keeps rendering and the reader gets a link home.
 * Shows `error.message`, or "Unknown error." when the thrown value carries none.
 */
function Error({ error }: Readonly<ErrorProps>): ReactElement {
	useEffect(() => {
		console.error(error);
	}, [error]);

	return (
		<StatusPage homeLabel='Go home'>
			<Typography component='h1' sx={statusTitleSx}>
				Oops! Something went wrong.
			</Typography>

			<Typography component='h2' sx={statusTextSx}>
				Error: {error.message || 'Unknown error.'}
			</Typography>
		</StatusPage>
	);
}

export default memo(Error);
