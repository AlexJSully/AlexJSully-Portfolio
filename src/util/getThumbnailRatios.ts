import projects from '@data/projects';
import path from 'node:path';
import 'server-only';
import sharp from 'sharp';

/**
 * Returns the width over height of each project's thumbnail file, keyed by project ID. Rejects when a project has no
 * readable thumbnail.
 */
export async function getThumbnailRatios(): Promise<Record<string, number>> {
	const entries = await Promise.all(
		projects.map(async ({ id }) => {
			const file = path.join(process.cwd(), 'public', 'images', 'projects', id, 'thumbnail.webp');
			const { height, width } = await sharp(file).metadata();

			return [id, width / height] as const;
		}),
	);

	return Object.fromEntries(entries);
}
