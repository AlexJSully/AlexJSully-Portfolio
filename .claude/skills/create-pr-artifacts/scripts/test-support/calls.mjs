// Made-up network calls for tests.

/** One answered call of 10 ms, unless said otherwise. */
export const madeCall = (path, start, rest = {}) => ({
	service: 'Rates',
	method: 'GET',
	path,
	sent: '',
	content: '',
	headers: {},
	start,
	end: start + 10,
	status: 200,
	ended: 'answered',
	bytesSent: 0,
	bytesReceived: 5,
	isUnknown: false,
	...rest,
});

/** A pull request for a page. */
export const PULL = {
	repo: 'o/r',
	number: 7,
	title: 'x',
	baseRef: 'main',
	baseSha: 'a'.repeat(40),
	headSha: 'b'.repeat(40),
};
