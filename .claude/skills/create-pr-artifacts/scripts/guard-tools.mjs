#!/usr/bin/env node
// The hook that a host runs before each tool call. From the first command of this skill in a session on, it answers what
// must not happen there, and what the user has to be asked.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { judgeCall, startsSkill } from './lib/guard/judge-call.mjs';

/** Returns the arguments of a call, which some hosts write as text. */
function readInput(input) {
	return typeof input === 'string' && /^\s*[{[]/.test(input) ? JSON.parse(input) : (input ?? null);
}

/** Returns the calls that a payload holds, in any shape that hosts use. */
function callsIn({ toolCalls, tool_name, toolName, tool_input, toolArgs }) {
	const calls = toolCalls ?? [{ name: tool_name ?? toolName, args: tool_input ?? toolArgs }];

	return calls.map(({ name, args }) => ({ name: String(name ?? ''), input: readInput(args) }));
}

const payload = JSON.parse(await text(process.stdin));
const calls = callsIn(payload);
const session = createHash('sha256')
	.update(String(payload.session_id ?? payload.sessionId ?? ''))
	.digest('hex');
const folder = join(tmpdir(), 'create-pr-artifacts.guarded');
const mark = join(folder, session);

if (calls.some(startsSkill)) {
	mkdirSync(folder, { recursive: true });
	writeFileSync(mark, '');
}

if (existsSync(mark)) {
	const answers = calls.map(judgeCall).filter(Boolean);
	const answer = answers.find(({ decision }) => decision === 'deny') ?? answers[0];

	if (answer) {
		const decision = { permissionDecision: answer.decision, permissionDecisionReason: answer.reason };

		// One host reads the outer keys, and another the inner ones.
		console.log(JSON.stringify({ ...decision, hookSpecificOutput: { hookEventName: 'PreToolUse', ...decision } }));
	}
}
