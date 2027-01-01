import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { placeParagraph } from './place-video.mjs';

const VIDEO = '![x](./x.mp4)';

/** Returns the new description, with the video as `VIDEO`. */
const placed = (body, named) => placeParagraph(body, VIDEO, named).body.replace(VIDEO, 'VIDEO');

describe('placeParagraph', () => {
	for (const [what, body, expected] of [
		['at the end of a description without a ticket', 'Adds search.', 'Adds search.\n\nVIDEO'],
		['in an empty description', '', 'VIDEO'],
		['before a ticket', 'Adds search.\n\nClose #12', 'Adds search.\n\nVIDEO\n\nClose #12'],
		['before a ticket with a full stop', 'Adds it.\n\nPart of #12.\n', 'Adds it.\n\nVIDEO\n\nPart of #12.\n'],
		[
			'before all tickets',
			'Adds it.\n\n- Close #1\n- Fixes o/r#2',
			'Adds it.\n\nVIDEO\n\n- Close #1\n- Fixes o/r#2',
		],
		[
			'before the address of a ticket',
			'Adds it.\n\nRelevant https://github.com/o/r/issues/4',
			'Adds it.\n\nVIDEO\n\nRelevant https://github.com/o/r/issues/4',
		],
		[
			'before a ticket of another tracker',
			'Adds it.\n\n[ABC-12](https://x.atlassian.net/browse/ABC-12)',
			'Adds it.\n\nVIDEO\n\n[ABC-12](https://x.atlassian.net/browse/ABC-12)',
		],
		['after a ticket that is not at the end', 'Close #1\n\nAdds it.', 'Close #1\n\nAdds it.\n\nVIDEO'],
		['after a sentence that names a ticket', 'It fixes what #1 broke.', 'It fixes what #1 broke.\n\nVIDEO'],
		[
			'after a link to something else',
			'See [the guide](https://a.example/b).',
			'See [the guide](https://a.example/b).\n\nVIDEO',
		],
		['in a section for it', '## Demo\n\nHere.\n\n## Notes\n\nx', '## Demo\n\nHere.\n\nVIDEO\n\n## Notes\n\nx'],
		['in an empty section for it', '## Video\n## Notes', '## Video\n\nVIDEO\n\n## Notes'],
		[
			'in a section for it, before the ticket that ends the description',
			'x\n\n## Demo\n\nClose #12',
			'x\n\n## Demo\n\nVIDEO\n\nClose #12',
		],
		['not in a comment of a script', '```sh\n# demo\n```', '```sh\n# demo\n```\n\nVIDEO'],
		['with the line ends of the description', 'a\r\n\r\nClose #1', 'a\r\n\r\nVIDEO\r\n\r\nClose #1'],
	]) {
		it(`puts a video ${what}`, () => {
			assert.equal(placed(body), expected);
		});
	}

	it('goes by the place that the user named before any other', () => {
		const body = 'One.\n\nTwo is here.\n\n## Demo\n\nThree.\n\nClose #1';

		assert.equal(placed(body, { before: 'Two' }), body.replace('Two', 'VIDEO\n\nTwo'));
		assert.equal(placed(body, { after: 'Two' }), body.replace('here.', 'here.\n\nVIDEO'));
	});

	it('refuses a named place that is not there, or there more than once', () => {
		assert.throws(() => placed('a a', { before: 'a' }), { exitCode: 2, message: /holds this one 2 times: "a"/ });
		assert.throws(() => placed('a', { after: 'b' }), /holds this one 0 times/);
	});
});
