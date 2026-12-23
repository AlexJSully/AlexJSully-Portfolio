'use client';

import { logAnalyticsEvent } from '@configs/firebase';
import HomeRoundedIcon from '@mui/icons-material/HomeRounded';
import { AppBar, IconButton, Toolbar, Tooltip, Typography } from '@mui/material';
import { focusWithoutTabStop } from '@util/focusWithoutTabStop';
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
	const pathname = usePathname();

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
						onClick={(e: MouseEvent) => {
							logAnalyticsEvent('navbar_home', {
								name: 'navbar_home',
								type: 'click',
							});

							if (pathname === '/') {
								e.preventDefault();
								document.getElementById('content')?.scrollIntoView();
							}
						}}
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
					onClick={(e) => {
						logAnalyticsEvent('navbar_projects', {
							name: 'navbar_projects',
							type: 'click',
						});

						if (pathname === '/') {
							e.preventDefault();
							goToSection('projects-grid');
						}
					}}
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
					onClick={(e) => {
						logAnalyticsEvent('navbar_publications', {
							name: 'navbar_publications',
							type: 'click',
						});

						if (pathname === '/') {
							e.preventDefault();
							goToSection('publications');
						}
					}}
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
					onClick={(e) => {
						logAnalyticsEvent('navbar_socials', {
							name: 'navbar_socials',
							type: 'click',
						});

						if (pathname === '/') {
							e.preventDefault();
							goToSection('socials');
						}
					}}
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
