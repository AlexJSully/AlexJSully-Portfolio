// The error every command throws for a problem the caller can act on, and the exit codes it carries.

/** Exit codes, each naming what the caller does next. `--help` prints the same list. */
export const EXIT = {
	failed: 1,
	usage: 2,
	missingTool: 3,
	invalidData: 4,
	needsApproval: 5,
	headMoved: 6,
	busy: 7,
	lowMemory: 8,
	needsAudit: 9,
};

/** A problem with a message written for the person running the command, printed without a stack trace. */
export class CliError extends Error {
	/**
	 * @param {string} message What went wrong and what to do about it.
	 * @param {number} [exitCode] One of {@link EXIT}.
	 */
	constructor(message, exitCode = EXIT.failed) {
		super(message);
		this.name = 'CliError';
		this.exitCode = exitCode;
	}
}

/**
 * Returns what to print for an error and the code to exit with. Any error that is not a
 * {@link CliError} keeps its stack trace, because it is a defect in these scripts.
 *
 * @param {unknown} error The thrown value.
 * @returns {{ message: string, exitCode: number }} The text for stderr and the exit code.
 */
export function describeError(error) {
	if (error instanceof CliError) {
		return { message: `Error: ${error.message}`, exitCode: error.exitCode };
	}

	return { message: error instanceof Error ? (error.stack ?? error.message) : String(error), exitCode: EXIT.failed };
}
