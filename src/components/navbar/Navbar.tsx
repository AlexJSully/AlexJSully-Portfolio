'use client';

import { logAnalyticsEvent } from '@configs/firebase';
import HomeRoundedIcon from '@mui/icons-material/HomeRounded';
import { AppBar, IconButton, Toolbar, Tooltip, Typography } from '@mui/material';
import { focusWithoutTabStop } from '@util/focusWithoutTabStop';
import { isModifiedClick } from '@util/isModifiedClick';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { MouseEvent } from 'react';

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
	const isHome = usePathname() === '/';
	/** Off on the home page, which these links would otherwise download a second time */
	const prefetch = isHome ? false : 'auto';

	/** Logs a link's click and, on the home page, goes to its section instead of following it */
	const handleClick = (event: MouseEvent, eventName: string, goToTarget: () => void) => {
		logAnalyticsEvent(eventName, {
			name: eventName,
			type: 'click',
		});

		if (isHome && !isModifiedClick(event)) {
			event.preventDefault();
			goToTarget();
		}
	};

	return (
		<AppBar
			sx={{
				backgroundColor: '#131518',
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
						href='/'
						onClick={(event: MouseEvent) =>
							handleClick(event, 'navbar_home', () =>
								document.getElementById('content')?.scrollIntoView(),
							)
						}
						prefetch={prefetch}
						sx={{
							color: 'white',
							// A faint dark hover tint, since the dark palette's default is a light tint.
							'&:hover': {
								backgroundColor: 'rgba(0, 0, 0, 0.04)',
							},
						}}
					>
						<HomeRoundedIcon />
					</IconButton>
				</Tooltip>

				{/* Projects */}
				<Link
					aria-label='See projects'
					href='/#projects-grid'
					onClick={(event: MouseEvent) =>
						handleClick(event, 'navbar_projects', () => goToSection('projects-grid'))
					}
					prefetch={prefetch}
					style={{
						color: 'inherit',
						textDecoration: 'none',
					}}
				>
					<Tooltip arrow describeChild title='View projects'>
						<Typography>Projects</Typography>
					</Tooltip>
				</Link>

				{/* Publications */}
				<Link
					aria-label='See publications'
					href='/#publications'
					onClick={(event: MouseEvent) =>
						handleClick(event, 'navbar_publications', () => goToSection('publications'))
					}
					prefetch={prefetch}
					style={{
						color: 'inherit',
						textDecoration: 'none',
					}}
				>
					<Tooltip arrow describeChild title='View publications'>
						<Typography>Publications</Typography>
					</Tooltip>
				</Link>

				{/* Socials */}
				<Link
					aria-label='See socials'
					href='/#socials'
					onClick={(event: MouseEvent) => handleClick(event, 'navbar_socials', () => goToSection('socials'))}
					prefetch={prefetch}
					style={{
						color: 'inherit',
						textDecoration: 'none',
					}}
				>
					<Typography>
						<Image
							alt='Logo'
							height={24}
							src='/images/drawn/profile_pic_drawn.webp'
							style={{
								borderRadius: '50%',
								filter: 'drop-shadow(0px 4px 4px rgba(0, 0, 0, 0.25))',
								marginRight: '1rem',
								verticalAlign: 'middle',
							}}
							width={24}
						/>
					</Typography>
				</Link>
			</Toolbar>
		</AppBar>
	);
}
