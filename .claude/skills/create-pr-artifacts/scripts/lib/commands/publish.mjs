// Publishes the finished artifacts to the pull request, after a last check of each.
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { CliError, EXIT } from '../core/cli-error.mjs';
import { pageProblems, privateValueProblems } from '../core/guard.mjs';
import { run as runProcess } from '../core/processes.mjs';
import { currentHead } from '../pull-request/github.mjs';

/** Runs `gh` in the folder of finished files, where an attachment's relative path resolves. */
const runGh = (args, options) => runProcess('gh', args, options);

/** Reads the line that `gh pr-artifact publish` prints for one artifact. */
function parseOutcome(stdout) {
	const [status, number, , , reason] = stdout.trim().split('\t');

	return { status, number, reason };
}

/** Publishes one artifact, reads it back, and returns its address. */
async function publishOne(run, name, { file, video }, gh) {
	const target = ['--repo', run.repo, '--commit', run.headSha];
	const source = ['--name', name, '--body-file', basename(file)];
	const type = file.endsWith('.html') ? ['--type', 'embedded_html'] : ['--type', 'generic'];
	const attach = video ? ['--attach', basename(video)] : [];
	const args = ['pr-artifact', 'publish', String(run.number), ...target, ...source, ...type, ...attach];
	const { status: exitCode, stdout, stderr } = await gh(args, { cwd: join(run.dir, 'out') });
	const outcome = parseOutcome(stdout);

	if (exitCode !== 0) {
		const saved = outcome.number ? ` GitHub saved artifact ${outcome.number} without everything in it.` : '';

		throw new CliError(`${outcome.reason || stderr.trim().split('\n')[0] || 'gh gave no reason'}.${saved}`);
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
			`it was ${outcome.status} as artifact ${outcome.number}, but could not be read back: ${view.stderr.trim().split('\n')[0]}`,
		);
	}

	const { url, commitOid } = JSON.parse(view.stdout);

	if (commitOid !== run.headSha) {
		throw new CliError(`${url} is tied to commit ${commitOid || 'none'} instead of ${run.headSha}`);
	}

	return { status: outcome.status, url };
}

/** Throws when a finished file is missing or may not be published. */
function checkAgain(name, { file, video }) {
	if (!existsSync(file) || (video && !existsSync(video))) {
		throw new CliError(`The files of ${name} are gone. Run build again.`);
	}

	const text = readFileSync(file, 'utf8');
	const problems = file.endsWith('.html') ? pageProblems(text) : privateValueProblems(text);

	if (problems.length > 0) {
		throw new CliError(`Nothing was published, because ${name} ${problems.join(', and ')}.`);
	}
}

/**
 * Publishes the finished artifacts.
 *
 * @param {Record<string, any>} run The run.
 * @param {{ yes?: boolean, only?: string[] }} options Whether the user agreed, and to which artifacts when not to all.
 * @param {(args: string[], options?: { cwd?: string }) => Promise<import('../core/processes.mjs').RunResult>} [gh] Runs `gh`.
 * @returns {Promise<{ name: string, url?: string, status: string, problem?: string }[]>} What happened to each.
 */
export async function publish(run, { yes = false, only }, gh = runGh) {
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
		throw new CliError('Nothing is ready to publish. Run build first.', EXIT.usage);
	}

	if (!yes) {
		throw new CliError(
			`Show the user these files, and publish only after they agree, with --yes:\n${chosen.map(([name, { file }]) => `- ${name}: ${file}`).join('\n')}`,
			EXIT.needsApproval,
		);
	}

	chosen.forEach(([name, result]) => checkAgain(name, result));

	const head = await currentHead(run.repo, run.number, gh);

	if (head !== run.headSha) {
		throw new CliError(
			`The pull request moved from ${run.headSha.slice(0, 7)} to ${head.slice(0, 7)}, so these artifacts are out of date. Start again with \`collect\`.`,
			EXIT.headMoved,
		);
	}

	const outcomes = [];

	for (const [name, result] of chosen) {
		try {
			outcomes.push({ name, ...(await publishOne(run, name, result, gh)) });
		} catch (error) {
			if (!(error instanceof CliError)) {
				throw error;
			}

			outcomes.push({ name, status: 'failed', problem: error.message });
		}
	}

	return outcomes;
}
