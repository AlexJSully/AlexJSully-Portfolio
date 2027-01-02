// Reaches GitHub through the signed-in `gh` command line alone. Every function reads, except `changeGitHub`.
import { statSync } from 'node:fs';
import { CliError, EXIT } from '../core/cli-error.mjs';
import { run } from '../core/processes/processes.mjs';
import { redact } from '../core/text/guard.mjs';
import { shortSha } from '../core/text/short-sha.mjs';
import { readsGitHub } from './risky-command.mjs';

/** The oldest major version of Node.js that the skill runs on. */
const MIN_NODE_MAJOR = 22;

/** The most issues that are read of those that a pull request closes. */
const MAX_ISSUES = 3;

/** GitHub's extension for the Artifacts tab. */
const EXTENSION = 'github/gh-pr-artifact';

/**
 * Runs `gh` and returns its result.
 *
 * @callback Gh
 * @param {string[]} args Arguments.
 * @param {{ stdoutFile?: string, cwd?: string }} [options] Where to write binary output, and the folder to run in.
 * @returns {Promise<import('../core/processes/processes.mjs').RunResult>} The result.
 */

/** The one host that has the Artifacts tab. */
const HOST = 'github.com';

/** The only commands that change GitHub, each of which the user said yes to right before. */
const CHANGES = [
	['pr-artifact', 'publish'],
	['pr', 'edit'],
];

/** Runs `gh` against github.com, whatever host the environment names. It opens no browser and asks nothing. */
const callGh = (args, options) =>
	run('gh', args, {
		...options,
		env: { ...process.env, GH_HOST: HOST, GH_PROMPT_DISABLED: '1', GH_BROWSER: 'false', BROWSER: 'false' },
	});

/**
 * Runs a `gh` command that only reads.
 *
 * @type {Gh}
 * @throws {Error} When the command could change something.
 */
export const runGh = async (args, options) => {
	if (!readsGitHub(args)) {
		throw new Error(`\`gh ${args.slice(0, 2).join(' ')}\` can change GitHub, so it is not for reading`);
	}

	return callGh(args, options);
};

/**
 * Runs one of the `gh` commands with which the user agreed to change the pull request.
 *
 * @type {Gh}
 * @throws {Error} When it is any other command.
 */
export const changeGitHub = async (args, options) => {
	if (!CHANGES.some(([command, action]) => args[0] === command && args[1] === action)) {
		throw new Error(`\`gh ${args.slice(0, 2).join(' ')}\` is not a change that this skill makes`);
	}

	return callGh(args, options);
};

/**
 * Checks that everything a run needs is installed and signed in, naming the command that fixes each
 * problem.
 *
 * @param {Gh} [gh] Runs `gh`.
 * @param {string} [nodeVersion] Version of the running Node.js.
 * @throws {CliError} When something is missing. It names every problem.
 */
export async function checkRequirements(gh = runGh, nodeVersion = process.versions.node) {
	const problems = [];

	if (Number.parseInt(nodeVersion, 10) < MIN_NODE_MAJOR) {
		problems.push(`Node.js ${MIN_NODE_MAJOR} or later is needed, and this is ${nodeVersion}: https://nodejs.org`);
	}

	const [auth, extensions] = await Promise.all([
		gh(['auth', 'status', '--hostname', HOST]),
		gh(['extension', 'list']),
	]);

	if (auth.missing) {
		problems.push('GitHub CLI is not installed: https://cli.github.com');
	} else {
		if (auth.status !== 0) {
			problems.push('GitHub CLI is not signed in. Run: gh auth login');
		}

		if (!extensions.stdout.includes(EXTENSION)) {
			problems.push(`The pull request artifacts extension is missing. Run: gh extension install ${EXTENSION}`);
		}
	}

	if (problems.length > 0) {
		throw new CliError(`Something this needs is missing:\n- ${problems.join('\n- ')}`, EXIT.missingTool);
	}
}

/**
 * Reads a pull request reference: a URL, or a number in the repository of the current folder.
 *
 * @param {string | undefined} reference `123`, `#123`, or `https://github.com/owner/name/pull/123`.
 * @param {string} [repo] `owner/name`, for a number outside its repository.
 * @param {Gh} [gh] Runs `gh`.
 * @returns {Promise<{ repo: string, number: number }>} The repository and the number.
 * @throws {CliError} When the reference is no pull request on github.com, or a number is given outside a GitHub repository.
 */
