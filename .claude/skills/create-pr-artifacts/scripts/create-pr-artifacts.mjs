#!/usr/bin/env node
// The command line of the skill. Results go to stdout and progress to stderr.
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { installBrowser } from './lib/browser/browser.mjs';
import { attach } from './lib/commands/attach.mjs';
import { audit } from './lib/commands/audit.mjs';
import { build } from './lib/commands/build.mjs';
import { collect, startPreparing } from './lib/commands/collect.mjs';
import { describeResults } from './lib/commands/describe-results.mjs';
import { forms } from './lib/commands/forms.mjs';
import { publish } from './lib/commands/publish.mjs';
import { status } from './lib/commands/status.mjs';
import { CliError, EXIT, describeError } from './lib/core/cli-error.mjs';
import { fitOutput } from './lib/core/output.mjs';
import { doAlone } from './lib/core/processes/heavy-work.mjs';
import { SAFETY, cacheDir, loadRun, resumeClock, saveRun, stopClock } from './lib/core/run-state.mjs';
import { hidePersonal } from './lib/core/text/private-data.mjs';
import { completeApp } from './lib/project/detect-app.mjs';
import { ensurePrepared } from './lib/project/workspace.mjs';
import { ARTIFACTS } from './lib/pull-request/validate-data.mjs';

const HELP = `Builds GitHub pull request artifacts, and publishes them when told to.

Usage: node create-pr-artifacts.mjs <command> [options]

Commands
  collect <number|url> [--repo owner/name] [--publish] [--with names] [--without names] | [--only names]
      Reads the pull request, says which artifacts could apply, and prints the form that
      says what the pull request changes. --with names what the user asked for, and --without
      what the user ruled out. The pull request decides about the rest. --only stands in
      place of both: it asks for its names and rules out all others. --publish means the user's
      own request says to publish. They are still asked once, right before it happens.
      Names: ${ARTIFACTS.join(', ')}. Join several with commas.
  forms --run <folder> [--only name,name]
      Checks what <folder>/data.json says about the change, then prints what every artifact
      needs, and which forms to print. --only prints those forms, each with its rules and an
      example. Beside the artifacts there are: change, terms, scene, services and
      architecture.data. What is filled in goes into <folder>/data/<name>.json.
  status --run <folder>
      Says what is done and which command comes next. Run it whenever you lost your place.
  build --run <folder>
      Checks <folder>/data.json and the files in <folder>/data, then makes a draft of each
      artifact, and writes what their audit asks. Run it again after a fix: whatever is done
      stays done.
  audit --run <folder>
      Checks the answers to the audit, and finishes each artifact of which every statement
      was approved. Only then may anybody see it.
  publish --run <folder> [--only name,name] [--yes]
      Adds the finished artifacts to the Artifacts tab of the pull request, with
      gh pr-artifact publish. The first call changes nothing, and prints what to ask the
      user. --yes means that they said yes to that. It makes no branch, commit, tag,
      release or comment.
  attach <number|url> --file <video> --asked "<words>" [--before text | --after text] [--yes]
  attach --demo --run <folder> --asked "<words>" [--before text | --after text] [--yes]
      Adds one video to the description, with gh pr edit --attach. --file is for a video that
      this skill did not make, and --demo for the one that it recorded, which otherwise stays
      in the Artifacts tab. --asked holds the user's own words that ask for that video in the
      description. --before and --after name the place that they gave. The first call changes
      nothing, and prints what to ask the user. publish and attach are the only commands that
      write to GitHub.
  setup --yes
      Downloads the headless browser and the code highlighter into the user's cache, once
      for each version.
  prepare --run <folder> [--trust-code] [--allow-internet] [--allow-unconfined]
      Installs and builds both commits. Each option means the user said yes to that question
      in this conversation, and then prepares in the background: to run code by this pull
      request's author, to let its build and commands use the internet, or to run it without
      the limits that keep it away from the user's files and programs.

Exit codes
  0  done
  1  something failed, and the message says what
  2  wrong command, option or run folder
  3  a tool is missing, and the message has the command that installs it
  4  the data or the answers to the audit have mistakes, all of them listed
  5  the user has to agree first
  6  the pull request has a new commit, so start again with collect
  7  another build is running, so wait until it ends
  8  too little memory is free, so ask the user to close other programs
  9  drafts wait for their audit, and the message says how to do it

No command prints more than an agent's tools show at once. What is cut is in a file that the
output names.

The browser library is in ${cacheDir()}.
The browser itself is in the folder that every Playwright on this computer shares. Set
CREATE_PR_ARTIFACTS_CACHE to a folder to keep both there, unless PLAYWRIGHT_BROWSERS_PATH
already says where the browser is.`;

const OPTIONS = {
	help: { type: 'boolean', short: 'h' },
	repo: { type: 'string' },
	with: { type: 'string' },
	without: { type: 'string' },
	run: { type: 'string' },
	publish: { type: 'boolean' },
	yes: { type: 'boolean' },
	only: { type: 'string' },
	file: { type: 'string' },
	demo: { type: 'boolean' },
	asked: { type: 'string' },
	before: { type: 'string' },
	after: { type: 'string' },
	'trust-code': { type: 'boolean' },
	'allow-internet': { type: 'boolean' },
	'allow-unconfined': { type: 'boolean' },
};

