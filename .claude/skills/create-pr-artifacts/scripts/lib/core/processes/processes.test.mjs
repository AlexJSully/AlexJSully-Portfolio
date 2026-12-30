import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { run, start } from './processes.mjs';

const NODE = process.execPath;

const WITHOUT_SHELL = process.platform === 'win32' && 'Windows has no `sleep` and no signals between processes';

/** Resolves once `ready` returns true, and fails the test after five seconds. */
async function until(ready) {
	const deadline = Date.now() + 5000;

	while (!ready()) {
		assert.ok(Date.now() < deadline, 'timed out waiting');
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
}

/** Returns whether a process has ended. */
function isGone(pid) {
	try {
		process.kill(pid, 0);

		return false;
	} catch (error) {
		return error.code === 'ESRCH';
	}
}

describe('run', () => {
	let dir;

	before(() => {
		dir = mkdtempSync(join(tmpdir(), 'processes-'));
	});

	after(() => rmSync(dir, { recursive: true, force: true }));

	it('returns the exit code and both output streams', async () => {
		const result = await run(NODE, ['-e', 'console.log("out"); console.error("err"); process.exit(3)']);

		assert.equal(result.status, 3);
		assert.equal(result.stdout.trim(), 'out');
		assert.equal(result.stderr.trim(), 'err');
	});

	it('reports a program that is not installed instead of throwing', async () => {
		const result = await run('create-pr-artifacts-no-such-program');

		assert.equal(result.missing, true);
		assert.equal(result.status, null);
	});

	it('passes only the environment it is given', async () => {
		const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ONLY: 'this' };
		const { stdout } = await run(NODE, ['-p', 'String(process.env.ONLY) + String(process.env.HOME)'], { env });

		assert.equal(stdout.trim(), 'thisundefined');
	});

	it('writes binary stdout to a file unchanged', async () => {
		const stdoutFile = join(dir, 'bytes');

		await run(NODE, ['-e', 'process.stdout.write(Buffer.from([0, 255, 128, 10]))'], { stdoutFile });

		assert.deepEqual([...readFileSync(stdoutFile)], [0, 255, 128, 10]);
	});

	it('stops a program that runs past its time limit', async () => {
		const result = await run(NODE, ['-e', 'setInterval(() => {}, 1000)'], { timeoutMs: 200 });

		assert.equal(result.timedOut, true);
		assert.ok(result.ms < 5000, `${result.ms} ms`);
		assert.notEqual(result.status, 0);
	});

	it('gives no exit code to a program that ends well only because it was stopped', async () => {
		const waiting = "process.on('SIGTERM', () => process.exit(0)); setInterval(() => {}, 1000)";
		const { status, timedOut } = await run(NODE, ['-e', waiting], { timeoutMs: 500 });

		assert.deepEqual([status, timedOut], [null, true]);
	});
});

describe('run, with a program that leaves something running', () => {
	it('stops what was left, and returns', { skip: WITHOUT_SHELL }, async () => {
		const { status, stdout } = await run('sleep 60 & echo $!', [], { shell: true });

		assert.equal(status, 0);
		await until(() => isGone(Number(stdout)));
	});

	it('takes the time of the program alone', { skip: WITHOUT_SHELL }, async () => {
		const { ms } = await run('sleep 60 & sleep 0.2', [], { shell: true });

		assert.ok(ms >= 190 && ms < 2000, `${ms} ms`);
	});
});

describe('start', () => {
	it('is stopped when this process is', { skip: WITHOUT_SHELL }, async () => {
		const module = join(import.meta.dirname, 'processes.mjs');
		const script = `import { start } from ${JSON.stringify(module)};
			const both = ['echo first $$; exec sleep 60', 'sleep 60 & echo child $!; wait'].map((line) => start(line, { cwd: '/', env: process.env }));
			const timer = setInterval(() => {
				const printed = both.map((server) => server.output()).join('');

				if (/first/.test(printed) && /child/.test(printed)) {
					console.log(printed);
					clearInterval(timer);
					setInterval(() => {}, 1000);
				}
			}, 20);`;
		const parent = spawn(NODE, ['--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'inherit'] });
		let output = '';

		parent.stdout.on('data', (text) => {
			output += text;
		});
		await until(() => /child \d+/.test(output));

		const pids = [...output.matchAll(/(?:first|child) (\d+)/g)].map(([, pid]) => Number(pid));

		assert.equal(pids.length, 2);
		parent.kill('SIGTERM');
		await until(() => pids.every(isGone) && parent.exitCode !== null);
		assert.equal(parent.exitCode, 143);
	});

	it('stops the process and the child it started', async () => {
		const script = `const c = require('child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)']); console.log('child ' + c.pid); setInterval(() => {}, 1000)`;
		const server = start(`"${NODE}" -e "${script}"`, { cwd: tmpdir(), env: process.env });

		await until(() => /child \d+/.test(server.output()));

		const childPid = Number(/child (\d+)/.exec(server.output())[1]);

		await server.stop();

		assert.equal(server.exited(), true);
		await until(() => isGone(childPid));
	});
});
