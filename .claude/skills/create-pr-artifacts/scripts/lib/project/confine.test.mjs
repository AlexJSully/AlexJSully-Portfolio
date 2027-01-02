import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { run as runProgram } from '../core/processes/processes.mjs';
import { canConfine, explainLimit, limitsOf, requireNoLimit } from './confine.mjs';
import { isolatedEnv } from './workspace.mjs';

const root = realpathSync(mkdtempSync(join(tmpdir(), 'confine-')));
const dir = join(root, 'run');
const secret = join(root, 'other', 'secret.txt');

/** Runs a command line within the limits of a run, and returns its exit code with all that it printed. */
async function confined(command, options, run = { dir }) {
	const { status, stdout, stderr } = await runProgram(command, [], {
		cwd: join(dir, 'head'),
		env: isolatedEnv(dir),
		shell: true,
		limits: limitsOf(run, options),
	});

	return { status, text: `${stdout}${stderr}` };
}

before(() => {
	mkdirSync(join(root, 'other'), { recursive: true });
	mkdirSync(join(dir, 'head'), { recursive: true });
	writeFileSync(join(dir, 'run.json'), '{}');
	writeFileSync(secret, 'not for the project');
});

after(() => rmSync(root, { recursive: true }));

describe('limitsOf', { skip: !canConfine() && 'only macOS has these limits' }, () => {
	for (const [what, command] of [
		['the home folder', `ls "${homedir()}"`],
		['the files of another program', `cat "${secret}"`],
		['a file outside through a link', `ln -s "${secret}" way && cat way`],
		['the variables of other programs', `python3 -c "${readVariablesOf(process.pid)}"`],
	]) {
		it(`lets a command read nothing of ${what}`, async () => {
			const { status, text } = await confined(command);

			assert.notEqual(status, 0, text);
			assert.doesNotMatch(text, /not for the project/);
		});
	}

	for (const [what, command] of [
		['open an address', 'open https://example.invalid'],
		['control other programs', 'osascript -e "1 + 1"'],
		['control other programs through a copy', 'cp /usr/bin/osascript mine && ./mine -e "1 + 1"'],
		['read the keychain', 'security list-keychains'],
		['take a picture of the screen', 'screencapture shot.png'],
		['stop another program', `kill -0 ${process.pid}`],
		['write outside its folder', `echo x > "${join(root, 'other', 'new.txt')}"`],
		['change what the user agreed to', 'echo x > ../run.json'],
		['fill the cache that every run shares', 'mkdir -p "$npm_config_cache/x" && echo x > "$npm_config_cache/x/y"'],
	]) {
		it(`does not let a command ${what}`, async () => {
			const { status, text } = await confined(command);

			assert.notEqual(status, 0, text);
			assert.equal(existsSync(join(root, 'other', 'new.txt')), false);
			assert.equal(readFileSync(join(dir, 'run.json'), 'utf8'), '{}');
		});
	}

	it('gives a command nothing of the clipboard', async () => {
		assert.equal((await confined('pbpaste | wc -c')).text.trim(), '0');
	});

	it('refuses the internet, and the databases of this computer', async () => {
		const reach = (host) =>
			`node -e "require('net').connect(${host}).on('error', ({ code }) => { console.log(code); process.exit(3) })"`;

		assert.match((await confined(reach("443, 'example.com'"))).text, /ENOTFOUND|EPERM/);
		assert.match((await confined(reach("443, '192.0.2.1'"))).text, /EPERM/);
		assert.match((await confined(reach("5432, '127.0.0.1'"))).text, /EPERM/);
		assert.match((await confined(reach("5432, '127.0.0.1'"), { isOnline: true })).text, /EPERM/);
	});

	it('lets a command write its files, serve a page on this computer, and read it back', async () => {
		const serve = `require('http').createServer((q, r) => r.end('served')).listen(0, function () { fetch('http://localhost:' + this.address().port).then((a) => a.text()).then((t) => { console.log(t); process.exit() }) })`;

		assert.deepEqual(await confined('mkdir -p made && echo kept > made/a.txt && cat made/a.txt'), {
			status: 0,
			text: 'kept\n',
		});
		assert.deepEqual(await confined(`node -e "${serve}"`), { status: 0, text: 'served\n' });
	});

	it('finds npm where a version manager keeps it', async () => {
		assert.equal((await confined('npm --version')).status, 0);
	});

	it('lets a command run a program that the user keeps in a temporary folder, and read nothing around it', async () => {
		const bin = join(root, 'manager', 'bin');

		mkdirSync(bin, { recursive: true });
		writeFileSync(join(bin, 'kept-tool'), '#!/bin/sh\necho it runs', { mode: 0o755 });
		writeFileSync(join(root, 'manager', 'notes.txt'), 'not for the project');

		const options = { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } };

		assert.equal((await confined(`"${bin}/kept-tool"`, options)).text, 'it runs\n');
		assert.notEqual((await confined(`cat "${bin}/../notes.txt"`, options)).status, 0);
	});

	it('sets no limits once the user agreed to go without them', () => {
		assert.deepEqual(limitsOf({ dir, unconfined: true }), []);
	});
});

describe('a computer without limits', () => {
	it('asks the user first, and says what the code could then reach', () => {
		assert.throws(() => limitsOf({ dir }, { platform: 'win32' }), {
			exitCode: 5,
			message:
				/Ask the user[\s\S]*saved credentials[\s\S]*Only after their yes: prepare --run ".*" --allow-unconfined$/,
		});
	});

	it('runs once the user agreed', () => {
		assert.deepEqual(limitsOf({ dir, unconfined: true }, { platform: 'win32' }), []);
	});
});

describe('requireNoLimit', () => {
	it('stops where a limit made a command fail, and nowhere else', () => {
		const run = { dir };

		assert.throws(() => requireNoLimit('`x`', { status: 1, printed: 'EPERM' }, run), {
			message: /^`x` exited with code 1\. .*--allow-unconfined$/,
		});
		requireNoLimit('`x`', { status: 0, printed: 'EPERM is handled' }, run);
		requireNoLimit('`x`', { status: 1, printed: 'no such dish' }, run);
	});
});

describe('explainLimit', () => {
	it('names the limit that stopped a command, with the question for the user', () => {
		assert.match(explainLimit('getaddrinfo ENOTFOUND fonts.example.com', { dir }), /internet.*--allow-internet$/);
		assert.match(explainLimit("EPERM: operation not permitted, open '/x'", { dir }), /--allow-unconfined$/);
	});

	it('says nothing where no limit is behind a failure, or none was set', () => {
		assert.equal(explainLimit('TypeError: x is not a function', { dir }), '');
		assert.equal(explainLimit('getaddrinfo ENOTFOUND a.example.com', { dir, online: true }), '');
		assert.equal(explainLimit('EPERM', { dir, unconfined: true }), '');
	});
});

/** Returns a program that prints the arguments and variables of a process, and fails when it gets none. */
function readVariablesOf(pid) {
	return [
		'import ctypes, sys',
		'size = ctypes.c_size_t(65536)',
		'held = ctypes.create_string_buffer(65536)',
		`name = (ctypes.c_int * 3)(1, 49, ${pid})`,
		'sys.exit(1 if ctypes.CDLL(None).sysctl(name, 3, held, ctypes.byref(size), None, 0) else 0)',
	].join('; ');
}
