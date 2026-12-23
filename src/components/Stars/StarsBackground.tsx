'use client';

import { logAnalyticsEvent } from '@configs/firebase';
import { DELAYS, MAX_STARS, THRESHOLDS } from '@constants/index';
import { Box, Fade, useMediaQuery } from '@mui/material';
import { ReactElement, useEffect, useRef, useState } from 'react';

/** One twinkle, brightening to the midpoint and back; `easing` applies between each pair of steps. */
const TWINKLE_KEYFRAMES: PropertyIndexedKeyframes = {
	easing: 'ease-in-out',
	offset: [0, 0.1, 0.2, 0.3, 0.5, 0.7, 0.8, 0.9, 1],
	opacity: [0.5, 0.7, 0.8, 0.9, 1, 0.9, 0.8, 0.7, 0.5],
};

/** Styles every star shares, set once on the sky so that a new star adds no CSS rule of its own. */
const starSx = {
	background: '#ffffff50',
	borderRadius: '50%',
	opacity: 0.5,
	position: 'absolute',
	transition: 'transform 1s',
};

/**
 * Renders a fixed starry background whose stars twinkle and occasionally shoot, or hold still for a visitor who prefers
 * reduced motion.
 *
 * Returns `null` until the first client render, since star placement depends on `window`.
 */
export default function StarsBackground(): ReactElement | null {
	// The randomness throughout is cosmetic: it keeps the field from looking tiled.

	const [stars, setStars] = useState<ReactElement[] | null>(null);
	const [fade, setFade] = useState(false);
	// The stars only render in the browser, so the query is read on the first render rather than after it.
	const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)', { noSsr: true });
	// A ref, because each star's hover handler is created once on mount and would otherwise read that render's value forever.
	const starsTriggeredRef = useRef(false);

	// Held so the pending timeout can be cleared on unmount.
	const forceAnimationTimeoutRef = useRef<NodeJS.Timeout | null>(null);
	// Part of each star's key, so a regenerated field mounts new nodes rather than reusing spent ones, whose
	// `data-star-used` and inline `shootAway` styles are set outside React and would otherwise survive.
	const generationRef = useRef(0);
	// Each star's running twinkle, so a shot can stop it.
	const twinklesRef = useRef(new WeakMap<HTMLElement, Animation>());
	// Pending timeouts that mark a shot star spent, held so they can be cleared on unmount.
	const spentTimeoutsRef = useRef(new Set<NodeJS.Timeout>());

	/**
	 * Starts a star's twinkle when React mounts it, and returns the cleanup that stops it.
	 *
	 * Runs through the Web Animations API because React listens for `animationiteration`, which makes the browser wake
	 * the main thread each time a looping CSS animation repeats.
	 */
	const startTwinkle = (star: HTMLElement, duration: number) => {
		const twinkle = star.animate(TWINKLE_KEYFRAMES, { duration, iterations: Infinity });
		twinklesRef.current.set(star, twinkle);

		return () => twinkle.cancel();
	};

	const handleStarAnimation = (e: React.MouseEvent<HTMLElement> | { target: HTMLElement }): void => {
		const target = e.target as HTMLElement;
		const shootingStarSpeed = Math.random() * 4 + 1;

		// A running twinkle would override the opacity `shootAway` animates.
		twinklesRef.current.get(target)?.cancel();
		target.style.animation = `shootAway ${shootingStarSpeed}s forwards`;
		target.style.background = '#fff90050';
		target.style.transform = `scale(${Math.random() * 2 + 1})`;

		// Marks the star spent once its animation finishes, so it is not picked again.
		const spentTimeout = setTimeout(() => {
			spentTimeoutsRef.current.delete(spentTimeout);
			target.setAttribute('data-star-used', 'true');
		}, shootingStarSpeed * 1000);
		spentTimeoutsRef.current.add(spentTimeout);
	};

	const handleForceStarAnimation = () => {
		// Stars that have not been shot yet.
		const allStars = Array.from(document.querySelectorAll('[data-testid="star"]')).filter(
			(star) => star.getAttribute('data-star-used') !== 'true',
		);

		// Needs a pool larger than the threshold to keep picking from without repeating.
		if (allStars.length > THRESHOLDS.MIN_STARS_FOR_ANIMATION) {
			const randomStar = allStars[Math.floor(Math.random() * allStars.length)] as HTMLElement;

			if (randomStar) {
				handleStarAnimation({ target: randomStar });
			}

			const randomTime = Math.random() * 5 + 1.5;

			// Clearing first prevents an orphaned timeout leaking on every recursion.
			if (forceAnimationTimeoutRef.current) {
				clearTimeout(forceAnimationTimeoutRef.current);
			}

			forceAnimationTimeoutRef.current = setTimeout(() => {
				handleForceStarAnimation();
			}, randomTime * 1000);
		} else {
			// Regenerates the field once the usable pool is exhausted, which also restarts the forced shooting.
			createStars();
		}
	};

	const createStars = () => {
		setFade(false);
		generationRef.current += 1;

		const starsArray: ReactElement[] = [];

		const screenWidth = typeof window !== 'undefined' && window?.innerWidth ? window?.innerWidth : 400;
		// Capped because star count scales with width, and an unbounded field drops frames.
		const maxStars = Math.min(screenWidth, MAX_STARS);

		const numberOfStars = Math.floor(Math.random() * (maxStars / 2)) + 10;

		for (let i = 0; i < numberOfStars; i += 1) {
			const starSize = `${Math.random() * 5 + 1}px`;

			const twinkleDuration = Math.random() * 5 * 1000;

			// No `background` here: `imageAAAAHHHH` in @helpers/aaaahhhh swaps the image of any div that sets one inline.
			const style = {
				width: starSize,
				height: starSize,
				top: `${Math.random() * 100}vh`,
				left: `${Math.random() * 100}vw`,
			};

			starsArray.push(
				<div
					key={`star-${generationRef.current}-${i}`}
					ref={(star) => (star && !reducedMotion ? startTwinkle(star, twinkleDuration) : undefined)}
					data-testid='star'
					onMouseEnter={(e) => {
						if (reducedMotion) {
							return;
						}

						if (!starsTriggeredRef.current) {
							starsTriggeredRef.current = true;
							logAnalyticsEvent('stars-triggered', {
								name: 'stars-triggered',
								type: 'hover',
							});
						}

						handleStarAnimation(e);
					}}
					style={style}
				/>,
			);
		}

		setStars(starsArray);
		setFade(true);

		if (!reducedMotion) {
			forceAnimationTimeoutRef.current = setTimeout(() => {
				handleForceStarAnimation();
			}, DELAYS.STAR_ANIMATION_INITIAL);
		}
	};

	useEffect(() => {
		// window is only available after mount.
		createStars();

		const spentTimeouts = spentTimeoutsRef.current;

		// Cleanup timeouts on unmount to prevent memory leaks
		return () => {
			if (forceAnimationTimeoutRef.current) {
				clearTimeout(forceAnimationTimeoutRef.current);
			}

			spentTimeouts.forEach((timeout) => clearTimeout(timeout));
			spentTimeouts.clear();
		};
	}, [reducedMotion]);

	return (
		stars && (
			<Fade in={fade} timeout={50}>
				<Box
					key='sky'
					aria-label='Starry background'
					component='div'
					id='sky'
					role='img'
					sx={{
						left: 0,
						position: 'fixed',
						top: 0,
						height: '100vh',
						width: '100vw',
						overflow: 'hidden',
						'& > div': starSx,
					}}
				>
					{stars}
				</Box>
			</Fade>
		)
	);
}
