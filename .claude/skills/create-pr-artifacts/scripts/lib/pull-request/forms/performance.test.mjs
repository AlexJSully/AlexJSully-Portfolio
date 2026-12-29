import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { METHOD, problemsOf } from '../../../test-support/forms.mjs';

const { perRun: _, ...ASKED } = METHOD;

const problemsWith = (...timing) => problemsOf({ performance: { note: 'x', timing } });

describe('the performance form', () => {
	it('takes the files that a command writes', async () => {
		const timing = { name: 'Export', command: 'make export', ...METHOD, outputFiles: ['out/report.csv'] };

		assert.deepEqual(await problemsWith(timing), []);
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
					note: 'x',
					page: { covers: ['menu'], path: '/', input: 'One level.', leavesOut: 'Sound.', ...more },
				},
			});
		const steps = [{ action: 'wait', value: '2000' }];

		assert.deepEqual(await withPage({ figures: ['frames', 'shift'], steps }), []);
		assert.deepEqual(await withPage({ figures: ['frames', 'shift'] }), [
			'performance.page.figures[0]: "frames" is measured while the page is used, so it needs `steps`',
		]);
		assert.match((await withPage({ figures: ['fps'], steps }))[0], /figures\[0\]: must be one of frames, response/);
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
