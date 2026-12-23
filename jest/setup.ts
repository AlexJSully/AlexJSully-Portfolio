import '@testing-library/jest-dom';

// Polyfills for Node.js environment
if (typeof global.TextEncoder === 'undefined') {
	global.TextEncoder = require('node:util').TextEncoder;
}
if (typeof global.TextDecoder === 'undefined') {
	global.TextDecoder = require('node:util').TextDecoder;
}

// Browser APIs jsdom omits, as stand-ins that do nothing until a test spies on them. next/link looks for
// IntersectionObserver when its module loads, so a test file is too late to add it.
if (typeof window !== 'undefined') {
	window.Element.prototype.animate = () => ({ cancel: () => {} }) as Animation;
	window.IntersectionObserver = class {
		disconnect() {}
		observe() {}
		takeRecords() {
			return [];
		}
		unobserve() {}
	} as unknown as typeof IntersectionObserver;
	window.matchMedia = (media) =>
		({
			addEventListener: () => {},
			matches: false,
			media,
			removeEventListener: () => {},
		}) as unknown as MediaQueryList;
}

// Every test starts without cookies, so a consent choice saved by one test never leaks into the next.
afterEach(() => {
	if (typeof document === 'undefined') {
		return;
	}

	for (const pair of document.cookie.split(';')) {
		const name = pair.trim().split('=')[0];
		if (name) {
			document.cookie = `${name}=; max-age=0; path=/`;
		}
	}
});
