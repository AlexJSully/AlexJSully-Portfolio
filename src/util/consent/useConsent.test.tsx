import { act, renderHook } from '@testing-library/react';
import { ACCEPT_ALL, ESSENTIAL_ONLY, saveConsent } from '@util/consent/consentStore';
import { renderToString } from 'react-dom/server';
import { useConsent, useConsentTo } from './useConsent';

/** Prints the hook's value so server rendering can be inspected. */
function ConsentProbe() {
	return <span>{String(useConsent())}</span>;
}

/** Prints whether link icons are allowed so server rendering can be inspected. */
function LinkIconsProbe() {
	return <span>{String(useConsentTo('linkIcons'))}</span>;
}

describe('useConsent', () => {
	it('is undefined while rendering on the server', () => {
		expect(renderToString(<ConsentProbe />)).toContain('undefined');
	});

	it('is null in the browser while the visitor has not decided', () => {
		const { result } = renderHook(() => useConsent());

		expect(result.current).toBeNull();
	});

	it('re-renders with the new choices when they are saved', () => {
		const { result } = renderHook(() => useConsent());

		act(() => {
			saveConsent(ACCEPT_ALL);
		});

		expect(result.current).toEqual(ACCEPT_ALL);
	});
});

describe('useConsentTo', () => {
	it('is false while rendering on the server, even once the visitor has allowed the purpose', () => {
		saveConsent(ACCEPT_ALL);

		expect(renderToString(<LinkIconsProbe />)).toContain('false');
	});

	it('is false while the visitor has not decided', () => {
		const { result } = renderHook(() => useConsentTo('media'));

		expect(result.current).toBe(false);
	});

	it('re-renders when its own purpose changes, and not when only another does', () => {
		const render = jest.fn(() => useConsentTo('media'));
		const { result } = renderHook(render);
		render.mockClear();

		act(() => saveConsent({ ...ESSENTIAL_ONLY, analytics: true }));

		expect(render).not.toHaveBeenCalled();

		act(() => saveConsent({ ...ESSENTIAL_ONLY, media: true }));

		expect(result.current).toBe(true);
	});
});
