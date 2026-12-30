// The sites on which those who make a language, a standard or a tool describe it themselves.

/** Whose documentation each site holds, by its name. A site below one of these belongs to it as well. */
const OWNERS = {
	'angular.dev': 'Angular',
	'apache.org': 'the Apache Software Foundation',
	'cloud.google.com': 'Google Cloud',
	'code.visualstudio.com': 'Visual Studio Code',
	'dev.mysql.com': 'MySQL',
	'developer.android.com': 'Android',
	'developer.apple.com': 'Apple',
	'developer.hashicorp.com': 'HashiCorp',
	'developer.mozilla.org': 'MDN',
	'developers.google.com': 'Google',
	'doc.rust-lang.org': 'Rust',
	'docs.aws.amazon.com': 'Amazon Web Services',
	'docs.cypress.io': 'Cypress',
	'docs.docker.com': 'Docker',
	'docs.github.com': 'GitHub',
	'docs.npmjs.com': 'npm',
	'docs.oracle.com': 'Oracle',
	'docs.pytest.org': 'pytest',
	'docs.python.org': 'Python',
	'docs.ruby-lang.org': 'Ruby',
	'docs.swift.org': 'Swift',
	'firebase.google.com': 'Firebase',
	'git-scm.com': 'Git',
	'go.dev': 'Go',
	'graphql.org': 'GraphQL',
	'grpc.io': 'gRPC',
	'hl7.org': 'HL7',
	'ietf.org': 'the IETF',
	'jestjs.io': 'Jest',
	'json-schema.org': 'JSON Schema',
	'kotlinlang.org': 'Kotlin',
	'kubernetes.io': 'Kubernetes',
	'learn.microsoft.com': 'Microsoft',
	'nextjs.org': 'Next.js',
	'nist.gov': 'NIST',
	'nodejs.org': 'Node.js',
	'opentelemetry.io': 'OpenTelemetry',
	'owasp.org': 'OWASP',
	'playwright.dev': 'Playwright',
	'postgresql.org': 'PostgreSQL',
	'protobuf.dev': 'Protocol Buffers',
	'rabbitmq.com': 'RabbitMQ',
	'react.dev': 'React',
	'redis.io': 'Redis',
	'rfc-editor.org': 'the RFC Editor',
	'spec.openapis.org': 'the OpenAPI Initiative',
	'sqlite.org': 'SQLite',
	'support.google.com': 'Google',
	'svelte.dev': 'Svelte',
	'tc39.es': 'TC39',
	'typescriptlang.org': 'TypeScript',
	'unicode.org': 'Unicode',
	'vitest.dev': 'Vitest',
	'vuejs.org': 'Vue',
	'w3.org': 'the W3C',
	'web.dev': 'web.dev',
	'whatwg.org': 'the WHATWG',
};

/**
 * The parts of these sites on which others write as well, such as a forum, the archive of a mailing list, the pages of a
 * person, or the packages that anyone publishes.
 */
const OPEN_PLACE = new RegExp(
	[
		String.raw`^(?:bugs|bz|community|cwiki|discuss|forums?|home|issues|lists|mail|mail-archives|mailarchive|people|wiki)\.`,
		String.raw`^pkg\.go\.dev\/(?!golang\.org\/)[^/]*\.`,
		String.raw`^[^/]+\/(?:list|play|playground)(?:\/|$)`,
		String.raw`\/(?:answers|community|discussions|forums?|message-id|questions|threads?)(?:\/|$)`,
	].join('|'),
	'i',
);

/** A site that has none of these parts, and that describes some of them. */
const NEVER_OPEN = 'docs.github.com';

/** Sites on which everybody writes, so that naming one of them vouches for nobody's page there. */
const SHARED = ['github.com', 'gitlab.com', 'www.npmjs.com', 'medium.com', 'stackoverflow.com'];

/**
 * Returns whose documentation an address leads to.
 *
 * @param {string} address The address.
 * @returns {string | undefined} The name, or `undefined` for a site that is not on the list and for a part of one on
 *     which everybody writes.
 */
export function ownerOf(address) {
	const { hostname, pathname } = new URL(address);
	const site = Object.keys(OWNERS).find((name) => hostname === name || hostname.endsWith(`.${name}`));

	return hostname !== NEVER_OPEN && OPEN_PLACE.test(`${hostname}${pathname}`) ? undefined : OWNERS[site];
}

/**
 * Lists an address and every one above it, up to its site, unless that is one on which everybody writes.
 *
 * @param {string} address The address.
 * @returns {string[]} The addresses, the longest first.
 */
export function addressesAbove(address) {
	const { origin, hostname, pathname } = new URL(address);
	const folders = pathname.split('/').filter(Boolean);
	const paths = folders.map((_, index) => `${origin}/${folders.slice(0, folders.length - index).join('/')}`);

	return SHARED.includes(hostname) ? paths.slice(0, -1) : [...paths, origin];
}
