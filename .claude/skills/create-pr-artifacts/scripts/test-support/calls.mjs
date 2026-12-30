// Synthetic network calls for tests.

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
	isUnknown: false,
	whole: rest.sent ?? '',
	...rest,
});
