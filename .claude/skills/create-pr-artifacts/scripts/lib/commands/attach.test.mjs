import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { createRun, saveRun } from '../core/run-state.mjs';
import { sumOf } from '../records/record.mjs';
import { attach } from './attach.mjs';

const REQUEST =
	'please create PR artifacts for this PR then push/add it to the PR. Once done, please also create a /film:film-short video and add it to the PR description right before the ticket/issue line (DO NOT ADD FILM VIDEO AS ARTIFACT, add to PR description).';
const BODY = 'Adds search to the list.\n\nIt finds a dish by its name.\n\nClose #12';
const UPLOADED = 'https://github.com/user-attachments/assets/1b2c';

let folder;
let run;
let other;

beforeEach(() => {
	folder = realpathSync(mkdtempSync(join(tmpdir(), 'attach-')));
	run = createRun({ repo: 'o/r', number: 7, results: {} });

	const demo = join(run.dir, 'out', 'demo.mp4');

	writeFileSync(demo, 'the demo of this run');
	run.results.demo = { status: 'ready', video: demo, sums: { video: sumOf('the demo of this run') } };
	saveRun(run);
	other = join(folder, 'film.mp4');
	writeFileSync(other, 'a film from elsewhere');
});

afterEach(() => [folder, run.dir].forEach((dir) => rmSync(dir, { recursive: true, force: true })));

/** Stands in for GitHub: holds a description, and puts the address of an upload where the description names the file. */
function fakeGitHub({ body = BODY, breaks = (text) => text, failure } = {}) {
	const state = { body, edits: [], uploads: [] };
	const gh = async (args) => {
		assert.deepEqual(args.slice(0, 2), ['pr', 'view']);

		return {
			status: 0,
			stderr: '',
			stdout: JSON.stringify({ body: state.body, url: 'https://github.com/o/r/pull/7' }),
		};
	};
	const change = async (args) => {
		if (failure) {
			return { status: 1, stdout: '', stderr: failure };
		}

		const valueOf = (option) => args[args.indexOf(option) + 1];
		const file = valueOf('--body-file');
		const video = valueOf('--attach');

		assert.equal(dirname(file), dirname(video));
		state.edits.push(args.slice(0, 5).join(' '));
		state.uploads.push(readFileSync(video, 'utf8'));
		state.body = breaks(readFileSync(file, 'utf8').replace(/!\[\w+\]\(\.\/video\.mp4\)/, UPLOADED));

		return { status: 0, stdout: '', stderr: '' };
	};

	return { state, services: { gh, change, folder } };
}

/** Asks first, then agrees. */
async function agreed(options, services) {
	await assert.rejects(attach(options, services), { exitCode: 5 });

	return attach({ ...options, yes: true }, services);
}

const theOther = (more = {}) => ({ reference: 'https://github.com/o/r/pull/7', file: other, asked: REQUEST, ...more });

