import profile from '@data/profile';
import { colors } from '@styles/tokens';
import type { MetadataRoute } from 'next';

/** Widths, in pixels, of the square `android-chrome` icons in `public/icon/`. */
const ICON_SIZES = [36, 48, 72, 96, 144, 192, 256, 384, 512];

/** Widths, in pixels, of the square icons in `public/icon/` that a launcher may crop to its own shape. */
const MASKABLE_ICON_SIZES = [48, 72, 96, 128, 192, 384, 512];

/** Generates the PWA web app manifest served at /manifest.webmanifest. */
export default function manifest(): MetadataRoute.Manifest {
	return {
		name: "Alexander Sullivan's Portfolio",
		short_name: "Alexander Sullivan's Portfolio",
		description: `Portfolio showcase for ${profile.name}.`,
		start_url: '/',
		display: 'standalone',
		background_color: colors.page,
		theme_color: colors.page,
		orientation: 'any',
		scope: '/',
		lang: 'en',
		dir: 'ltr',
		id: '/',
		display_override: ['standalone', 'minimal-ui', 'window-controls-overlay'],
		launch_handler: {
			client_mode: ['focus-existing', 'auto'],
		},
		prefer_related_applications: false,
		icons: [
			...ICON_SIZES.map((size) => ({
				src: `/icon/android-chrome-${size}x${size}.png`,
				sizes: `${size}x${size}`,
				type: 'image/png',
			})),
			...MASKABLE_ICON_SIZES.map((size) => ({
				src: `/icon/maskable_icon_x${size}.png`,
				sizes: `${size}x${size}`,
				type: 'image/png',
				purpose: 'maskable' as const,
			})),
			{
				src: '/icon/maskable_icon.png',
				sizes: 'any',
				type: 'image/png',
				purpose: 'any',
			},
		],
		screenshots: [
			{
				src: '/icon/screenshot1.webp',
				label: 'Landing page',
				form_factor: 'wide',
				sizes: '1280x800',
				type: 'image/webp',
			},
			{
				src: '/icon/screenshot2.webp',
				label: 'Mobile landing page',
				form_factor: 'narrow',
				sizes: '1072x1930',
				type: 'image/webp',
			},
			{
				src: '/icon/screenshot3.webp',
				label: 'Current and previous projects and experiences',
				sizes: '1600x1089',
				type: 'image/webp',
			},
		],
		categories: [
			'bioinformatics',
			'business',
			'education',
			'entertainment',
			'finance',
			'games',
			'health',
			'lifestyle',
			'medical',
			'personal',
			'personalization',
			'portfolio',
			'productivity',
			'research',
			'resume',
			'science',
			'social',
			'video games',
			'virtual reality',
			'website',
		],
	};
}
