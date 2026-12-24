'use client';

import { PROFILE_PICTURE } from '@constants/index';
import { PAGE_ID, ROUTES, SECTION_IDS, sectionHref } from '@constants/routes';
import HomeRoundedIcon from '@mui/icons-material/HomeRounded';
import { AppBar, Box, IconButton, Toolbar, Tooltip, Typography } from '@mui/material';
import { colors, plainLinkStyle } from '@styles/tokens';
import { focusWithoutTabStop } from '@util/focus/focusWithoutTabStop';
import { isModifiedClick } from '@util/isModifiedClick';
import { logInteraction } from '@util/logInteraction';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { MouseEvent, ReactElement } from 'react';

/**
 * The links after Home, each to a section of the home page; the name picks the section and labels the link, its
 * tooltip, and its analytics event.
 */
const SECTION_LINKS: ReadonlyArray<{ name: 'projects' | 'publications' | 'socials'; content: ReactElement }> = [
	{
		name: 'projects',
		content: <Typography>Projects</Typography>,
	},
	{
		name: 'publications',
		content: <Typography>Publications</Typography>,
	},
	{
		name: 'socials',
		content: (
			<Image
				alt='Logo'
				height={24}
				src={PROFILE_PICTURE}
				style={{ borderRadius: '50%', filter: 'drop-shadow(0px 4px 4px rgba(0, 0, 0, 0.25))' }}
				width={24}
			/>
		),
	},
];

/** Style of a section link: as tall as the Home button, with the same hover fill. */
const sectionLinkSx = {
	...plainLinkStyle,
	alignItems: 'center',
	borderRadius: '32px',
	display: 'inline-flex',
	height: 40,
	paddingX: 1,
	'&:hover': { backgroundColor: colors.hover },
};

/** Scrolls to a section of the page and moves focus to it, so the next Tab continues from there. */
function goToSection(id: string): void {
	const section = document.getElementById(id);
	if (section === null) {
		return;
	}

	// The focus does not scroll, which leaves the scroll below to the stylesheet's `scroll-behavior`.
	focusWithoutTabStop(section, { preventScroll: true });
	section.scrollIntoView();
}

/** General navbar for the site. */
export default function Navbar() {
	const isHome = usePathname() === ROUTES.home;
	/** Off on the home page, which these links would otherwise download a second time */
	const prefetch = isHome ? false : 'auto';

	/** Logs a link's click and, on the home page, goes to its section instead of following it */
	const handleClick = (event: MouseEvent, eventName: string, goToTarget: () => void) => {
		logInteraction(eventName, 'click');

		if (isHome && !isModifiedClick(event)) {
			event.preventDefault();
			goToTarget();
		}
	};

	return (
		<AppBar
			sx={{
				backgroundColor: colors.page,
				transition: 'all 0.5s ease-in-out',
			}}
		>
			<Toolbar
				aria-label='Main'
				component='nav'
				sx={{
					fontSize: '1.25rem',
					height: '2rem',
					justifyContent: 'space-between',
					transition: 'all 0.5s ease-in-out',
					zIndex: 10,
				}}
			>
				{/* Home button */}
				<Tooltip arrow describeChild title='Home'>
					<IconButton
						aria-label='Home'
						component={Link}
						href={ROUTES.home}
						onClick={(event: MouseEvent) =>
							handleClick(event, 'navbar_home', () => document.getElementById(PAGE_ID)?.scrollIntoView())
						}
						prefetch={prefetch}
						sx={{
							color: colors.text,
							'&:hover': { backgroundColor: colors.hover },
						}}
					>
						<HomeRoundedIcon />
					</IconButton>
				</Tooltip>

				{SECTION_LINKS.map(({ content, name }) => (
					<Tooltip key={name} arrow describeChild title={`View ${name}`}>
						<Box
							aria-label={`See ${name}`}
							component={Link}
							href={sectionHref(SECTION_IDS[name])}
							onClick={(event: MouseEvent) =>
								handleClick(event, `navbar_${name}`, () => goToSection(SECTION_IDS[name]))
							}
							prefetch={prefetch}
							sx={sectionLinkSx}
						>
							{content}
						</Box>
					</Tooltip>
				))}
			</Toolbar>
		</AppBar>
	);
}
