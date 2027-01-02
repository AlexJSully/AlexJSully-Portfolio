import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { POLICY } from '../core/text/guard.mjs';
import { sumOf } from '../records/record.mjs';
import { publish } from './publish.mjs';

const HEAD = 'b'.repeat(40);

let run;

/** Notes what the files hold, as the audit does when it finishes them. */
function seal() {
	for (const result of Object.values(run.results).filter(({ status }) => status === 'ready')) {
		result.sums = {
			file: sumOf(readFileSync(result.file)),
			...(result.video && { video: sumOf(readFileSync(result.video)) }),
		};
	}
}

beforeEach(() => {
	const dir = mkdtempSync(join(tmpdir(), 'publish-'));
	const out = join(dir, 'out');

	mkdirSync(out);
	writeFileSync(
		join(out, 'code-tour.html'),
		`<meta http-equiv="Content-Security-Policy" content="${POLICY}"><p>Tour</p>`,
	);
	writeFileSync(join(out, 'demo.md'), '# Demo\n');
	writeFileSync(join(out, 'demo.mp4'), 'video');
	writeFileSync(join(dir, 'data.json'), '{}');
	run = {
		dir,
		url: 'https://github.com/o/r/pull/7',
		builtFrom: sumOf('{}'),
		repo: 'o/r',
		number: 7,
		headSha: HEAD,
		results: {
			'code-tour': { status: 'ready', file: join(out, 'code-tour.html') },
			demo: { status: 'ready', file: join(out, 'demo.md'), video: join(out, 'demo.mp4') },
			performance: { status: 'skipped', reason: 'x' },
			contract: { status: 'draft', file: join(dir, 'draft', 'contract.html') },
		},
	};
	seal();
});

afterEach(() => rmSync(run.dir, { recursive: true, force: true }));

/** Answers `gh`, recording each publish. */
function fakeGh({ head = HEAD, commit = HEAD, publishResult, viewResult } = {}) {
	const published = [];
	const gh = async (args) => {
		const ok = (stdout) => ({ status: 0, stdout, stderr: '' });

		if (args[0] === 'pr') {
			return ok(head);
		}

		if (args[1] === 'view') {
			return (
				viewResult ??
				ok(JSON.stringify({ url: `https://github.com/o/r/pull/7/artifacts/${args[3]}`, commitOid: commit }))
			);
		}

		return assert.fail(`gh ${args.join(' ')} reads nothing`);
	};
	const change = async (args, options) => {
		const ok = (stdout) => ({ status: 0, stdout, stderr: '' });

		published.push({ args: args.join(' '), cwd: options.cwd });

		return publishResult ?? ok(`created\t${published.length}\tname\tfile\t\n`);
	};

	return { gh: { gh, change }, published };
}

/** Publishes what the user saw in the list and agreed to. */
async function agree(options, gh) {
	await assert.rejects(publish(run, options, gh), { exitCode: 5 });

	return publish(run, { ...options, yes: true }, gh);
}

