'use client';

import ThemeRegistry from '@components/ThemeRegistry';
import StatusPage, { statusTextSx, statusTitleSx } from '@components/status-page/StatusPage';
import { captureError } from '@configs/sentry';
import { Typography } from '@mui/material';
import NextError from 'next/error';
import { ReactElement, memo, useEffect } from 'react';

interface GlobalErrorProps {
	/** The error that occurred. */
	error: Error;
}

/**
 * Renders the fallback page for an error thrown by the root layout.
 *
 * Next.js mounts this in place of the whole document, so it supplies its own `<html>`, `<body>`,
 * and MUI theme rather than inheriting the layout's. Reports the error to Sentry, which is the only record of it:
 * a root layout failure leaves no working page to surface it from. The report is sent only when the
 * visitor has allowed Analytics, through `captureError` in `src/configs/sentry.ts`.
 */
function GlobalError({ error }: GlobalErrorProps): ReactElement {
	useEffect(() => {
		void captureError(error);
	}, [error]);

	return (
		<html lang='en'>
			<body>
				<ThemeRegistry>
					<StatusPage homeLabel='Go Home'>
						<Typography component='h1' sx={statusTitleSx}>
							Oops! Something went wrong.
						</Typography>

						<Typography component='div' sx={statusTextSx}>
							<NextError statusCode={undefined as any} />
						</Typography>
					</StatusPage>
				</ThemeRegistry>
			</body>
		</html>
	);
}

export default memo(GlobalError);
