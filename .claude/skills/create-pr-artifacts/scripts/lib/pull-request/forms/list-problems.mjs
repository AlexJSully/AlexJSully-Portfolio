// Prints the mistakes in the data, each once with all its places, which keeps a long list readable.

/**
 * Lists mistakes for whoever has to correct them.
 *
 * @param {string[]} problems The mistakes, each starting with the path of its value.
 * @returns {string} A line for each mistake, which names every value that has it.
 */
export function listProblems(problems) {
	const places = new Map();

	for (const problem of problems) {
		const [, path, message = problem] = /^(\S+): ([\s\S]*)$/.exec(problem) ?? [];

		places.set(message, [...(places.get(message) ?? []), ...(path ? [path] : [])]);
	}

	return [...places]
		.map(([message, paths]) => `- ${paths.length > 0 ? `${paths.join(', ')}: ` : ''}${message}`)
		.join('\n');
}
