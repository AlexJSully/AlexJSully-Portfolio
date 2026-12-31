import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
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
async function printed({ data = { change: CHANGE }, code = {}, ...state } = {}) {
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

	for (const [path, text] of Object.entries(code)) {
		mkdirSync(dirname(join(run.dir, 'head', path)), { recursive: true });
		writeFileSync(join(run.dir, 'head', path), text);
		writeFileSync(join(run.dir, 'head.downloaded'), 'x');
	}

	return forms(run);
}

describe('forms', () => {
	it('prints the forms and the rules of the artifacts that could apply, below the behaviours to cover', async () => {
		const text = await printed();

		assert.match(
			text,
			/^Behaviours to show:\n- menu: A visitor presses Menu\. Before: Nothing happens\. After: The menu opens\.\n/,
		);
		assert.match(text, /Seen by: A visitor of the site\./);
		assert.match(text, /\{"madeWith":\{"model":""[^}]*\},"sources":\{.*"terms":\[.*"scene":\{.*"performance":\{/);
		assert.match(text, /`covers` names, by `id`[\s\S]*Demo: 1 to/);
		assert.ok(!text.includes('"states":[{'));
	});

	it('refuses a change that is missing or says nothing, with every mistake', async () => {
		const vague = { ...CHANGE, behaviours: [{ ...CHANGE.behaviours[0], situation: '', files: ['x.ts'] }] };

		await assert.rejects(printed({ data: null }), { exitCode: EXIT.usage, message: /Write .*data\.json first/ });
		await assert.rejects(printed({ data: { madeWith: { model: 'x' } } }), {
			exitCode: EXIT.invalidData,
			message: /- change: is missing/,
		});
		await assert.rejects(printed({ data: { change: vague } }), {
			exitCode: EXIT.invalidData,
			message: /situation: needs text\n- .*files\[0\]: "x\.ts" is not a file/,
		});
	});

	it('asks for nothing else yet, such as the name of the model', async () => {
		assert.match(await printed({ data: { change: CHANGE } }), /"madeWith"/);
	});

	it('says whose design the pages take, and nothing without one', async () => {
		const look = { name: 'Shop', dir: 'shop', source: 'its style sheets' };

		assert.match(
			await printed({ looks: { change: look } }),
			/that of Shop \(colours from its style sheets\)\. If that is the wrong design/,
		);
		assert.ok(!(await printed({ looks: { app: null, change: null } })).includes('Look of the pages'));
	});

	it('says what is worth measuring for what the change is about, and for nothing else', async () => {
		const text = await printed({ data: { change: { ...CHANGE, about: ['game'] } } });

		assert.match(text, /The change is about game\. A menu, not a checklist/);
		assert.match(text, /- game, performance: [^\n]*frame rate/);
		assert.ok(!text.includes('- interface, '));
	});

	it('shows where the pull request changes its own uses, for the contract alone', async () => {
		const data = { change: { ...CHANGE, publicChanges: ['openMenu'] } };
		const patch = '@@ -1 +1 @@\n-openMenu(1);\n+showMenu(1);';
		const files = [...CONTEXT.files, { path: 'examples/a.ts', patch, additions: 1, deletions: 1 }];
		const uses =
			/Take `calls` in the contract from these:\n- openMenu, in examples\/a\.ts: openMenu\(1\);\n {2}now: showMenu\(1\);/;

		assert.match(await printed({ data, files, verdicts: { contract: yes() } }), uses);
		assert.doesNotMatch(await printed({ data, files, verdicts: { architecture: yes() } }), /openMenu\(1\)/);
	});

	it('prints the form of a contract only when the change names something that others use', async () => {
		const verdicts = { contract: yes(), architecture: yes() };
		const without = { change: { ...CHANGE, publicChanges: [] } };

		assert.match(await printed({ verdicts }), /"contract":\{[\s\S]*Contract: someone who uses this project/);
		assert.match(await printed({ verdicts: { contract: yes() } }), /Application:[\s\S]*"outcome":\{"unchanged"/);
		assert.doesNotMatch(await printed({ verdicts, data: without }), /[Cc]ontract/);
		assert.match(await printed({ verdicts: { contract: yes({ asked: true }) }, data: without }), /"contract":\{/);
	});

	it('asks for records, and says how the application runs, only when the change names data', async () => {
		const verdicts = { architecture: yes() };
		const text = await printed({ verdicts });

		assert.match(text, /"recorded":\{"inputs"[\s\S]*`recorded` of `data` fills the boxes/);
		assert.match(text, /Application:/);
		assert.doesNotMatch(
			await printed({ verdicts, data: { change: { ...CHANGE, data: [] } } }),
			/recorded|Application:/,
		);
		assert.doesNotMatch(await printed({ verdicts: { 'code-tour': yes() } }), /recorded|Application:/);
	});

	it('repeats what the user asked for', async () => {
		assert.match(
			await printed({ verdicts: { demo: yes({ asked: true }) } }),
			/The user asked for demo\. Make each one/,
		);
	});

	it('leaves out the application when no artifact runs it', async () => {
		assert.ok(!(await printed({ verdicts: { 'code-tour': yes() } })).includes('Application:'));
	});

	it('shows how to describe an application it does not recognize', async () => {
		assert.match(
			await printed({ app: null, project: { dir: 'packages/go', file: 'go.mod' } }),
			/Application: not recognized[\s\S]*"dir":"packages\/go"[^\n]*"start":""[\s\S]*project of packages\/go\/go\.mod/,
		);
	});

	it('prints the form of a scene, and what the project has for one, only where an artifact opens a page', async () => {
		const code = { 'src/main.ts': 'window.__STORE = store;\n' };
		const text = await printed({ code });

		assert.match(
			text,
			/What the project has for a `scene`, in .*head:\nTest hooks: window\.__STORE in src\/main\.ts\n/,
		);
		assert.match(text, /"scene":\{"about":""/);
		assert.match(text, /`scene` puts every page/);
		assert.doesNotMatch(await printed(), /What the project has/);

		const command = await printed({ code, app: null, project: { dir: '', file: 'go.mod' } });

		assert.doesNotMatch(command, /"scene":|`scene`/);
	});

	it('says that a command which may be a tool never runs, and when nothing is known to serve a page', async () => {
		const text = await printed({
			app: { ...APP, start: null, unproven: 'npm run start' },
			verdicts: { 'visual-diff': yes() },
		});

		assert.match(text, /`npm run start` never runs/);
		assert.match(text, /No command is known to serve a page/);
	});

	it('says that the screens of a mobile app cannot be filmed when nothing opens it in a browser', async () => {
		const native = { ...APP, start: null };

		assert.match(await printed({ app: native, isMobileApp: true }), /mobile app that nothing opens in a browser/);
		assert.match(await printed({ app: null, isMobileApp: true }), /mobile app that nothing opens in a browser/);
		assert.doesNotMatch(await printed({ isMobileApp: true }), /nothing opens in a browser/);
		assert.doesNotMatch(await printed({ app: native }), /nothing opens in a browser/);
	});

	it('says how a demo opens an extension of VS Code, only when there can be a demo', async () => {
		const app = { ...APP, start: null, isWebExtension: true };
		const text = await printed({ app, verdicts: { demo: yes(), 'visual-diff': yes() } });
		const without = await printed({ app, verdicts: { 'visual-diff': yes() } });

		assert.match(text, /"start":"npx --no -- vscode-test-web [^"]*--port=\{port\} [^"]*demo\/workspace"/);
		assert.match(text, /`iframe\.webview >> frame >> iframe >> frame >> /);
		assert.ok(!text.includes('No command is known to serve a page'));
		assert.ok(!without.includes('vscode-test-web'));
	});

	it('says where built files are looked for, and leaves out how to serve a page that no artifact needs', async () => {
		const text = await printed({ app: { ...APP, start: null }, verdicts: { performance: yes() } });

		assert.match(text, /Built files are looked for in [^\n]*`build`/);
		assert.ok(!text.includes('No command is known to serve a page'));
	});
});
