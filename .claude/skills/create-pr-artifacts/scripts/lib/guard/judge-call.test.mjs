import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { judgeCall, startsSkill } from './judge-call.mjs';

const SCRIPT = 'node "/plugins/create-pr-artifacts/scripts/create-pr-artifacts.mjs"';
const page = (url) => ({ url });

const REFUSED = [
	['computer-use-exec_js', { code: 'sky.launchApp("Google Chrome")' }],
	['mcp__computer-use__left_click', { coordinate: [1, 1] }],
	['computer', { action: 'screenshot' }],
	['mcp__applescript__run', { script: 'x' }],
	['mcp__peekaboo__click', {}],
	['mcp__claude-in-chrome__navigate', page('http://localhost:3000')],
	['mcp__plugin_browser-use_browser-use__browser_exec', { code: 'page_info()' }],
	['openBrowserPage', page('https://github.com/octo/app/pull/7')],
	['open_simple_browser', page('github.com/login')],
	['microsoft-playwright-mcp-browser_navigate', page('https://github.com/login')],
	['mcp__plugin_playwright_playwright__browser_navigate', page('http://localhost.example.com')],
	['mcp__playwright__browser_navigate', page('http://localhost:3000@example.com')],
	['mcp__playwright__browser_navigate', page('//example.com')],
	['mcp__playwright__browser_run_code', { code: "await page.goto('https://github.com/login')" }],
	['run_playwright_code', { code: 'chromium.connectOverCDP("http://127.0.0.1:9222")' }],
	['mcp__chrome-devtools__new_page', page('chrome://settings')],
	['Bash', { command: 'open https://github.com/login' }],
	['run_in_terminal', { command: 'gh auth login --web' }],
	['bash', { command: ['osascript', '-e', 'x'] }],
	['Bash', { command: 'npx playwright codegen' }],
	['Bash', { command: 'chromium --headless --remote-debugging-port=9222' }],
	['Bash', { command: "node - <<'EOF'\nchromium.launch({ headless: false })\nEOF" }],
	['Bash', { command: `python3 -c 'import subprocess; subprocess.run(["open", "https://github.com"])'` }],
	['Bash', { command: `node -e "git(['push']); spawn('open', ['index.html'])" && git push` }],
];

const ASKED = [
	['openBrowserPage', page('http://localhost:3000/menu')],
	['mcp__playwright__browser_navigate', page('http://127.0.0.1:8080')],
	['mcp__playwright__browser_navigate', page('http://[::1]:8080')],
	['mcp__playwright__browser_navigate', page('localhost:8080')],
	['mcp__playwright__browser_click', { ref: 'e1' }],
	['click_element', { pageId: 'a' }],
	['Bash', { command: 'git push' }],
	['run_in_terminal', { command: 'cd app && gh pr edit 7 --body-file a.md' }],
	['execute_command', { command_line: 'git commit -m x' }],
	['Bash', { command: 'python3 -c \'import subprocess; subprocess.run(["git", "commit"])\'' }],
	['Bash', { command: 'sudo ls' }],
	['Bash', { command: `${SCRIPT} publish --run /tmp/x --yes` }],
	['Bash', { command: `${SCRIPT} attach 7 --file a.mp4 --asked "add it" --yes` }],
	['Bash', { command: `${SCRIPT} prepare --run /tmp/x --allow-unconfined` }],
	['mcp__github__update_pull_request', { number: 7 }],
	['mcp_gitkraken_git_commit', {}],
	['mcp__git__git_fetch', {}],
	['mcp__github__update_issue_status', { number: 7 }],
	['mcp__github__mark_notification_read', { id: 7 }],
	['mcp__github__pull_request_review_write', { number: 7 }],
	['mcp__gitlab__get_or_create_label', {}],
	['mcp__gitlab__merge_merge_request_and_get_status', {}],
	['Bash', { command: 'git remote -v remove origin' }],
	['Bash', { command: 'if npm test; then git push; fi' }],
	['Bash', { command: `python3 -c 'import subprocess; subprocess.run(["ssh", "example.com", "true"])'` }],
	['', {}],
	['Bash', null],
	['Bash', 'git commit'],
	['bash', { command: ['bash', '-lc', 'git push origin main'] }],
	['Bash', { command: 'node "$S" publish --yes' }],
	['Bash', { command: `${SCRIPT} publish $(echo --yes)` }],
	['Bash', { command: 'node x/create-pr-artifacts.m?s publish --yes' }],
	['Bash', { command: 'rm -rf /tmp/create-pr-artifacts.guarded' }],
];

const FREE = [
	['Read', { file_path: 'a.md' }],
	['Edit', { file_path: 'a.md', new_string: 'open https://github.com and git commit' }],
	['WebFetch', page('https://nodejs.org')],
	['Bash', { command: 'npm test && git status' }],
	['Bash', { command: 'grep -rn "git commit" docs' }],
	['Bash', { command: 'gh pr view 7 --json body' }],
	['Bash', { command: `${SCRIPT} collect 7` }],
	['Bash', { command: `${SCRIPT} publish --run /tmp/x` }],
	['Bash', { command: `${SCRIPT} publish --run "$RUN"` }],
	['mcp__github__get_pull_request', { number: 7 }],
	['mcp__github__list_issues', {}],
	['mcp__github__get_commit', { sha: 'a' }],
	['mcp__github__pull_request_read', { number: 7 }],
	['mcp__gitlab__get_merge_request', { id: 7 }],
	['mcp__git__git_status', {}],
	['TodoWrite', { todos: [] }],
];

describe('judgeCall', () => {
	for (const [decision, calls] of [
		['deny', REFUSED],
		['ask', ASKED],
		[null, FREE],
	]) {
		for (const [name, input] of calls) {
			it(`answers ${decision ?? 'nothing'} to ${name || 'a call without a name'} ${JSON.stringify(input)}`, () => {
				const judged = judgeCall({ name, input });

				assert.equal(judged?.decision ?? null, decision, judged?.reason);
				assert.equal(Boolean(judged?.reason), decision !== null);
			});
		}
	}

	it('says how to go on without the browser', () => {
		const { reason } = judgeCall({ name: 'openBrowserPage', input: page('https://github.com/login') });

		assert.match(reason, /`gh <command> --help`/);
	});
});

describe('startsSkill', () => {
	it('knows the script of this skill in a command, and nowhere else', () => {
		assert.ok(startsSkill({ name: 'Bash', input: { command: `cd /tmp && ${SCRIPT} collect 7` } }));
		assert.ok(startsSkill({ name: 'bash', input: { command: 'node scripts/create-pr-artifacts.mjs --help' } }));
		assert.ok(!startsSkill({ name: 'Bash', input: { command: 'cat scripts/create-pr-artifacts.mjs' } }));
		assert.ok(!startsSkill({ name: 'Read', input: { file_path: 'scripts/create-pr-artifacts.mjs' } }));
	});
});
