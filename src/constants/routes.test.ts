import { sectionHref } from './routes';

describe('sectionHref', () => {
	it('links to the fragment on the home page, so the link works from any page', () => {
		expect(sectionHref('contact')).toBe('/#contact');
	});
});
