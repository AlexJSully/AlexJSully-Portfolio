import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CONTEXT, METHOD, NOTE, problemsOf } from '../../../test-support/forms.mjs';
import { Checker } from './checker.mjs';
import { performance } from './performance.mjs';

const { perRun: _, ...ASKED } = METHOD;

const problemsWith = (...timing) => problemsOf({ performance: { note: NOTE, timing } });

describe('the performance form', () => {
	it('takes the files that a command writes', async () => {
		const timing = { name: 'Export', command: 'make export', ...METHOD, outputFiles: ['out/report.csv'] };

		assert.deepEqual(await problemsWith(timing), []);
	});

	it('names what each text about the method stands under, as the page does', async () => {
		const check = new Checker();
		const page = { path: '/', input: 'One level.', synthetic: true, leavesOut: 'Sound.' };

		await performance.check(
			check,
			{ note: NOTE, timing: [{ name: 'Menu', command: 'make menu', ...METHOD }], page },
			'performance',
			{ ...CONTEXT, behaviours: ['menu'] },
		);

		assert.deepEqual(
			check.statements.filter(({ about }) => about).map(({ path, about }) => [path, about]),
			[
				['performance.timing[0].calls', 'Menu: Code that runs'],
				['performance.timing[0].input', 'Menu: Data'],
				['performance.timing[0].perRun', 'Menu: One run'],
				['performance.timing[0].leavesOut', 'Menu: Not covered'],
				['performance.page.input', 'Data'],
				['performance.page.leavesOut', 'Not covered'],
			],
		);
	});

	it('refuses null in place of a list that may only be left out', async () => {
		const timing = { name: 'Export', command: 'make export', ...METHOD, outputFiles: null };
		const page = { path: '/', ...METHOD, figures: ['load'], steps: null };

		assert.deepEqual(await problemsWith(timing), ['performance.timing[0].outputFiles: must be a list']);
		assert.ok(
			(await problemsOf({ performance: { note: NOTE, page } })).includes(
				'performance.page.steps: must be a list',
			),
		);
	});

	it('takes a measurement that has to stay the same, beside one that shows the change', async () => {
		const { covers: _covers, ...same } = METHOD;
		const control = { name: 'Plain', command: 'make', ...same, control: 'Input that the change leaves alone.' };
		const shown = { name: 'Menu', command: 'make menu', ...METHOD };

		assert.deepEqual(await problemsWith(shown, control), []);
		assert.match((await problemsWith(control)).join('\n'), /^performance: measures no behaviour of `change`/);
		assert.match((await problemsWith()).join('\n'), /^performance: measures no behaviour of `change`/);
		assert.match(
			(await problemsWith(shown, { ...control, covers: ['menu'] })).join('\n'),
			/^performance\.timing\[1\]\.control: is for a measurement that shows no behaviour; leave out `covers` or/,
		);
		assert.match(
			(await problemsWith(shown, { ...control, control: undefined })).join('\n'),
			/^performance\.timing\[1\]\.covers: is missing: name the behaviours/,
		);
	});

	it('takes the figures that a page is measured by, of which some need steps', async () => {
		const withPage = (more) =>
			problemsOf({
				performance: {
					note: NOTE,
					page: {
						covers: ['menu'],
						path: '/',
						input: 'One level.',
						synthetic: true,
						leavesOut: 'Sound.',
						...more,
					},
				},
			});
		const steps = [{ action: 'wait', value: '2000' }];

		assert.deepEqual(await withPage({ figures: ['frames', 'shift'], steps }), []);
		assert.deepEqual(await withPage({ figures: ['frames', 'shift'] }), [
			'performance.page.figures[0]: "frames" is measured while the page is used, so it needs `steps`',
		]);
		assert.match((await withPage({ figures: ['fps'], steps }))[0], /figures\[0\]: must be one of frames, response/);
	});

	it('refuses a figure that nothing measured, in a benchmark and in a command', async () => {
		const timing = { name: 'Menu', command: 'node bench/run.mjs', ...METHOD };
		const problemsOfFile = async (text) =>
			problemsOf({ performance: { note: NOTE, files: [{ path: 'bench/run.mjs', text }], timing: [timing] } });

		assert.deepEqual(await problemsOfFile('console.log(`measure Calls: ${count} count`);'), []);
		assert.match(
			(await problemsOfFile('run();\nconsole.log("measure Calls: 3 count");')).join('\n'),
			/^performance\.files\[0\]\.text: line 2, `console\.log\("measure Calls: 3 count"\);`, prints a number that is typed/,
		);
		assert.match(
			(await problemsOfFile('await new Promise((done) => setTimeout(done, 40));')).join('\n'),
			/^performance\.files\[0\]\.text: line 1, .* waits for a fixed time/,
		);
		assert.match(
			(await problemsWith({ ...timing, command: 'sleep 1 && echo measure Calls: 3 count' })).join('\n'),
			/timing\[0\]\.command: line 1, .* is typed.*\n.*waits for a fixed time/,
		);
		assert.match(
			(await problemsWith({ ...timing, name: 'Menu, 40% lighter' })).join('\n'),
			/timing\[0\]\.name: must not state a measured value/,
		);
	});

	it('refuses a written file outside the project, and one for a request', async () => {
		const outside = { name: 'x', command: 'make', ...METHOD, outputFiles: ['../x.csv'] };
		const asked = { name: 'x', request: '/', ...ASKED, outputFiles: ['x.csv'] };

		assert.deepEqual(await problemsWith(outside, asked), [
			'performance.timing[0].outputFiles[0]: must be a path inside `app.dir`',
			'performance.timing[1].outputFiles: is only for a command',
		]);
	});
});
