import { isModifiedClick } from './isModifiedClick';

describe('isModifiedClick', () => {
	it.each([{ key: 'altKey' }, { key: 'ctrlKey' }, { key: 'metaKey' }, { key: 'shiftKey' }] as const)(
		'counts a click with $key held as modified',
		({ key }) => {
			expect(isModifiedClick(new MouseEvent('click', { [key]: true }))).toBe(true);
		},
	);

	it('does not count a plain click', () => {
		expect(isModifiedClick(new MouseEvent('click'))).toBe(false);
	});
});
