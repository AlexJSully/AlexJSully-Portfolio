import { doiUrl } from './doiUrl';

describe('doiUrl', () => {
	it('points at the resolver, keeping the slash inside the DOI', () => {
		expect(doiUrl('10.1111/tpj.14468')).toBe('https://doi.org/10.1111/tpj.14468');
	});
});
