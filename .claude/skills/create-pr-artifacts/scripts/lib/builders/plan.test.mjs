import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { APP } from '../../test-support/example-site.mjs';
import { ARCHITECTURE, GOOD } from '../../test-support/forms.mjs';
import { PULL, SOURCES } from '../../test-support/pull-request.mjs';
import { CliError } from '../core/cli-error.mjs';
import { canConfine } from '../project/confine.mjs';
import { planArtifacts } from './plan.mjs';

const ICON = 'data:image/png;base64,AAAA';
const NOT_RECORDED = { ...ARCHITECTURE, data: { skip: 'It only renames.' } };
const SCENE = { about: 'One map.[^why]', synthetic: true };
const TERMS = [{ term: 'retry', technical: 'A new attempt.[^docs]' }];

let settings;

before(() => {
	settings = {
		...PULL,
		dir: mkdtempSync(join(tmpdir(), 'plan-')),
		app: APP,
		unconfined: !canConfine(),
		added: [{ path: 'fixture.json', text: '{}' }],
		files: [],
		homepage: 'https://app.example.com/start',
		scene: SCENE,
		screen: { show: 'desktop', reason: 'Nothing says it is a phone.' },
		terms: TERMS,
		sources: SOURCES,
	};

	for (const side of ['base', 'head']) {
		mkdirSync(join(settings.dir, side));
		writeFileSync(
			join(settings.dir, side, 'a.cjs'),
			`console.log('measure Rows: ${side === 'base' ? 9 : 1} count')`,
		);
	}
});

after(() => rmSync(settings.dir, { recursive: true, force: true }));

/** Plans some artifacts, with a running application that notes who asks for it. */
function plan(data, { run = {}, look = null, asked = [] } = {}) {
	const live = {
		get: async (sides) => {
			asked.push(sides);

			return {
				run: { ...settings, ...run },
				browser: { version: () => '150.1' },
				mayContinue: () => false,
				urlOf: () => assert.fail('nothing should be served'),
			};
		},
	};

	return planArtifacts({ ...settings, ...run }, data, {
		getFile: async () => 'one\ntwo\n',
		live,
		lookFor: () => look,
	});
}

const named = (steps, name) => steps.find((step) => step.name === name);

describe('planArtifacts', () => {
	it('puts what runs no code first, each in its own order', () => {
		const data = { ...GOOD, architecture: NOT_RECORDED };
		const names = plan(data).map(({ name }) => name);

		assert.deepEqual(names.slice(0, 3), ['code-tour', 'architecture', 'contract']);
		assert.deepEqual(names.slice(3), ['bug-fix', 'network', 'visual-diff', 'performance', 'demo']);
	});

	it('gives the application, the screen and the scene only to what runs code', () => {
		const steps = plan({ 'code-tour': GOOD['code-tour'], performance: GOOD.performance });
		const [tour, performance] = ['code-tour', 'performance'].map((name) => named(steps, name).run);

		assert.deepEqual([tour.app, tour.screen, tour.scene], [null, null, undefined]);
		assert.deepEqual([tour.added, performance.added], [[], settings.added]);
		assert.deepEqual([performance.app, performance.scene], [APP, SCENE]);
		assert.equal(performance.screen.show, 'desktop');
	});

	it('gives each artifact only the sources that its texts, its scene or its terms name', () => {
		const performance = { ...GOOD.performance, note: 'It asks again.[^retry]' };
		const steps = plan({ contract: { summary: 'x', entries: [] }, performance });

		assert.deepEqual(Object.keys(named(steps, 'contract').run.sources), ['docs']);
		assert.deepEqual(Object.keys(named(steps, 'performance').run.sources), ['retry', 'why', 'docs']);
	});

	it("knows the project's own site only with its icon, over https", () => {
		const siteWith = (homepage, icon = ICON) =>
			plan({ 'code-tour': GOOD['code-tour'] }, { run: { homepage }, look: { icon } })[0].run.site;

		assert.deepEqual(siteWith('https://app.example.com/start'), { host: 'app.example.com', icon: ICON });
		assert.deepEqual(
			[siteWith('http://app.example.com'), siteWith(null), siteWith('no address')],
			[null, null, null],
		);
		assert.equal(siteWith('https://app.example.com', null), null);
	});

	it('starts nothing for a page that is only from the code', async () => {
		const asked = [];
		const [tour] = plan({ 'code-tour': { ...GOOD['code-tour'], flow: null } }, { asked });
		const made = await tour.measure();

		assert.equal(made.measured.stops.length, 1);
		assert.deepEqual([asked, made.versions], [[], undefined]);
	});

	it('names the programs that ran, and the browser only where a page was opened', async () => {
		const asked = [];
		const [timing] = GOOD.performance.timing;
		const performance = { note: 'x', timing: [{ ...timing, command: 'node a.cjs' }] };
		const run = { app: { ...APP, kind: 'none' } };
		const [step] = plan({ performance }, { run, asked });
		const { versions, summary } = await step.measure();

		assert.equal(versions, `Node.js ${process.versions.node}`);
		assert.match(summary, /^Start: Rows 9 → 1/);
		assert.deepEqual(asked, [undefined]);
	});

	it('names each other tool that a command of the form or of the application uses, and none that a text names', async () => {
		const tools = join(settings.dir, 'home', 'tools');

		mkdirSync(tools, { recursive: true });

		for (const [name, version] of Object.entries({ go: '1.2.3', ruby: '3.4.5', php: '8.4.1' })) {
			writeFileSync(join(tools, name), `#!/bin/sh\necho ${name} ${version}\n`, { mode: 0o755 });
		}

		const [timing] = GOOD.performance.timing;
		const performance = { note: 'php', timing: [{ ...timing, command: 'ruby --version && node a.cjs' }] };
		const env = { PATH: `${tools}:${process.env.PATH}` };
		const [step] = plan({ performance }, { run: { app: { ...APP, kind: 'none', build: 'go build', env } } });

		assert.equal((await step.measure()).versions, `Node.js ${process.versions.node}, Go 1.2.3, Ruby 3.4.5`);
	});

	it('prepares only head for a demo that compares nothing', async () => {
		const sidesFor = async (compare) => {
			const [step] = planArtifacts(
				settings,
				{ demo: { ...GOOD.demo, compare } },
				{
					getFile: () => null,
					lookFor: () => null,
					live: {
						get: async (sides) => {
							throw new CliError(sides.join(' '));
						},
					},
				},
			);

			return step.measure().then(assert.fail, ({ message }) => message);
		};

		assert.deepEqual([await sidesFor(false), await sidesFor(true)], ['head', 'base head']);
	});
});
