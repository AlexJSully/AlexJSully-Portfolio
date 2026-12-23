// Shortens commit SHAs for people to read.

/** Returns the short form of a commit SHA. */
export function shortSha(sha) {
	return sha.slice(0, 7);
}
