import LinkIcon from '@components/link-icon/LinkIcon';
import PublicationLink from '@components/publications/link/PublicationLink';
import { SECTION_IDS } from '@constants/routes';
import publications from '@data/publications';
import { Stack, Typography } from '@mui/material';
import { colors, focusRing, inlineLinkSx, plainLinkStyle, sectionTitleSx } from '@styles/tokens';
import { doiUrl } from '@util/doiUrl';

// The styles every card repeats are constants, because React sends an object shared by several elements to the browser
// once, and an object created per card once per card.

/** Style of a publication's card. */
const cardSx = {
	backgroundColor: colors.surface,
	borderRadius: '1rem',
	padding: '1rem',
	position: 'relative',
};

/** Style of a card's title, whose link is stretched over the whole card. */
const titleSx = {
	'& a::after': {
		borderRadius: '1rem',
		content: '""',
		inset: 0,
		position: 'absolute',
	},
	'& a:focus-visible': { outline: 'none' },
	'& a:focus-visible::after': focusRing,
};

/** Style of a card's DOI link, raised above the stretched title link so that it stays clickable. */
const doiLinkSx = {
	...inlineLinkSx,
	position: 'relative',
	zIndex: 1,
};

/** Style of a card's author and metadata lines. */
const metaSx = {
	fontSize: 'clamp(0.5rem, 0.75rem, 0.75rem)',
};

/** Renders a list of featured publications with their details. */
export default function Publications() {
	return (
		<Stack
			aria-label='Publications'
			className='publications'
			component='section'
			direction='column'
			id={SECTION_IDS.publications}
			spacing={2}
			sx={{
				margin: 'auto',
				maxWidth: {
					xs: '95%',
					sm: '80%',
					md: 'min(1080px, 80%)',
				},
				marginTop: '3rem',
				marginBottom: '2rem',
				zIndex: 1,
				'&:focus-visible': focusRing,
			}}
		>
			<Typography sx={{ ...sectionTitleSx, textAlign: 'center' }} variant='h2'>
				Featured Publications
			</Typography>

			{publications.map(({ abstract, authors, date, doi, journal, title }) => (
				<Stack key={doi} component='article' direction='column' spacing={2} sx={cardSx}>
					{/*
					 * The title link stretches over the whole card, so clicking anywhere opens the paper. Links
					 * cannot nest, so the card is not itself a link, and the DOI link sits above the stretched one.
					 */}
					<Typography component='h3' sx={titleSx} variant='h5'>
						<PublicationLink aria-label={`View ${title} on ${journal}`} doi={doi} sx={plainLinkStyle}>
							{title}
						</PublicationLink>
					</Typography>

					<Typography sx={metaSx}>{authors.join(', ')}</Typography>

					<Typography sx={metaSx}>
						<PublicationLink doi={doi} sx={doiLinkSx}>
							<LinkIcon href={doiUrl(doi)} />
							{doi}
						</PublicationLink>
						{` | ${journal} | ${date}`}
					</Typography>

					<Typography component='p' variant='body1'>
						{`${abstract.substring(0, 550)}...`}
					</Typography>
				</Stack>
			))}
		</Stack>
	);
}
