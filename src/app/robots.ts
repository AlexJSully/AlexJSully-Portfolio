import { ROUTES } from '@constants/routes';
import { absoluteUrl } from '@util/url/absoluteUrl';
import { MetadataRoute } from 'next';

/** Generates /robots.txt allowing all crawlers and pointing to the sitemap. */
export default function robots(): MetadataRoute.Robots {
	return {
		rules: {
			userAgent: '*',
			allow: '/',
		},
		sitemap: absoluteUrl(ROUTES.sitemap),
	};
}