/** What the user can agree to about running code, by option, and where a run keeps it. */
const AGREEMENTS = { 'trust-code': 'trusted', 'allow-internet': 'online', 'allow-unconfined': 'unconfined' };

const report = (line) => process.stderr.write(`${line}\n`);

/** Runs a command on a saved run, counting its time even when it fails. */
async function withRun(folder, work) {
	const run = loadRun(folder);

	resumeClock(run);

	try {
		return await work(run);
	} finally {
		stopClock(run);
		saveRun(run);
	}
}

const COMMANDS = {
	collect: async ({ repo, with: asked, without, only, publish: isAsked }, [reference]) =>
		collect({ reference, repo, with: asked, without, only, publish: isAsked }),

	forms: ({ run: folder, only }) => withRun(folder, (run) => forms(run, { only })),

	status: async ({ run: folder }) => status(loadRun(folder)),

	build: ({ run: folder }) =>
		withRun(folder, async (run) => {
			const { result: results, memory } = await doAlone(
				'build',
				run,
				(watch) => build(run, report, { memory: watch }),
				report,
			);
			const has = (wanted) => Object.values(results).some(({ status }) => status === wanted);

			run.memory = memory;

			if (has('stopped')) {
				process.exitCode = EXIT.lowMemory;
			} else if (has('failed')) {
				process.exitCode = EXIT.failed;
			} else if (has('draft')) {
				process.exitCode = EXIT.needsAudit;
			}

			return describeResults(run);
		}),

	audit: ({ run: folder }) =>
		withRun(folder, async (run) => {
			const { text, isDone } = await audit(run);

			if (!isDone) {
				process.exitCode = EXIT.needsAudit;
			}

			return text;
		}),

	publish: async ({ run: folder, yes, only }) => {
		const outcomes = await withRun(folder, (run) =>
			publish(run, { yes, only: only?.split(',').map((name) => name.trim()) }),
		);

		if (outcomes.some(({ problem }) => problem)) {
			process.exitCode = EXIT.failed;
		}

		return [
			...outcomes.map(({ name, status, url, problem }) => `${name}: ${status}, ${url ?? problem}`),
			SAFETY,
		].join('\n');
	},

	attach: (options, [reference]) => attach({ ...options, reference }),

	setup: async ({ yes }) => {
		if (!yes) {
			throw new CliError(
				'Ask the user whether to download the headless browser and the code highlighter, then pass --yes.',
				EXIT.needsApproval,
			);
		}

		await installBrowser(report);

		return 'The headless browser and the code highlighter are installed.';
	},

	prepare: async ({ run: folder, ...options }) => {
		const run = loadRun(folder);
		const agreed = Object.entries(AGREEMENTS).filter(([option, key]) => options[option] && !run[key]);

		if (agreed.length > 0) {
			agreed.forEach(([, key]) => (run[key] = true));
			saveRun(run);
		}

		if (agreed.length > 0 && run.trusted) {
			await startPreparing(run);

			return 'Preparing both commits in the background. Go on with data.json.';
		}

		if (!run.trusted) {
			throw new CliError(
				`Ask the user whether to run code by ${run.author}, then pass --trust-code.`,
				EXIT.needsApproval,
			);
		}

		const { result: sides } = await doAlone(
			'prepare',
			run,
			(memory) => ensurePrepared({ ...run, app: completeApp(run.app) }, undefined, memory),
			report,
		);

		return Object.entries(sides)
			.map(
				([side, { state, reason, ms }]) =>
					`${side}: ${state}${reason ? `, ${hidePersonal(reason)}` : ''} ${JSON.stringify(ms)}`,
			)
			.join('\n');
	},
};

/** Reads the arguments, runs the command, and prints its result. */
async function main() {
	let parsed;

	try {
		parsed = parseArgs({ options: OPTIONS, allowPositionals: true });
	} catch (error) {
		throw new CliError(`${error.message} See --help.`, EXIT.usage);
	}

	const { values, positionals } = parsed;
	const [name, ...rest] = positionals;

	if (values.help || !name) {
		return HELP;
	}

	if (!Object.hasOwn(COMMANDS, name)) {
		throw new CliError(
			`There is no command "${name}". The commands are ${Object.keys(COMMANDS).join(', ')}. See --help.`,
			EXIT.usage,
		);
	}

	const extra = rest[['collect', 'attach'].includes(name) ? 1 : 0];

	if (extra !== undefined) {
		throw new CliError(
			`"${extra}" stands alone. Write a list without spaces, such as --without performance,demo. See --help.`,
			EXIT.usage,
		);
	}

	return COMMANDS[name](values, rest);
}

/** Returns the folder of the run that the arguments name, when it is there to keep a long output in. */
function runFolder() {
	const folder = parseArgs({ options: OPTIONS, allowPositionals: true, strict: false }).values.run;

	return typeof folder === 'string' && existsSync(join(folder, 'logs')) ? resolve(folder) : undefined;
}

try {
	process.stdout.write(`${fitOutput(await main(), runFolder())}\n`);
} catch (error) {
	const { message, exitCode } = describeError(error);

	report(fitOutput(message, runFolder()));
	process.exitCode = exitCode;
}