describe('publish', () => {
	it('does nothing until the user has agreed', async () => {
		const { gh, published } = fakeGh();

		await assert.rejects(
			publish(run, {}, gh),
			({ exitCode, message }) => exitCode === 5 && message.includes('code-tour.html'),
		);
		assert.deepEqual(published, []);
	});

	it('asks also when the request said to publish, and when the caller says yes to a list that nobody saw', async () => {
		const { gh, published } = fakeGh();

		run.publish = true;
		await assert.rejects(publish(run, { yes: true }, gh), {
			exitCode: 5,
			message:
				/^Nothing was published yet\. Show the user this list[\s\S]*also when they asked for that before:\n- code-tour: [\s\S]*Only after their yes to this question: publish --run "[^"]+" --yes$/,
		});
		assert.deepEqual(published, []);
	});

	it('asks again when the files are others than those that the user saw', async () => {
		const { gh, published } = fakeGh();

		await assert.rejects(publish(run, {}, gh), { exitCode: 5 });
		writeFileSync(run.results.demo.file, '# Another demo\n');
		seal();
		await assert.rejects(publish(run, { yes: true }, gh), { exitCode: 5 });
		assert.deepEqual(published, []);
	});

	it('asks again after each yes, also when nothing could be published', async () => {
		const { gh, published } = fakeGh();

		await agree({}, gh);
		await assert.rejects(publish(run, { yes: true }, gh), { exitCode: 5 });
		assert.equal(published.length, 2);

		const moved = fakeGh({ head: 'c'.repeat(40) });

		await assert.rejects(agree({}, moved.gh), { exitCode: 6 });
		await assert.rejects(publish(run, { yes: true }, gh), { exitCode: 5 });
		assert.equal(published.length, 2);
	});

	it('publishes nothing that was built from other data than there is now', async () => {
		const { gh, published } = fakeGh();

		writeFileSync(join(run.dir, 'data.json'), '{"change":{}}');
		await assert.rejects(publish(run, { yes: true }, gh), {
			exitCode: 2,
			message: /data\.json changed after the last build that finished/,
		});
		assert.deepEqual(published, []);
	});

	it('publishes each artifact on its own, tied to the head commit, and reads it back', async () => {
		const { gh, published } = fakeGh();
		const outcomes = await agree({}, gh);

		assert.deepEqual(outcomes, [
			{ name: 'code-tour', status: 'created', url: 'https://github.com/o/r/pull/7/artifacts/1' },
			{ name: 'demo', status: 'created', url: 'https://github.com/o/r/pull/7/artifacts/2' },
		]);
		assert.equal(
			published[0].args,
			`pr-artifact publish 7 --repo o/r --commit ${HEAD} --name code-tour --body-file code-tour.html --type embedded_html`,
		);
		assert.equal(
			published[1].args,
			`pr-artifact publish 7 --repo o/r --commit ${HEAD} --name demo --body-file demo.md --type generic --attach demo.mp4`,
		);
		assert.equal(published[0].cwd, join(run.dir, 'out'));
		assert.deepEqual(run.published.demo, {
			url: 'https://github.com/o/r/pull/7/artifacts/2',
			sum: run.results.demo.sums?.file,
		});
	});

	it('publishes only what the user chose', async () => {
		const { gh, published } = fakeGh();

		await agree({ only: ['demo'] }, gh);
		assert.equal(published.length, 1);
		assert.match(published[0].args, /--name demo /);
		await assert.rejects(
			publish(run, { yes: true, only: ['performance'] }, gh),
			/Not ready to publish: performance/,
		);
	});

	it('publishes no draft, and nothing when a file is not what the audit finished', async () => {
		const { gh, published } = fakeGh();

		await assert.rejects(publish(run, { yes: true, only: ['contract'] }, gh), /Not ready to publish: contract/);

		for (const name of ['demo.md', 'demo.mp4']) {
			const file = join(run.dir, 'out', name);
			const own = readFileSync(file);

			writeFileSync(file, 'edited');
			await assert.rejects(
				agree({}, gh),
				new RegExp(
					`Nothing was published, because ${name.replace('.', String.raw`\.`)} changed after the audit`,
				),
			);
			writeFileSync(file, own);
		}

		delete run.results.demo.sums;
		await assert.rejects(agree({}, gh), /demo\.md and demo\.mp4 changed after the audit/);
		assert.deepEqual(published, []);
	});

	it('stops when the pull request has a new commit', async () => {
		const { gh, published } = fakeGh({ head: 'c'.repeat(40) });

		await assert.rejects(agree({}, gh), ({ exitCode }) => exitCode === 6);
		assert.deepEqual(published, []);
	});

	it('publishes nothing when a file has gained a private value', async () => {
		const { gh, published } = fakeGh();

		writeFileSync(run.results.demo.file, 'Ask jo@company.io');
		seal();
		await assert.rejects(agree({}, gh), /Nothing was published, because demo contains an email address/);
		assert.deepEqual(published, []);
	});

	it('reports a partial success as a failure, and goes on with the next', async () => {
		const publishResult = { status: 1, stdout: 'created\t4\tdemo\tdemo.md\tupload failed\n', stderr: '' };
		const outcomes = await agree({}, fakeGh({ publishResult }).gh);

		assert.equal(outcomes.length, 2);
		assert.match(outcomes[1].problem, /upload failed\. GitHub saved artifact 4 without everything in it/);
	});

	it('says that an artifact was published when it cannot be read back', async () => {
		const viewResult = { status: 1, stdout: '', stderr: 'hint: wait\nHTTP 502\n' };
		const [outcome] = await agree({}, fakeGh({ viewResult }).gh);

		assert.equal(outcome.status, 'failed');
		assert.equal(outcome.problem, 'it was created as artifact 1, but could not be read back: HTTP 502');
	});

	it('reports an artifact that is tied to another commit', async () => {
		const [outcome] = await agree({}, fakeGh({ commit: '' }).gh);

		assert.match(outcome.problem, /tied to commit none/);
	});
});
