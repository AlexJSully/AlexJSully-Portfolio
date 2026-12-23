import LinkIcon from '@components/link-icon/LinkIcon';
import ProjectCardFrame from '@components/projects/card/frame/ProjectCardFrame';
import ProjectLinkButton from '@components/projects/card/link-button/ProjectLinkButton';
import type { Projects } from '@data/projects';
import { Grid, Typography } from '@mui/material';
import Image from 'next/image';
import Link from 'next/link';
import type { ReactElement } from 'react';

/** Props of the project card. */
interface ProjectCardProps {
	/** Whether this is the first card shown, whose thumbnail is the largest thing a phone paints on load. */
	leading?: boolean;
	/** The project to show. */
	project: Projects;
	/** The thumbnail file's width over its height. */
	thumbnailRatio: number;
}

/** Width over height of the frame a card shows its thumbnail in. */
const FRAME_RATIO = 4 / 3;

/** The card's width at each of the grid's breakpoints, as the parts of a `sizes` entry. */
const CARD_WIDTHS = [
	{ condition: '(min-width: 2560px) ', unit: 'px', width: 362 },
	{ condition: '(min-width: 1536px) ', unit: 'vw', width: 18 },
	{ condition: '(min-width: 900px) ', unit: 'vw', width: 24 },
	{ condition: '(min-width: 600px) ', unit: 'vw', width: 36 },
	{ condition: '', unit: 'vw', width: 87 },
];

/**
 * Returns the `sizes` of a project's thumbnail: the card's width, or more for a thumbnail that is wider than the frame
 * and scaled up to fill it. Widths are whole numbers, the only ones `next/image` reads from a `vw` length.
 */
function getThumbnailSizes(objectFit: Projects['objectFit'], thumbnailRatio: number): string {
	const scale = objectFit === 'contain' ? 1 : Math.max(1, thumbnailRatio / FRAME_RATIO);

	return CARD_WIDTHS.map(({ condition, unit, width }) => `${condition}${Math.ceil(width * scale)}${unit}`).join(', ');
}

// The styles every card repeats are constants, because React sends an object shared by several elements to the browser
// once, and an object created per card once per card.

/** Style of a link that reads as plain text. */
const plainLinkStyle = { color: 'inherit', textDecoration: 'none' };

/** Style of the project's name. */
const nameSx = {
	fontSize: 'clamp(1rem, 1.5vw, 1.5rem)',
	fontWeight: 700,
	marginTop: '1rem',
};

/** Style of the line giving the project's role and employer. */
const roleSx = {
	fontSize: 'clamp(1rem, 1.25vw, 1.25rem)',
	marginBottom: '1rem',
	textAlign: 'center',
};

/** Style of the row of link buttons. */
const linksSx = {
	alignItems: 'center',
	justifyContent: 'center',
};

/** Renders one project's card: its thumbnail, then its name, role, and links. */
export default function ProjectCard({
	leading = false,
	project,
	thumbnailRatio,
}: Readonly<ProjectCardProps>): ReactElement {
	return (
		<ProjectCardFrame
			color={project.color}
			id={project.id}
			name={project.name}
			showcase={Boolean(project.showcase)}
			thumbnail={
				<Image
					alt={`Thumbnail image for ${project.name}`}
					aria-label={`Thumbnail image for ${project.name}`}
					data-testid={`project-${project.id}-thumbnail`}
					fetchPriority={leading ? 'high' : undefined}
					height={480}
					loading={leading ? 'eager' : 'lazy'}
					sizes={getThumbnailSizes(project.objectFit, thumbnailRatio)}
					src={`/images/projects/${project.id}/thumbnail.webp`}
					style={{
						display: 'block',
						height: '100%',
						objectFit: project.objectFit ?? 'cover',
						width: '100%',
					}}
					width={640}
				/>
			}
			url={project.url}
			youtubeURL={project.youtubeURL}
		>
			<Link aria-label={`Project name: ${project.name}`} href={project.url} prefetch style={plainLinkStyle}>
				<Typography component='h3' sx={nameSx}>
					{project.name}
				</Typography>
			</Link>

			<Typography sx={roleSx}>
				{project.title}{' '}
				{project.employer ? (
					<>
						-{' '}
						<Link
							aria-label={`Employer: ${project.employer}`}
							href={project.employerURL || '/'}
							prefetch
							style={plainLinkStyle}
						>
							<LinkIcon href={project.employerURL || '/'} />
							{project.employer}
						</Link>
					</>
				) : null}
			</Typography>

			{project.urls && (
				<Grid container direction='row' spacing={2} sx={linksSx}>
					{project.urls.map(({ icon, text, tooltip, url }) => (
						<Grid key={`${text}-grid-item`}>
							<ProjectLinkButton
								icon={icon({})}
								projectId={project.id}
								projectName={project.name}
								text={text}
								tooltip={tooltip}
								url={url}
							/>
						</Grid>
					))}
				</Grid>
			)}
		</ProjectCardFrame>
	);
}
