'use client';

import { ANIMATIONS, DELAYS, PROFILE_PICTURE, THRESHOLDS } from '@constants/index';
import { aaaahhhh } from '@helpers/aaaahhhh';
import { logInteraction } from '@util/logInteraction';
import { debounce } from 'lodash';
import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';

/** The frames of a sneeze in order, each with how long it shows in milliseconds. */
const SNEEZE_FRAMES = [
	{ src: '/images/drawn/profile_pic_drawn_2.webp', duration: ANIMATIONS.SNEEZE_STAGE_1 },
	{ src: '/images/drawn/profile_pic_drawn_3.webp', duration: ANIMATIONS.SNEEZE_STAGE_2 },
	{ src: '/images/drawn/profile_pic_drawn_4.webp', duration: ANIMATIONS.SNEEZE_STAGE_3 },
];

/** Interactive profile picture; hovering or clicking triggers a sneeze animation that escalates to the aaaahhhh easter egg after a threshold. */
export default function Avatar() {
	/** The number of times the profile pic has been hovered */
	const hoverProfilePic = useRef(0);
	/** The total number of sneezes */
	const totalSneeze = useRef(0);
	/** The timeout that shows the next sneeze frame, or `null` while the profile pic is not sneezing */
	const sneezeTimeout = useRef<NodeJS.Timeout | null>(null);

	/** The image to be rendered */
	const [image, setImage] = useState<string>(PROFILE_PICTURE);

	/** Shows a sneeze frame and schedules the next, returning to the resting image after the last */
	const showSneezeFrame = (index: number) => {
		if (index === SNEEZE_FRAMES.length) {
			setImage(PROFILE_PICTURE);
			sneezeTimeout.current = null;

			return;
		}

		const { duration, src } = SNEEZE_FRAMES[index];
		setImage(src);
		sneezeTimeout.current = setTimeout(() => showSneezeFrame(index + 1), duration);
	};

	/** Handle the sneeze animation */
	const handleTriggerSneeze = () => {
		hoverProfilePic.current += 1;

		if (hoverProfilePic.current % THRESHOLDS.SNEEZE_TRIGGER_INTERVAL !== 0 || sneezeTimeout.current) {
			return;
		}

		totalSneeze.current += 1;

		if (totalSneeze.current >= THRESHOLDS.AAAAHHHH_TRIGGER_COUNT) {
			logInteraction('trigger_aaaahhhh', 'hover');
			aaaahhhh();
		} else {
			showSneezeFrame(0);
			logInteraction('trigger_sneeze', 'hover');
		}
	};

	/** Debounce the sneeze animation */
	// Created once: a fresh debounce per render would let each sneeze frame's re-render cancel a hover still pending.
	const [debounceSneeze] = useState(() => debounce(handleTriggerSneeze, DELAYS.AVATAR_SNEEZE_DEBOUNCE));

	// Cleanup the debounce and any sneeze in progress on unmount
	useEffect(() => {
		return () => {
			debounceSneeze.cancel();

			if (sneezeTimeout.current) {
				clearTimeout(sneezeTimeout.current);
			}
		};
	}, [debounceSneeze]);

	return (
		<Image
			alt='Alexander Sullivan head drawn and stylized'
			aria-label='Profile Picture for Alexander Sullivan'
			data-testid='profile_pic'
			fetchPriority='high'
			height={500}
			loading='eager'
			onClick={debounceSneeze}
			onMouseEnter={debounceSneeze}
			src={image}
			style={{
				borderRadius: '50%',
				marginTop: '2rem',
				maxHeight: 'min(40vw, 40vh, 300px)',
				maxWidth: 'min(40vw, 40vh, 300px)',
				position: 'relative',
				zIndex: 1,
			}}
			width={500}
		/>
	);
}
