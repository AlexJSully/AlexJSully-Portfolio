// The made-up data that the boxes of a diagram show, and its checks.
import { listOf } from './checker.mjs';

/** The most lines in one box, and the most characters in a line. */
export const SAMPLE = { lines: 8, characters: 36 };

/** A character that takes the room of two others in a sample. */
const WIDE_CHARACTER =
	/[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\uff01-\uff60]/gu;

/** Checks one line of made-up data, which has to look in the picture as it is written. */
function checkSampleLine(check, line, path) {
	if (!check.text(line, path, SAMPLE.characters)) {
		return;
	}

	const room = line.replace(WIDE_CHARACTER, 'xx').length;

	if (/[\r\n]/.test(line)) {
		check.add(path, 'holds a line break: make each line an item of its own');
	}

	if (line.includes('\t')) {
		check.add(path, 'holds a tab: indent with spaces');
	}

	if (room > SAMPLE.characters) {
		check.add(
			path,
			`takes the room of ${room} characters, and the limit is ${SAMPLE.characters}, because a Chinese, Japanese or Korean character counts as two`,
		);
	}
}

/**
 * Checks the made-up data in the boxes of a diagram.
 *
 * @param {import('./checker.mjs').Checker} check Collects the problems.
 * @param {{ nodes: object[] } | undefined} graph The diagram.
 * @param {string} path Its path in the data.
 */
export function checkSamples(check, graph, path) {
	const nodes = listOf(graph?.nodes);

	nodes.forEach((node, index) => {
		if (node?.sample === undefined) {
			return;
		}

		const at = `${path}.nodes[${index}].sample`;

		if (node.shape === 'decision') {
			check.add(at, 'does not fit in a decision: show the data in the box before or after it');
		}

		check
			.list(node.sample, at, 1, SAMPLE.lines)
			.forEach((line, position) => checkSampleLine(check, line, `${at}[${position}]`));
	});
}
