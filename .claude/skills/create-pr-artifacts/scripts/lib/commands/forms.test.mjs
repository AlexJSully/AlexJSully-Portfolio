import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { CHANGE, CONTEXT } from '../../test-support/forms.mjs';
import { EXIT } from '../core/cli-error.mjs';
import { MAX_OUTPUT } from '../core/output.mjs';
import { createRun } from '../core/run-state.mjs';
import { forms } from './forms.mjs';

const APP = { kind: 'node', dir: '', start: 'npm start', outputDir: null };
const yes = (more) => ({ applies: true, reason: 'x', ...more });

const folders = [];

afterEach(() => folders.splice(0).forEach((folder) => rmSync(folder, { recursive: true, force: true })));

/** Returns what `forms` prints for a run in which some artifacts apply. */
async function printed({ data = { change: CHANGE }, code = {}, only, ...state } = {}) {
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

	return forms(run, { only });
}

describe('forms', () => {
	it('prints what every artifact shares and how to print each form, below the behaviours to cover', async () => {
		const text = await printed();

		assert.match(
			text,
			/^Behaviours to show:\n- menu: A visitor presses Menu\. Before: Nothing happens\. After: The menu opens\.\n/,
		);
		assert.match(text, /Seen by: A visitor of the site\./);
		assert.match(text, /\{"madeWith":\{"model":""[^}]*\},"sources":\{/);
		assert.match(text, /`covers` names, by `id`/);
		assert.match(text, /\n- demo: [^\n]*forms --run "[^"]+" --only demo\n/);
		assert.match(text, /\n- performance: [^\n]*--only performance\n/);
		assert.match(text, /When every file is there: build --run "/);
		assert.ok(!text.includes('- visual-diff:'));
		assert.ok(!text.includes('"performance":{'));
	});

	it('prints one form with its rules, its example and the file it goes into', async () => {
		const text = await printed({ only: 'performance' });

		assert.match(text, /^## performance\nWrite this into .*[\\/]data[\\/]performance\.json:\n\{/);
		assert.match(text, /An example, for a made-up change of a shop\. Take its form and none of its words: \{/);
		assert.ok(!text.includes('## demo') && !text.includes('Behaviours to show'));
		assert.match(await printed({ only: 'terms' }), /^## terms\nAdd this to .*data\.json, as `terms`:/);
	});

	it('prints the form of the change before there is a data file', async () => {
		assert.match(await printed({ data: null, only: 'change' }), /^## change\n[^\n]*\n.*"behaviours":\[/);
	});

	it('prints as many forms as one output holds, and says how to print the rest', async () => {
		const names = ['code-tour', 'architecture', 'contract', 'demo', 'network', 'performance', 'bug-fix'];
		const verdicts = Object.fromEntries(names.map((name) => [name, yes({ asked: true })]));
		const text = await printed({ verdicts, only: names.join(', ') });
		const shown = names.filter((name) => text.includes(`## ${name}\n`));

		assert.ok(Buffer.byteLength(text) <= MAX_OUTPUT, `${Buffer.byteLength(text)} bytes`);
		assert.ok(shown.length > 0 && shown.length < names.length);
		assert.ok(text.endsWith(`--only ${names.slice(shown.length).join(',')}`));
	});

	it('refuses a form that this change has no use for, and names the others', async () => {
		await assert.rejects(printed({ only: 'visual-diff,demo' }), {
			exitCode: EXIT.usage,
			message: /No form to print for visual-diff\. There are: .*demo/,
		});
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
		const data = { change: { ...CHANGE, about: ['game'] } };
		const text = await printed({ data, only: 'performance' });

		assert.match(text, /The change is about game\. A menu, not a checklist/);
		assert.match(text, /- game, performance: [^\n]*frame rate/);
		assert.ok(!text.includes('- interface, '));
		assert.ok(!text.includes('- game, demo'));
	});

	it('shows where the pull request changes its own uses, for the contract alone', async () => {
		const data = { change: { ...CHANGE, publicChanges: ['openMenu'] } };
		const patch = '@@ -1 +1 @@\n-openMenu(1);\n+showMenu(1);';
		const files = [...CONTEXT.files, { path: 'examples/a.ts', patch, additions: 1, deletions: 1 }];
		const uses =
			/Take `calls` in the contract from these:\n- openMenu, in examples\/a\.ts: openMenu\(1\);\n {2}now: showMenu\(1\);/;

		const verdicts = { contract: yes(), architecture: yes() };

		assert.match(await printed({ data, files, verdicts, only: 'contract' }), uses);
		assert.doesNotMatch(await printed({ data, files, verdicts, only: 'architecture' }), /openMenu\(1\)/);
	});

	it('offers a contract only when the change names something that others use', async () => {
		const verdicts = { contract: yes(), architecture: yes() };
		const without = { change: { ...CHANGE, publicChanges: [] } };

		assert.match(await printed({ verdicts }), /\n- contract: /);
		assert.match(await printed({ verdicts: { contract: yes() } }), /Application:/);
		assert.doesNotMatch(await printed({ verdicts, data: without }), /[Cc]ontract/);
		assert.match(await printed({ verdicts: { contract: yes({ asked: true }) }, data: without }), /\n- contract: /);
		assert.match(await printed({ verdicts, only: 'contract' }), /Contract: someone who uses this project/);
	});

	it('asks for records, and says how the application runs, only when the change names data', async () => {
		const verdicts = { architecture: yes() };
		const text = await printed({ verdicts });
		const form = await printed({ verdicts, only: 'architecture.data' });

		assert.match(text, /\n- architecture\.data, right after architecture, [^\n]*--only architecture\.data\n/);
		assert.match(form, /"recorded":\{"inputs"[\s\S]*`recorded` of `data` fills the boxes/);
		assert.match(text, /Application:/);
		assert.doesNotMatch(
			await printed({ verdicts, data: { change: { ...CHANGE, data: [] } } }),
			/architecture\.data|Application:/,
		);
		assert.doesNotMatch(await printed({ verdicts: { 'code-tour': yes() } }), /architecture\.data|Application:/);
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

	it('offers a scene only where an artifact opens a page, and shows what the project has for one', async () => {
		const code = { 'src/main.ts': 'window.__STORE = store;\n' };
		const text = await printed({ code, only: 'scene' });

		assert.match(
			text,
			/What the project has for a `scene`, in .*head:\nTest hooks: window\.__STORE in src\/main\.ts/,
		);
		assert.match(text, /"about":""/);
		assert.doesNotMatch(await printed({ only: 'scene' }), /What the project has/);
		assert.match(await printed({ code }), /`scene` puts a page [^\n]*--only scene\n/);
		assert.doesNotMatch(await printed({ code, app: null, project: { dir: '', file: 'go.mod' } }), /`scene`/);
	});

	it('says that a command which may be a tool never runs, and when nothing is known to serve a page', async () => {
		const text = await printed({
			app: { ...APP, start: null, unproven: 'npm run start' },
			verdicts: { 'visual-diff': yes() },
		});

		assert.match(text, /`npm run start` never runs/);
		assert.match(text, /No command is known to serve a page[^\n]*"serve":"dist" serves that folder/);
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
		const verdicts = { demo: yes(), 'visual-diff': yes() };
		const text = await printed({ app, verdicts, only: 'demo' });
		const without = await printed({ app, verdicts, only: 'visual-diff' });

		assert.match(text, /"start":"npx --no -- vscode-test-web [^"]*--port=\{port\} [^"]*demo\/workspace"/);
		assert.match(text, /`iframe\.webview >> frame >> iframe >> frame >> /);
		assert.ok(!(await printed({ app, verdicts })).includes('No command is known to serve a page'));
		assert.ok(!without.includes('vscode-test-web'));
	});

	it('says where built files are looked for, and leaves out how to serve a page that no artifact needs', async () => {
		const text = await printed({ app: { ...APP, start: null }, verdicts: { performance: yes() } });

		assert.match(text, /Built files are looked for in [^\n]*`build`/);
		assert.ok(!text.includes('No command is known to serve a page'));
	});
});
