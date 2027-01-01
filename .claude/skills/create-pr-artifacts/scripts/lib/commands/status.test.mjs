import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { DATA, auditWith, buildWith, newRun } from '../../test-support/build-run.mjs';
import { status } from './status.mjs';

const folders = [];

afterEach(() => folders.splice(0).forEach((folder) => rmSync(folder, { recursive: true, force: true })));

/** Creates a run in which three artifacts could apply, and writes its data. */
function start(data) {
	const run = newRun();
	const yes = { applies: true, reason: 'x' };

	folders.push(run.dir);
	run.verdicts = { 'code-tour': yes, architecture: yes, performance: yes };

	if (data) {
		writeFileSync(join(run.dir, 'data.json'), JSON.stringify(data));
	}

	return run;
}

const { madeWith, change, sources, 'code-tour': tour, architecture } = DATA;
const SHARED = { madeWith, change: { ...change, calls: [], fixes: '' }, sources };
const nextOf = (text) => /^Next: (.*)$/m.exec(text)[1];

describe('status', () => {
	it('sends to the form of the change first, and to correct it', () => {
		assert.match(nextOf(status(start())), /write .*data\.json.*forms --run ".*" --only change/);

		const broken = status(start({ change: {} }));

		assert.match(nextOf(broken), /correct `change`.*then: forms --run/);
	});

	it('names the forms that are filled in, and those that are missing', () => {
		const run = start({ ...SHARED, 'code-tour': tour });

		mkdirSync(join(run.dir, 'data'), { recursive: true });
		writeFileSync(join(run.dir, 'data', 'architecture.json'), JSON.stringify({ skip: 'Same parts.' }));

		const text = status(run);

		assert.match(
			text,
			/- code-tour: filled in\n- architecture: skipped, because: Same parts\.\n- performance: no form yet/,
		);
		assert.match(nextOf(text), /forms --run ".*" --only performance$/);
	});

	it('sends to a build, to the audit, and to a build again when the data changed', async () => {
		const run = start();
		const data = { ...SHARED, 'code-tour': tour, architecture, performance: { skip: 'Nothing costs more.' } };

		writeFileSync(join(run.dir, 'data.json'), JSON.stringify(data));
		assert.match(nextOf(status(run)), /^build --run/);

		await buildWith(run, data);
		assert.match(status(run), /- code-tour: a draft, which waits for its audit/);
		assert.match(nextOf(status(run)), /answer .*audit\.md.*then: audit --run/);

		await auditWith(run);
		assert.match(status(run), /- code-tour: ready, in .*code-tour\.html/);
		assert.match(nextOf(status(run)), /publish --run/);

		writeFileSync(join(run.dir, 'data.json'), JSON.stringify({ ...data, look: { skip: 'x' } }));
		assert.match(nextOf(status(run)), /the data changed.*build --run/);
	});

	it('gives the links of what is on the pull request', async () => {
		const run = start();

		await buildWith(run, { ...SHARED, 'code-tour': tour, architecture, performance: { skip: 'Nothing.' } });
		await auditWith(run);
		run.published = Object.fromEntries(
			['code-tour', 'architecture'].map((name, index) => [
				name,
				{ url: `https://example.com/${index + 1}`, sum: run.results[name].sums.file },
			]),
		);

		const text = status(run);

		assert.match(text, /- code-tour: published, https:\/\/example\.com\/1/);
		assert.match(nextOf(text), /give the user the links/);

		run.published.architecture.sum = 'that of an earlier build';
		assert.match(status(run), /- architecture: ready, in /);
		assert.match(nextOf(status(run)), /publish --run/);
	});

	it('repeats what holds for the whole session', () => {
		assert.match(status(start()), /These hold for this whole session/);
	});
});
