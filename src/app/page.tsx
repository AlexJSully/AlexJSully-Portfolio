import Banner from '@components/banner/Banner';
import ConsoleLogo from '@components/console-logo/ConsoleLogo';
import ProjectsGrid from '@components/projects/ProjectsGrid';
import Publications from '@components/publications/Publications';
import { Box } from '@mui/material';
import { getThumbnailRatios } from '@util/getThumbnailRatios';

/** Renders the home page. */
export default async function Home() {
	const thumbnailRatios = await getThumbnailRatios();

	return (
		<Box
			component='div'
			sx={{
				display: 'flex',
				flexDirection: 'column',
				flexGrow: 1,
				minHeight: '100%',
				minWidth: '100%',
			}}
		>
			<Banner />

			<ProjectsGrid thumbnailRatios={thumbnailRatios} />

			<Publications />

			<ConsoleLogo />
		</Box>
	);
}
