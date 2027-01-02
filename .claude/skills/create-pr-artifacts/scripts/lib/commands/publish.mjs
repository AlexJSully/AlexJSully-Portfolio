// Publishes the finished artifacts to the pull request, after a last check of each.
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { problemsOf } from '../audit/audit.mjs';
import { CliError, EXIT } from '../core/cli-error.mjs';
import { readDataFile } from '../core/data-file.mjs';
import { shortSha } from '../core/text/short-sha.mjs';
import { changeGitHub, currentHead, firstLine, runGh } from '../pull-request/github.mjs';
import { sumOf } from '../records/record.mjs';

/** Reads the line that `gh pr-artifact publish` prints for one artifact. */
function parseOutcome(stdout) {
	const [status, number, , , reason] = stdout.trim().split('\t');

	return { status, number, reason };
}

/** Publishes one artifact, reads it back, and returns its address. */
async function publishOne(run, name, { file, video }, { gh, change }) {
	const target = ['--repo', run.repo, '--commit', run.headSha];
	const source = ['--name', name, '--body-file', basename(file)];
	const type = file.endsWith('.html') ? ['--type', 'embedded_html'] : ['--type', 'generic'];
	const attach = video ? ['--attach', basename(video)] : [];
	const args = ['pr-artifact', 'publish', String(run.number), ...target, ...source, ...type, ...attach];
	// An attachment's path is relative to the folder of finished files.
	const { status: exitCode, stdout, stderr } = await change(args, { cwd: join(run.dir, 'out') });
	const outcome = parseOutcome(stdout);

	if (exitCode !== 0) {
		const saved = outcome.number ? ` GitHub saved artifact ${outcome.number} without everything in it.` : '';

		throw new CliError(`${outcome.reason || firstLine(stderr)}.${saved}`);
	}

	const view = await gh([
		'pr-artifact',
		'view',
		String(run.number),
		outcome.number,
		'--repo',
		run.repo,
		'--json',
		'url,commitOid',
	]);

	if (view.status !== 0) {
		throw new CliError(
			`it was ${outcome.status} as artifact ${outcome.number}, but could not be read back: ${firstLine(view.stderr)}`,
		);
	}

	const { url, commitOid } = JSON.parse(view.stdout);

	if (commitOid !== run.headSha) {
		throw new CliError(`${url} is tied to commit ${commitOid || 'none'} instead of ${run.headSha}`);
	}

	return { status: outcome.status, url };
}

/** Throws when the data is not what the last build that finished was made from, because the pages can still say the old. */
function checkBuiltFrom(run) {
	const { place, text } = readDataFile(run);

	if (sumOf(text) !== run.builtFrom) {
		throw new CliError(
			`Nothing was published, because ${place} changed after the last build that finished. Run build and audit again.`,
			EXIT.usage,
		);
	}
}

/** Throws when a finished file is missing, is not what the audit finished, or may not be published. */
function checkAgain(name, { file, video, sums = {} }) {
	if (!existsSync(file) || (video && !existsSync(video))) {
		throw new CliError(`The files of ${name} are gone. Run build again.`);
	}

	const changed = [
		[file, sums.file],
		[video, sums.video],
	].filter(([path, sum]) => path && sumOf(readFileSync(path)) !== sum);

	if (changed.length > 0) {
		throw new CliError(
			`Nothing was published, because ${changed.map(([path]) => basename(path)).join(' and ')} changed after the audit. Correct the data file, and run build and audit again.`,
		);
	}

	const problems = problemsOf(file, readFileSync(file, 'utf8'));

	if (problems.length > 0) {
		throw new CliError(`Nothing was published, because ${name} ${problems.join(', and ')}.`);
	}
}

/** Says what publishing would change, for the user to decide on. */
function describeOffer({ dir, url }, chosen, only) {
	const files = chosen.map(
		([name, { file, video }]) => `- ${name}: ${file}${video ? `, with ${basename(video)}` : ''}`,
	);
	const options = [`--run "${dir}"`, ...(only ? [`--only ${only.join(',')}`] : []), '--yes'].join(' ');

	return [
		`Nothing was published yet. Show the user this list, and ask whether to add it to the Artifacts tab of ${url}, also when they asked for that before:`,
		...files,
		'The description, the comments and the commits stay as they are.',
		`Only after their yes to this question: publish ${options}`,
	].join('\n');
}

/**
 * Publishes the finished artifacts, once the user agreed to the list that a first call prints.
 *
 * @param {Record<string, any>} run The run.
 * @param {{ yes?: boolean, only?: string[] }} options Whether the user agreed, and to which artifacts when not to all.
 * @param {{ gh?: import('../pull-request/github.mjs').Gh, change?: import('../pull-request/github.mjs').Gh }} [services]
 *     Replacements for what reads GitHub, and for what changes it.
 * @returns {Promise<{ name: string, url?: string, status: string, problem?: string }[]>} What happened to each.
 * @throws {CliError} When a named artifact or none is ready, when `yes` is missing or this list was not offered before, when a file has a problem, or when the pull
 *     request moved.
 */
export async function publish(run, { yes = false, only }, { gh = runGh, change = changeGitHub } = {}) {
	const ready = Object.entries(run.results).filter(([, { status }]) => status === 'ready');
	const unknown = (only ?? []).filter((name) => !ready.some(([known]) => known === name));

	if (unknown.length > 0) {
		throw new CliError(
			`Not ready to publish: ${unknown.join(', ')}. Ready: ${ready.map(([name]) => name).join(', ') || 'nothing'}`,
			EXIT.usage,
		);
	}

	const chosen = ready.filter(([name]) => !only || only.includes(name));

	if (chosen.length === 0) {
		throw new CliError('Nothing is ready to publish. Run build and audit first.', EXIT.usage);
	}

	checkBuiltFrom(run);

	const offer = sumOf(JSON.stringify(chosen.map(([name, { sums }]) => [name, sums])));

	if (!yes || run.offered !== offer) {
		run.offered = offer;

		throw new CliError(describeOffer(run, chosen, only), EXIT.needsApproval);
	}

	// A yes counts for one attempt, also for one that fails.
	delete run.offered;
	chosen.forEach(([name, result]) => checkAgain(name, result));

	const head = await currentHead(run.repo, run.number, gh);

	if (head !== run.headSha) {
		throw new CliError(
			`The pull request moved from ${shortSha(run.headSha)} to ${shortSha(head)}, so these artifacts are out of date. Start again with \`collect\`.`,
			EXIT.headMoved,
		);
	}

	const outcomes = [];

	for (const [name, result] of chosen) {
		try {
			outcomes.push({ name, ...(await publishOne(run, name, result, { gh, change })) });
		} catch (error) {
			if (!(error instanceof CliError)) {
				throw error;
			}

			outcomes.push({ name, status: 'failed', problem: error.message });
		}
	}

	// A later look at the run finds the links here.
	run.published = {
		...run.published,
		...Object.fromEntries(
			outcomes
				.filter(({ url }) => url)
				.map(({ name, url }) => [name, { url, sum: run.results[name].sums?.file }]),
		),
	};

	return outcomes;
}
