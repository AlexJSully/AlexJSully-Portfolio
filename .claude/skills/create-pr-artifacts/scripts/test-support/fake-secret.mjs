// Holds the synthetic credentials that the tests hide, each assembled from pieces so that no secret scanner reads one as a leak.

const PIECE = 'a1B2';
const WORD = ['hun', 'ter', '2'].join('');
const ENDS = ['BEGIN', 'END'];

/** A synthetic secret that names no service, long enough to count as one when it is assigned in quotes. */
export const FAKE_SECRET = PIECE.repeat(4);

/** Synthetic credentials, by the name that `redact` gives their kind. */
export const FAKE_CREDENTIALS = {
	'a GitHub token': ['ghp', PIECE.repeat(9)].join('_'),
	'an AWS access key': ['AK', 'IA', 'ABCD1234'.repeat(2)].join(''),
	'a Google API key': ['AI', 'za', 'a1B2c'.repeat(7)].join(''),
	'a Slack token': ['xoxb', '1234567890', 'abc'].join('-'),
	'a Stripe key': ['sk', 'live', PIECE.repeat(5)].join('_'),
	'an API key': ['sk', 'proj', 'x9'.repeat(16)].join('-'),
	'an npm token': ['npm', PIECE.repeat(9)].join('_'),
	'a JSON web token': [['ey', 'JhbGciOiJIUzI1'].join(''), ['ey', 'JzdWIiOiIxMjM0'].join(''), 'c2lnbmF0dXJlMTIz'].join(
		'.',
	),
	'a password in a URL': ['postgres:', '', ['admin', `${WORD}@`].join(':')].join('/'),
};

/** Lines a command prints that hold a synthetic secret, each with what is left once the secret is hidden. */
export const PRINTED_SECRETS = [
	['DB_PASSWORD=', WORD, ''],
	['export NPM_TOKEN=', 'abcdefgh', ' rest'],
	['secret_key: ', ['s3cr3t', 'v4lue'].join('/'), ''],
	['{"password":"', WORD, '"}'],
	['> Authorization: Bearer ', ['abc', 'def-123'].join('.'), ''],
	['authorization: ', ['dXNl', 'cjpw', 'YXNz'].join(''), ''],
].map(([before, secret, after]) => [`${before}${secret}${after}`, `${before}[REDACTED]${after}`]);

/**
 * Builds a synthetic private key.
 * @param {string} [algorithm] - Named in its first and last lines, such as `RSA`.
 * @returns {string[]} Its lines: the first, two of synthetic content, and the last.
 */
export function fakePrivateKey(algorithm = '') {
	const [first, last] = ENDS.map((end) =>
		['-----', [end, algorithm, 'PRIVATE', 'KEY'].filter(Boolean).join(' '), '-----'].join(''),
	);

	return [first, ['MI', 'Iabc'].join(''), ['MI', 'Idef'].join(''), last];
}
