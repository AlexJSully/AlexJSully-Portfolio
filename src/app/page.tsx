import Banner from '@components/banner/Banner';
import ConsoleLogo from '@components/console-logo/ConsoleLogo';
import ProjectsGrid from '@components/projects/ProjectsGrid';
import Publications from '@components/publications/Publications';
import { Box } from '@mui/material';

/** Renders the home page. */
export default function Home() {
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

			<ProjectsGrid />

			<Publications />

			<ConsoleLogo />
		</Box>
	);
}
