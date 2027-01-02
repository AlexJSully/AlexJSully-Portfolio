import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';

const TMPDIR = mkdtempSync(join(tmpdir(), 'guard-tools-'));
const ROOT = join(import.meta.dirname, '..');

after(() => rmSync(TMPDIR, { recursive: true }));

/** Runs the command of the hook as a host does, and returns what it decided. */
function hook(payload) {
	const { hooks } = JSON.parse(readFileSync(join(ROOT, 'hooks', 'hooks.json'), 'utf8'));
	const [
		{
			matcher,
			hooks: [{ command }],
		},
	] = hooks.PreToolUse;
	const { status, stdout, stderr } = spawnSync(command, {
		shell: true,
		input: JSON.stringify(payload),
		encoding: 'utf8',
		env: { ...process.env, TMPDIR, TEMP: TMPDIR, TMP: TMPDIR, CLAUDE_PLUGIN_ROOT: ROOT },
	});

	assert.equal(matcher, '*');
	assert.equal(status, 0, stderr);

	return stdout ? JSON.parse(stdout) : null;
}

const call = (session_id, tool_name, tool_input) => ({
	hook_event_name: 'PreToolUse',
	session_id,
	cwd: '/',
	tool_name,
	tool_input,
});
const START = { command: 'node /x/scripts/create-pr-artifacts.mjs collect 7' };
const COMMIT = { command: 'git commit -m x' };
const GITHUB = { url: 'https://github.com/login' };

describe('the hook of the plugin', () => {
	it('leaves a session alone until this skill runs in it, and guards that one from then on', () => {
		assert.equal(hook(call('one', 'openBrowserPage', GITHUB)), null);
		assert.equal(hook(call('one', 'Bash', START)), null);

		const refused = hook(call('one', 'openBrowserPage', GITHUB));

		assert.equal(refused.permissionDecision, 'deny');
		assert.deepEqual(refused.hookSpecificOutput, {
			hookEventName: 'PreToolUse',
			permissionDecision: 'deny',
			permissionDecisionReason: refused.permissionDecisionReason,
		});
		assert.equal(hook(call('one', 'Bash', COMMIT)).permissionDecision, 'ask');
		assert.equal(hook(call('one', 'Read', { file_path: 'a' })), null);
		assert.equal(hook(call('two', 'Bash', COMMIT)), null);
	});

	it('reads the other shape of a call, with its arguments as text and several calls at once', () => {
		assert.equal(hook({ sessionId: 'three', toolName: 'bash', toolArgs: JSON.stringify(START) }), null);
		assert.equal(
			hook({
				sessionId: 'three',
				toolCalls: [
					{ id: '1', name: 'bash', args: JSON.stringify(COMMIT) },
					{ id: '2', name: 'computer-use-exec_js', args: '{"code":"x"}' },
				],
			}).permissionDecision,
			'deny',
		);
		assert.equal(hook({ sessionId: 'three', somethingElse: true }).permissionDecision, 'ask');
	});

	it('judges the call that starts the skill too', () => {
		const command = `${START.command} && open https://github.com`;

		assert.equal(hook(call('four', 'Bash', { command })).permissionDecision, 'deny');
	});
});
