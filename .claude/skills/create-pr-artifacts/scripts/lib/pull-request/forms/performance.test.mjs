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

	it('refuses a written file outside the project, and one for a request', async () => {
		const outside = { name: 'x', command: 'make', ...METHOD, outputFiles: ['../x.csv'] };
		const asked = { name: 'x', request: '/', ...ASKED, outputFiles: ['x.csv'] };

		assert.deepEqual(await problemsWith(outside, asked), [
			'performance.timing[0].outputFiles[0]: must be a path inside `app.dir`',
			'performance.timing[1].outputFiles: is only for a command',
		]);
	});
});
