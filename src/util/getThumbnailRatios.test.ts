import projects from '@data/projects';
import { getThumbnailRatios } from './getThumbnailRatios';

describe('getThumbnailRatios', () => {
	afterEach(() => {
		jest.restoreAllMocks();
	});

	it('returns a ratio for every project', async () => {
		const ratios = await getThumbnailRatios();

		expect(Object.keys(ratios)).toEqual(projects.map(({ id }) => id));
		expect(Object.values(ratios).every((ratio) => ratio > 0)).toBe(true);
	});

	it.each([
		{ expected: 1200 / 630, id: 'verily-me', shape: 'wide' },
		{ expected: 1, id: 'scigrade', shape: 'square' },
	])('reads the $shape $id thumbnail as its width over its height', async ({ expected, id }) => {
		expect((await getThumbnailRatios())[id]).toBeCloseTo(expected);
	});

	it('rejects, naming the project, when a project has no thumbnail file', async () => {
		jest.replaceProperty(projects[0], 'id', 'no-such-project');

		await expect(getThumbnailRatios()).rejects.toThrow('Could not read the thumbnail of project "no-such-project"');
	});
});
