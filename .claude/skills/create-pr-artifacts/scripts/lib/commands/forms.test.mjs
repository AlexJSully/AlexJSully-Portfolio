import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { CHANGE, CONTEXT } from '../../test-support/forms.mjs';
import { EXIT } from '../core/cli-error.mjs';
import { createRun } from '../core/run-state.mjs';
import { forms } from './forms.mjs';

const APP = { kind: 'node', dir: '', start: 'npm start', outputDir: null };
const yes = (more) => ({ applies: true, reason: 'x', ...more });

const folders = [];

afterEach(() => folders.splice(0).forEach((folder) => rmSync(folder, { recursive: true, force: true })));

/** Returns what `forms` prints for a run in which some artifacts apply. */
function printed({ data = { change: CHANGE }, ...state } = {}) {
	const run = createRun({
		repo: 'o/r',
		number: 7,
		files: CONTEXT.files,
		app: APP,
		project: null,
		verdicts: { demo: yes(), performance: yes(), 'visual-diff': { applies: false, reason: 'x' } },
		...state,
	});

	folders.push(run.dir);

	if (data) {
		writeFileSync(join(run.dir, 'data.json'), JSON.stringify(data));
	}

	return forms(run);
}

describe('forms', () => {
	it('prints the forms and the rules of the artifacts that could apply, below the behaviours to cover', () => {
		const text = printed();

		assert.match(
			text,
			/^Behaviours to show:\n- menu: A visitor presses Menu\. Before: Nothing happens\. After: The menu opens\.\n/,
		);
		assert.match(text, /Seen by: A visitor of the site\./);
		assert.match(text, /\{"madeWith":\{"model":""[^}]*\},"performance":\{/);
		assert.match(text, /`covers` names, by `id`[\s\S]*Demo: 1 to/);
		assert.ok(!text.includes('"states":[{'));
	});

	it('refuses a change that is missing or says nothing, with every mistake', () => {
		const vague = { ...CHANGE, behaviours: [{ ...CHANGE.behaviours[0], situation: '', files: ['x.ts'] }] };

		assert.throws(() => printed({ data: null }), { exitCode: EXIT.usage, message: /Write .*data\.json first/ });
		assert.throws(() => printed({ data: { madeWith: { model: 'x' } } }), {
			exitCode: EXIT.invalidData,
			message: /- change: is missing/,
		});
		assert.throws(() => printed({ data: { change: vague } }), {
			exitCode: EXIT.invalidData,
			message: /situation: needs text\n- .*files\[0\]: "x\.ts" is not a file/,
		});
	});

	it('asks for nothing else yet, such as the name of the model', () => {
		assert.match(printed({ data: { change: CHANGE } }), /"madeWith"/);
	});

	it('repeats what the user asked for', () => {
		assert.match(printed({ verdicts: { demo: yes({ asked: true }) } }), /The user asked for demo\. Make each one/);
	});

	it('leaves out the application when no artifact runs it', () => {
		assert.ok(!printed({ verdicts: { architecture: yes() } }).includes('Application:'));
	});

	it('shows how to describe an application it does not recognize', () => {
		assert.match(
			printed({ app: null, project: { dir: 'packages/go', file: 'go.mod' } }),
			/Application: not recognized[\s\S]*"dir":"packages\/go"[^\n]*"start":""[\s\S]*project of packages\/go\/go\.mod/,
		);
	});

	it('says that a command which may be a tool never runs, and when nothing is known to serve a page', () => {
		const text = printed({
			app: { ...APP, start: null, unproven: 'npm run start' },
			verdicts: { 'visual-diff': yes() },
		});

		assert.match(text, /`npm run start` never runs/);
		assert.match(text, /No command is known to serve a page/);
	});

	it('says how a demo opens an extension of VS Code, only when there can be a demo', () => {
		const app = { ...APP, start: null, isWebExtension: true };
		const text = printed({ app, verdicts: { demo: yes(), 'visual-diff': yes() } });
		const without = printed({ app, verdicts: { 'visual-diff': yes() } });

		assert.match(text, /"start":"npx --no -- vscode-test-web [^"]*--port=\{port\} [^"]*demo\/workspace"/);
		assert.match(text, /`iframe\.webview >> frame >> iframe >> frame >> /);
		assert.ok(!text.includes('No command is known to serve a page'));
		assert.ok(!without.includes('vscode-test-web'));
	});

	it('says where built files are looked for, and leaves out how to serve a page that no artifact needs', () => {
		const text = printed({ app: { ...APP, start: null }, verdicts: { performance: yes() } });

		assert.match(text, /Built files are looked for in [^\n]*`build`/);
		assert.ok(!text.includes('No command is known to serve a page'));
	});
});
