'use client';

import PanelLink from '@components/panel-link/PanelLink';
import PillButton, { accentFillSx } from '@components/pill-button/PillButton';
import { logAnalyticsEvent } from '@configs/firebase';
import { POLICY_TITLE } from '@constants/index';
import { SECTION_IDS } from '@constants/routes';
import profile from '@data/profile';
import socials from '@data/socials';
import { GitHubIcon } from '@images/icons';
import { Button, Grid, IconButton, Stack, type SxProps, type Theme, Tooltip, Typography } from '@mui/material';
import { colors, focusRing } from '@styles/tokens';
import Link from 'next/link';
import type { CSSProperties } from 'react';

/** Small muted text style shared by the footer's policy and cookie-settings links. */
const quietLinkSx: SxProps<Theme> = {
	// Positioned so it paints above the fixed starfield, which otherwise intercepts the click, as MUI buttons already do.
	position: 'relative',
	color: colors.textMuted,
	fontSize: '0.875rem',
	// Vertical padding gives the small text a taller tap target without moving it.
	paddingBlock: 1.5,
	textDecoration: 'none',
	'&:hover': {
		color: colors.text,
		textDecoration: 'underline',
	},
	'&:focus-visible': focusRing,
};

/** Style of a social link, coloured by the `--social-color` property each one sets, so all of them share one CSS class. */
const socialLinkSx: SxProps<Theme> = {
	color: 'var(--social-color)',
	filter: 'drop-shadow(0px 2px 3px color-mix(in srgb, var(--social-color) 45%, transparent))',
	transition: 'color .2s ease-in-out, background-color .2s ease-in-out, transform .2s ease-in-out',
	'&:hover': {
		backgroundColor: colors.hover,
		color: 'var(--social-color)',
		filter: 'drop-shadow(0px 4px 4px var(--social-color))',
		transform: 'scale(1.1)',
	},
};

/** Renders the footer. */
export default function Footer() {
	return (
		<Stack
			direction='column'
			id={SECTION_IDS.contact}
			spacing={2}
			sx={{
				alignItems: 'center',
				justifyContent: 'center',
				margin: '1rem auto',
				maxWidth: '90vw',
			}}
		>
			<Typography
				aria-label='Interested in working together?'
				sx={{
					fontSize: 'clamp(1rem, 2rem, 2rem)',
					textAlign: 'center',
				}}
				variant='h2'
			>
				Interested in working together?
			</Typography>

			<Stack direction='row' spacing={2} sx={{ alignItems: 'flex-start' }}>
				<PillButton
					component={Link}
					href={`mailto:${profile.email}`}
					onClick={() => {
						logAnalyticsEvent(`footer-email`, {
							name: 'footer-email',
							type: 'click',
						});
					}}
					prefetch
					sx={accentFillSx}
				>
					Email me
				</PillButton>

				<PillButton
					color='secondary'
					component='a'
					href={profile.resumePath}
					onClick={() => {
						logAnalyticsEvent(`footer-resume`, {
							name: 'footer-resume',
							type: 'click',
						});
					}}
					rel='noopener noreferrer'
					target='_blank'
				>
					Resume
				</PillButton>
			</Stack>

			<Grid
				className='socials'
				container
				direction='row'
				id='socials'
				spacing={1}
				sx={{
					alignItems: 'center',
					justifyContent: 'center',
					margin: 'auto',
					maxWidth: 'min(480px, 90vw)',
					'&:focus-visible': focusRing,
				}}
			>
				{socials.map((social) => (
					<Grid
						key={`${social.name}-grid-item`}
						sx={{
							alignItems: 'center',
							display: 'flex',
							justifyContent: 'center',
						}}
						size={{
							lg: 2,
							md: 3,
							xs: 4,
						}}
					>
						<Tooltip arrow describeChild title={social.name}>
							<IconButton
								aria-label={social.name}
								color='inherit'
								component={Link}
								href={social.url}
								onClick={() => {
									logAnalyticsEvent(`footer-${social.name.toLowerCase()}`, {
										name: `footer-${social.name.toLowerCase()}`,
										type: 'click',
									});
								}}
								prefetch
								rel='noopener noreferrer'
								size='large'
								style={{ '--social-color': social.color } as CSSProperties}
								sx={socialLinkSx}
								target='_blank'
							>
								{social.icon({})}
							</IconButton>
						</Tooltip>
					</Grid>
				))}
			</Grid>

			<Typography
				sx={{
					textAlign: 'center',
				}}
			>
				Handcrafted by <br /> Alexander Joo-Hyun Sullivan
			</Typography>

			<Typography
				sx={{
					alignItems: 'center',
					display: 'flex',
					justifyContent: 'center',
					textAlign: 'center',
				}}
			>
				Open-source on{' '}
				<Button
					aria-label='GitHub repository'
					component={Link}
					href={profile.sourceRepository}
					onClick={() => {
						logAnalyticsEvent(`footer-open-source`, {
							name: 'footer-open-source',
							type: 'click',
						});
					}}
					prefetch
					rel='noopener noreferrer'
					sx={{
						alignItems: 'center',
						color: '#fff',
						display: 'inline-flex',
						fontWeight: 600,
						marginLeft: '0.25rem',
						transition: 'all .2s ease-in-out',
						svg: {
							transition: 'all .2s ease-in-out',
						},
						'&:hover': {
							backgroundColor: colors.hover,
							svg: {
								transform: 'scale(1.1)',
							},
						},
					}}
					target='_blank'
				>
					<GitHubIcon
						sx={{
							marginRight: '0.25rem',
						}}
					/>
					{/* A span, because the text rewrite in `textAAAAHHHH` reaches spans but not links. */}
					<span>GitHub</span>
				</Button>
			</Typography>

			<Stack
				direction='row'
				sx={{ alignItems: 'center', columnGap: 3, flexWrap: 'wrap', justifyContent: 'center', rowGap: 1 }}
			>
				<PanelLink aria-haspopup='dialog' panel={SECTION_IDS.policy} sx={quietLinkSx}>
					{POLICY_TITLE}
				</PanelLink>

				<PanelLink panel={SECTION_IDS.cookieSettings} sx={quietLinkSx}>
					Cookie settings
				</PanelLink>
			</Stack>
		</Stack>
	);
}