export async function resolvePullRequest(reference, repo, gh = runGh) {
	const url = /^https:\/\/([^/]+)\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)(?:[/?#].*)?$/.exec(reference ?? '');

	if (url) {
		if (url[1] !== HOST) {
			throw new CliError(`Pull request artifacts exist on github.com only, not on ${url[1]}.`, EXIT.usage);
		}

		return { repo: url[2], number: Number(url[3]) };
	}

	const number = /^#?(\d+)$/.exec(reference ?? '');

	if (!number) {
		throw new CliError('Give a pull request number or URL, for example: collect 123', EXIT.usage);
	}

	if (repo) {
		return { repo, number: Number(number[1]) };
	}

	const here = await gh(['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner']);

	if (here.status !== 0) {
		throw new CliError('This folder is not a GitHub repository. Pass the pull request URL instead.', EXIT.usage);
	}

	return { repo: here.stdout.trim(), number: Number(number[1]) };
}

/** Runs a read-only `gh` command and returns its stdout, or throws with what GitHub answered. */
async function read(gh, args, what) {
	const result = await gh(args);

	if (result.status !== 0) {
		throw new CliError(`Could not read ${what}: ${firstLine(result.stderr)}`);
	}

	return result.stdout;
}

/**
 * Returns the first line of an error that is not one of the hints `gh` prints, with the address it gives for
 * authorizing single sign-on.
 */
export function firstLine(stderr) {
	const lines = stderr.split('\n').filter((line) => line.trim() && !line.startsWith('hint:'));
	const signOn = lines.slice(1).find((line) => /\/sso\b/.test(line));

	return [lines[0] ?? 'gh gave no reason', signOn].filter(Boolean).join(' ');
}

/**
 * One changed file.
 *
 * @typedef {object} ChangedFile
 * @property {string} path Path in the head commit, or in the base commit for a removed file.
 * @property {string} [previousPath] Path in the base commit, for a renamed file.
 * @property {string} status `added`, `modified`, `removed`, or `renamed`.
 * @property {number} additions Lines added.
 * @property {number} deletions Lines removed.
 * @property {string} patch Unified diff hunks, empty when GitHub sends none (binary or very large files).
 */

/**
 * Reads an issue that a pull request closes. One that the signed-in user cannot read says why.
 *
 * @param {{ number: number, repository: { name: string, owner: { login: string } } }} reference The issue.
 * @param {Gh} gh Runs `gh`.
 * @returns {Promise<{ name: string, title: string, body: string } | { name: string, problem: string }>} What it says.
 */
async function readIssue({ number, repository }, gh) {
	const repo = `${repository.owner.login}/${repository.name}`;
	const name = `${repo}#${number}`;
	const result = await gh(['issue', 'view', String(number), '--repo', repo, '--json', 'title,body']);

	if (result.status !== 0) {
		return { name, problem: redact(firstLine(result.stderr)).text };
	}

	const { title, body } = JSON.parse(result.stdout);

	return { name, title: redact(title).text, body: redact(body ?? '').text };
}

/**
 * Reads everything a run needs to know about a pull request. The base is the merge base rather than
 * the tip of the target branch, so a comparison shows this pull request's changes and no one else's. Private values in
 * the title, the description, the commits and the issues are replaced.
 *
 * @param {string} repo `owner/name`.
 * @param {number} number Pull request number.
 * @param {Gh} [gh] Runs `gh`.
 * @returns {Promise<Record<string, any>>} The pull request, its changed files, and who is asking.
 */
export async function fetchPullRequest(repo, number, gh = runGh) {
	const fields =
		'title,body,author,state,url,baseRefName,baseRefOid,headRefOid,headRepositoryOwner,isCrossRepository,commits,closingIssuesReferences';
	const [viewText, filesText, viewer, repository] = await Promise.all([
		read(gh, ['pr', 'view', String(number), '--repo', repo, '--json', fields], `pull request ${repo}#${number}`),
		read(
			gh,
			['api', '--paginate', '--slurp', `repos/${repo}/pulls/${number}/files?per_page=100`],
			'the changed files',
		),
		gh(['api', 'user', '--jq', '.login']),
		read(gh, ['repo', 'view', repo, '--json', 'homepageUrl,viewerPermission'], `repository ${repo}`),
	]);
	const view = JSON.parse(viewText);
	const about = JSON.parse(repository);
	const [mergeBase, ...issues] = await Promise.all([
		read(
			gh,
			['api', `repos/${repo}/compare/${view.baseRefOid}...${view.headRefOid}`, '--jq', '.merge_base_commit.sha'],
			'the merge base',
		),
		...view.closingIssuesReferences.slice(0, MAX_ISSUES).map((reference) => readIssue(reference, gh)),
	]);

	return {
		repo,
		number,
		url: view.url,
		title: redact(view.title).text,
		body: redact(view.body ?? '').text,
		commits: view.commits.map(({ messageHeadline, messageBody }) => ({
			title: redact(messageHeadline).text,
			body: redact(messageBody).text,
		})),
		issues,
		state: view.state,
		author: view.author.login,
		// A workflow's token has no user, so nothing is known about who is asking.
		viewer: viewer.status === 0 ? viewer.stdout.trim() : null,
		permission: about.viewerPermission,
		homepage: about.homepageUrl || null,
		fromFork: view.isCrossRepository,
		// GitHub names no owner once the fork is deleted.
		headOwner: view.headRepositoryOwner?.login ?? null,
		baseRef: view.baseRefName,
		baseSha: mergeBase.trim(),
		headSha: view.headRefOid,
		files: JSON.parse(filesText)
			.flat()
			.map(({ filename, previous_filename: previousPath, status, additions, deletions, patch = '' }) => ({
				path: filename,
				...(status === 'renamed' && { previousPath }),
				status,
				additions,
				deletions,
				patch,
			})),
	};
}

/**
 * Returns the pull request's current head commit.
 *
 * @param {string} repo `owner/name`.
 * @param {number} number Pull request number.
 * @param {Gh} [gh] Runs `gh`.
 * @returns {Promise<string>} The full commit SHA.
 */
export async function currentHead(repo, number, gh = runGh) {
	const args = ['pr', 'view', String(number), '--repo', repo, '--json', 'headRefOid', '--jq', '.headRefOid'];

	return (await read(gh, args, `pull request ${repo}#${number}`)).trim();
}

/**
 * Lists every file of a commit.
 *
 * @param {string} repo `owner/name`.
 * @param {string} sha Commit SHA.
 * @param {Gh} [gh] Runs `gh`.
 * @returns {Promise<string[]>} Paths, which GitHub cuts short for a very large repository.
 */
export async function listFiles(repo, sha, gh = runGh) {
	const args = [
		'api',
		`repos/${repo}/git/trees/${sha}?recursive=1`,
		'--jq',
		'.tree[] | select(.type=="blob") | .path',
	];

	return (await read(gh, args, 'the file list')).split('\n').filter(Boolean);
}

/**
 * Reads one text file of a commit.
 *
 * @param {string} repo `owner/name`.
 * @param {string} path Path in the repository.
 * @param {string} sha Commit SHA.
 * @param {Gh} [gh] Runs `gh`.
 * @returns {Promise<string | null>} The contents, or `null` when the commit has no such file.
 */
export function readFileAt(repo, path, sha, gh = runGh) {
	return readContents(repo, path, sha, ['-H', 'Accept: application/vnd.github.raw+json'], gh);
}

/**
 * Reads one file of a commit that is not text, such as a picture of up to 1 MB.
 *
 * @param {string} repo `owner/name`.
 * @param {string} path Path in the repository.
 * @param {string} sha Commit SHA.
 * @param {Gh} [gh] Runs `gh`.
 * @returns {Promise<Buffer | null>} The contents, or `null` when the commit has no such file.
 */
export async function readBytesAt(repo, path, sha, gh = runGh) {
	const encoded = await readContents(repo, path, sha, ['--jq', '.content'], gh);

	return encoded === null ? null : Buffer.from(encoded, 'base64');
}

/** Asks for a file of a commit, and returns `null` when there is none. */
async function readContents(repo, path, sha, options, gh) {
	const url = `repos/${repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${sha}`;
	const result = await gh(['api', url, ...options]);

	if (result.status !== 0) {
		if (result.stderr.includes('HTTP 404')) {
			return null;
		}

		throw new CliError(`Could not read ${path}: ${firstLine(result.stderr)}`);
	}

	return result.stdout;
}

/**
 * Downloads a commit as a compressed archive.
 *
 * @param {string} repo `owner/name`.
 * @param {string} sha Commit SHA.
 * @param {string} file Where to write it.
 * @param {Gh} [gh] Runs `gh`.
 */
export async function downloadArchive(repo, sha, file, gh = runGh) {
	const result = await gh(['api', `repos/${repo}/tarball/${sha}`], { stdoutFile: file });

	if (result.status !== 0 || statSync(file).size === 0) {
		throw new CliError(`Could not download ${repo} at ${shortSha(sha)}: ${firstLine(result.stderr)}`);
	}
}
