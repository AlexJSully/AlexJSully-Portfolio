import Avatar from '@components/banner/Avatar';
import profile from '@data/profile';
import { Box, Typography } from '@mui/material';

/** Style of a letter of the name, a constant because React sends an object shared by several elements to the browser once. */
const letterSx = {
	cursor: 'default',
	textShadow: '1px 2px 3px #666',
	transition: 'all 1s ease',
	'&:hover': {
		color: 'rgb(43, 255, 0)',
		transition: 'all 0.5s ease',
	},
};

/** The banner at the top of the page */
export default function Banner() {
	return (
		<Box
			component='div'
			sx={{
				alignItems: 'center',
				display: 'flex',
				flexDirection: 'column',
				justifyContent: 'center',
				margin: '3rem auto',
				minHeight: '60vh',
				position: 'relative',
				width: 'fit-content',
			}}
		>
			<Avatar />

			<Typography
				aria-label={profile.name}
				component='h1'
				sx={{
					fontSize: 'clamp(1.5rem, 2.5rem, 2.5rem)',
					fontWeight: 'bold',
					marginTop: '1rem',
					textAlign: 'center',
					textTransform: 'uppercase',
					zIndex: 1,
				}}
			>
				{['Alexander ', 'Joo-Hyun', ' Sullivan'].map((part, i) => (
					<Box
						key={i}
						component='span'
						sx={{
							whiteSpace: i === 1 ? 'nowrap' : undefined,
							display: 'inline-block',
							p: '0 0.5rem',
							m: 0,
						}}
					>
						{part.split('').map((char, j) => (
							<Box key={j} component='span' sx={letterSx}>
								{char}
							</Box>
						))}
					</Box>
				))}
			</Typography>

			<Typography
				sx={{
					fontSize: 'clamp(1.5rem, 2rem, 3rem)',
					marginTop: '1.5rem',
					textAlign: 'center',
					textShadow: '1px 2px 3px #000',
				}}
			>
				Software Developer & Bioinformatician
			</Typography>
		</Box>
	);
}