describe('attach', () => {
	it('puts a video from elsewhere right before the ticket, once the user agreed to just that', async () => {
		const { state, services } = fakeGitHub();

		await assert.rejects(attach(theOther({ yes: true }), services), {
			exitCode: 5,
			message:
				/^Nothing was changed yet\.[\s\S]*a video that this skill did not make[\s\S]*Their words: "please create PR[\s\S]*Place: before the line "Close #12"/,
		});
		assert.deepEqual(state.edits, []);

		const text = await attach(theOther({ yes: true }), services);

		assert.deepEqual(state.edits, ['pr edit 7 --repo o/r']);
		assert.deepEqual(state.uploads, ['a film from elsewhere']);
		assert.equal(state.body, BODY.replace('Close #12', `${UPLOADED}\n\nClose #12`));
		assert.match(text, /before the line "Close #12"\. Every other word is as it was\./);
	});

	it('refuses the demo in place of the other video, also as a renamed copy', async () => {
		const { state, services } = fakeGitHub();
		const copy = join(folder, 'film-final.mp4');

		writeFileSync(copy, 'the demo of this run');

		for (const file of [run.results.demo.video, copy]) {
			await assert.rejects(attach(theOther({ file, yes: true }), services), {
				exitCode: 2,
				message: /is the demo that this skill recorded, whatever its name is/,
			});
		}

		assert.deepEqual(state.edits, []);
	});

	it('leaves the demo in the Artifacts tab when the words are about another video', async () => {
		const { state, services } = fakeGitHub();

		await assert.rejects(attach({ demo: true, run: run.dir, asked: REQUEST, yes: true }, services), {
			exitCode: 2,
			message: /The demo belongs in the Artifacts tab[\s\S]*do not ask the user about it/,
		});
		assert.deepEqual(state.edits, []);
	});

	it('puts the demo in the description when the user asked for the demo there', async () => {
		const { state, services } = fakeGitHub();

		await agreed({ demo: true, run: run.dir, asked: 'also put the demo in the description' }, services);
		assert.deepEqual(state.uploads, ['the demo of this run']);
	});

	it('changes nothing without the words of the user, or without saying which video', async () => {
		const { state, services } = fakeGitHub();

		for (const [options, message] of [
			[theOther({ asked: ' ' }), /only when the user asked for that in this conversation/],
			[theOther({ demo: true }), /Say which video it is/],
			[theOther({ file: undefined }), /Say which video it is/],
			[theOther({ file: join(folder, 'none.mp4') }), /There is no video file/],
			[theOther({ before: 'a', after: 'b' }), /--before or --after, and not both/],
		]) {
			await assert.rejects(attach({ ...options, yes: true }, services), { exitCode: 2, message });
		}

		assert.deepEqual(state.edits, []);
	});

	it('goes by the place that the user named', async () => {
		const { state, services } = fakeGitHub();

		await agreed(theOther({ after: 'Adds search' }), services);
		assert.equal(state.body, BODY.replace('list.', `list.\n\n${UPLOADED}`));
	});

	it('asks again when the description changed after the question', async () => {
		const { state, services } = fakeGitHub();

		await assert.rejects(attach(theOther(), services), { exitCode: 5 });
		state.body = `${BODY}\nClose #13`;
		await assert.rejects(attach(theOther({ yes: true }), services), { exitCode: 5 });
		assert.deepEqual(state.edits, []);
	});

	it('asks again after a yes that led to nothing', async () => {
		const { services } = fakeGitHub({ failure: 'HTTP 502' });

		await assert.rejects(agreed(theOther(), services), /did not attach the video: HTTP 502/);
		await assert.rejects(attach(theOther({ yes: true }), services), { exitCode: 5 });
	});

	it('keeps the description as it was, and says so, when GitHub returns it with other words', async () => {
		const { services } = fakeGitHub({ breaks: (text) => text.replace('by its name', '') });

		await assert.rejects(agreed(theOther(), services), ({ message }) => {
			const [, file] = /as it was is in (\S+\.md)\./.exec(message);

			assert.equal(readFileSync(file, 'utf8'), BODY);
			rmSync(dirname(file), { recursive: true });

			return /not what it was around it[\s\S]*change nothing more/.test(message);
		});
	});

	it('says what to do when `gh` cannot attach a video', async () => {
		const { services } = fakeGitHub({ failure: 'unknown flag: --attach' });

		await assert.rejects(agreed(theOther(), services), ({ message }) => {
			rmSync(dirname(/is in (\S+\.md)\./.exec(message)[1]), { recursive: true });

			return /Ask the user to update it/.test(message);
		});
	});

	it('needs a finished demo that is what the audit finished', async () => {
		const { services } = fakeGitHub();
		const asked = 'put the demo in the description';

		writeFileSync(run.results.demo.video, 'changed');
		await assert.rejects(attach({ demo: true, run: run.dir, asked }, services), /changed after the audit/);

		run.results.demo.status = 'draft';
		saveRun(run);
		await assert.rejects(attach({ demo: true, run: run.dir, asked }, services), /no finished demo/);
	});
});
