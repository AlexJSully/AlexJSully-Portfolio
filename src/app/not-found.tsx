import RequestedPath from '@components/requested-path/RequestedPath';
import StatusPage, { statusTextSx, statusTitleSx } from '@components/status-page/StatusPage';
import { Typography } from '@mui/material';
import type { Metadata } from 'next';
import type { ReactElement } from 'react';

/** Title of the 404 page. */
export const metadata: Metadata = { title: 'Page not found' };

/** Renders a 404 not found page. */
export default function NotFound(): ReactElement {
	return (
		<StatusPage homeLabel='Go back home!'>
			<Typography aria-label='Page not found' component='h1' sx={{ ...statusTitleSx, fontSize: '3rem' }}>
				404
			</Typography>

			<Typography sx={{ ...statusTextSx, fontSize: '2rem' }}>Hey! Where do you think you are going?!</Typography>

			<Typography sx={statusTextSx}>
				<RequestedPath />
				?! What is that?!
			</Typography>
		</StatusPage>
	);
}
