import projects from '@data/projects';
import path from 'node:path';
import 'server-only';
import sharp from 'sharp';

/**
 * Returns the width over height of each project's thumbnail file, keyed by project ID. Rejects, naming the project, when
 * one has no readable thumbnail.
 */
export async function getThumbnailRatios(): Promise<Record<string, number>> {
	const entries = await Promise.all(
		projects.map(async ({ id }) => {
			const file = path.join(process.cwd(), 'public', 'images', 'projects', id, 'thumbnail.webp');

			try {
				const { height, width } = await sharp(file).metadata();

				return [id, width / height] as const;
			} catch (cause) {
				// sharp leaves the path out of some errors when it reads several files at once.
				throw new Error(`Could not read the thumbnail of project "${id}"`, { cause });
			}
		}),
	);

	return Object.fromEntries(entries);
}
