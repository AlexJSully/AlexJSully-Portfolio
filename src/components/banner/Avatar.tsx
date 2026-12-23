'use client';

import { logAnalyticsEvent } from '@configs/firebase';
import { ANIMATIONS, DELAYS, THRESHOLDS } from '@constants/index';
import { aaaahhhh } from '@helpers/aaaahhhh';
import { debounce } from 'lodash';
import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';

/** Interactive profile picture; hovering or clicking triggers a sneeze animation that escalates to the aaaahhhh easter egg after a threshold. */
export default function Avatar() {
	/** The number of times the profile pic has been hovered */
	const hoverProfilePic = useRef(0);
	/** The total number of sneezes */
	const totalSneeze = useRef(0);
	/** Whether or not the profile pic is sneezing */
	const sneezing = useRef(false);
	/** The timeout that shows the next sneeze frame */
	const sneezeTimeout = useRef<NodeJS.Timeout | null>(null);

	/** The sneeze images to be rendered */
	const imageList = {
		default: '/images/drawn/profile_pic_drawn.webp',
		sneeze_1: '/images/drawn/profile_pic_drawn_2.webp',
		sneeze_2: '/images/drawn/profile_pic_drawn_3.webp',
		sneeze_3: '/images/drawn/profile_pic_drawn_4.webp',
	};

	/** The image to be rendered */
	const [image, setImage] = useState(imageList['default']);

	/** Handle the sneeze animation */
	const handleTriggerSneeze = () => {
		hoverProfilePic.current += 1;

		if (hoverProfilePic.current % THRESHOLDS.SNEEZE_TRIGGER_INTERVAL === 0 && !sneezing.current) {
			totalSneeze.current += 1;

			if (totalSneeze.current >= THRESHOLDS.AAAAHHHH_TRIGGER_COUNT) {
				logAnalyticsEvent('trigger_aaaahhhh', {
					name: 'trigger_aaaahhhh',
					type: 'hover',
				});

				aaaahhhh();
			} else {
				// Prevent multiple sneezes at once
				sneezing.current = true;

				setImage(imageList[`sneeze_1`]);

				sneezeTimeout.current = setTimeout(() => {
					setImage(imageList[`sneeze_2`]);

					sneezeTimeout.current = setTimeout(() => {
						setImage(imageList[`sneeze_3`]);

						sneezeTimeout.current = setTimeout(() => {
							setImage(imageList[`default`]);

							sneezing.current = false;
						}, ANIMATIONS.SNEEZE_STAGE_3);
					}, ANIMATIONS.SNEEZE_STAGE_2);
				}, ANIMATIONS.SNEEZE_STAGE_1);

				logAnalyticsEvent('trigger_sneeze', {
					name: 'trigger_sneeze',
					type: 'hover',
				});
			}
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
