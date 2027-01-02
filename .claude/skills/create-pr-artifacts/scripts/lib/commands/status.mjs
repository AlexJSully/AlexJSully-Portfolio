// Says what is done in a run and which command comes next, for an agent that lost its place.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describeWrong } from '../audit/audit.mjs';
import { auditFiles } from '../audit/questions.mjs';
import { DATA, PARTS_FOLDER, readDataFile } from '../core/data-file.mjs';
import { SAFETY } from '../core/run-state.mjs';
import { settle } from '../pull-request/applicability.mjs';
import { validateChange } from '../pull-request/validate-data.mjs';
import { sumOf } from '../records/record.mjs';

/** Returns the link of an artifact, when the file that is ready now is the one behind it. */
const linkOf = (name, { results, published = {} }) =>
	results[name]?.status === 'ready' && published[name]?.sum === results[name].sums?.file
		? published[name]?.url
		: undefined;

/** Says how far one artifact is. */
function describeArtifact(name, form, run) {
	const { status, file, reason } = run.results[name] ?? {};
	const link = linkOf(name, run);

	if (link) {
		return `published, ${link}`;
	}

	if (!form) {
		return 'no form yet';
	}

	if (form.skip) {
		return `skipped, because: ${form.skip}`;
	}

	return (
		{
			ready: `ready, in ${file}`,
			draft: 'a draft, which waits for its audit',
			failed: `failed: ${reason}`,
			stopped: `stopped: ${reason}`,
		}[status] ?? 'filled in'
	);
}

/** Returns the next step, once every artifact has a form. */
function nextStep(run, text) {
	const { dir, results, builtFrom } = run;
	const all = Object.values(results);
	const named = (wanted) => Object.keys(results).filter((name) => results[name].status === wanted);

	if (all.length === 0) {
		return `build --run "${dir}"`;
	}

	if (sumOf(text) !== builtFrom) {
		return `the data changed after the last build, so: build --run "${dir}"`;
	}

	if (describeWrong(run).length > 0) {
		return `correct what the audit found wrong, which this prints: audit --run "${dir}"`;
	}

	if (named('draft').length > 0) {
		const { questions, answers } = auditFiles(dir);

		return existsSync(answers) ? `audit --run "${dir}"` : `answer ${questions}, then: audit --run "${dir}"`;
	}

	const left = named('ready').filter((name) => !linkOf(name, run));

	if (left.length > 0) {
		return `show the user what is ready. publish --run "${dir}" changes nothing at first, and prints what to ask them.`;
	}

	return named('ready').length > 0
		? 'give the user the links, and go on with the rest of what they asked for.'
		: 'nothing is ready. Tell the user why for each.';
}

/**
 * Describes how far a run is.
 *
 * @param {Record<string, any>} run The run.
 * @returns {string} A line for each artifact, and the next command.
 */
export function status(run) {
	const { dir, url, verdicts, measuredCalls } = run;
	const about = `Pull request: ${url ?? `${run.repo}#${run.number}`}\nRun folder: ${dir}`;
	const say = (...lines) => [about, ...lines, '', SAFETY].join('\n');

	if (!existsSync(join(dir, DATA))) {
		return say(
			`Next: write ${join(dir, DATA)}. Read ${join(dir, 'description.md')} and ${join(dir, 'diff.patch')} for it. Its form: forms --run "${dir}" --only change`,
		);
	}

	const { text, data } = readDataFile(run);

	if (validateChange(data, run).length > 0) {
		return say(`Next: correct \`change\` in ${join(dir, DATA)}, then: forms --run "${dir}"`);
	}

	const settled = settle(verdicts, data.change, measuredCalls);
	const names = Object.keys(settled).filter((name) => settled[name].applies || data[name]);
	const missing = names.filter((name) => !data[name]);

	return say(
		...names.map((name) => `- ${name}: ${describeArtifact(name, data[name], run)}`),
		missing.length > 0
			? `Next: fill in what is missing, each in a file of its own in ${join(dir, PARTS_FOLDER)}. The forms: forms --run "${dir}" --only ${missing.join(',')}`
			: `Next: ${nextStep(run, text)}`,
	);
}
