import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { describe, it } from 'node:test';
import { AUDIT, MAKING, PULL } from '../../test-support/pull-request.mjs';
import {
	bothCommits,
	describeCheck,
	inPlace,
	quote,
	readBoth,
	renderMethodsSection,
	serveCommands,
	setUp,
} from './methods.mjs';

const render = (making, pr = PULL) =>
	renderMethodsSection(pr, 'Code tour', making, { sources: '<ol></ol>', thirdParty: '<p>Octicons</p>' });

describe('quote', () => {
	it('gives a shell back what it was given', () => {
		const value = `it's $HOME "and" \`more\``;

		assert.equal(execFileSync('sh', ['-c', `printf %s ${quote(value)}`], { encoding: 'utf8' }), value);
	});
});

describe('inPlace', () => {
	it('puts a command that changes folder into a shell of its own', () => {
		assert.deepEqual([inPlace('cd a && make'), inPlace('make')], ['(cd a && make)', 'make']);
	});
});

describe('the commands that repeat a page', () => {
	it('put both exact commits beside each other', () => {
		const lines = bothCommits(PULL);

		assert.ok(lines.includes(`git worktree add ../app-before ${PULL.baseSha}`));
		assert.ok(lines.includes(`git worktree add ../app-after ${PULL.headSha}`));
	});

	it('install and build in their own folders, and hold no value of a variable', () => {
		const app = { ...PULL.app, installDir: 'packages', dir: 'packages/web', env: { TOKEN: 'secret' } };
		const text = setUp(PULL, app, ['demo/a.csv']).join('\n');

		assert.match(text, /cd \.\.\/app-before\/packages\n.*\nexport TOKEN='\.\.\.'\nnpm ci\ncd web\n/);
		assert.match(text, /# Save the source of demo\/a\.csv, shown above, at that path\.\nnpm run build$/);
		assert.doesNotMatch(text, /secret/);
	});

	it('serve the pages with the command of the project, or as plain files without one', () => {
		assert.match(serveCommands(PULL.app, null).join('\n'), /export PORT=8080\nnpm start -- --port 8080$/);
		assert.match(
			serveCommands({ ...PULL.app, start: null }, 'dist').join('\n'),
			/http\.server 8080 --directory 'dist'$/,
		);
	});

	it('show the whole change for a page that is only from the code', () => {
		const { ran, commands, versions } = readBoth(PULL, 'One.', 'Two.');

		assert.deepEqual([ran, versions], [['One.', 'Two.'], PULL.versions]);
		assert.equal(commands.at(-1), `git diff ${PULL.baseSha} ${PULL.headSha}`);
	});
});

describe('describeCheck', () => {
	it('says of a draft that nothing was checked', () => {
		assert.match(describeCheck(PULL), /^Nothing yet\./);
	});

	it('says who compared how many statements, and claims no more than that', () => {
		const text = describeCheck({ ...PULL, audit: AUDIT });

		assert.match(
			text,
			/^Scripts found the words of 2 sources for this change in the commits, in the pull request or in documentation\. The AI model Model 1 compared 4 statements with/,
		);
		assert.match(text, /in a session that, by its own account, had not seen how the page was written\./);
		assert.match(text, /a statement can still be wrong/);
		assert.match(text, new RegExp(PULL.headSha));
	});

	it('says when the session that wrote the page checked it, and when no model gave its name', () => {
		const text = describeCheck({ ...PULL, audit: { ...AUDIT, by: 'Unknown', isFresh: false, sources: 0 } });

		assert.match(text, /^An AI model that did not give its name compared .*, in the session that wrote the page\./);
	});
});

describe('renderMethodsSection', () => {
	it('says who made it, what ran and what was checked, and ends with the sources', () => {
		const html = render(MAKING);

		assert.match(html, /<h2>How this was made, and how to repeat it<\/h2>/);
		assert.match(html, /<dt>Made by<\/dt><dd><p>Made with AI by .*using Model 1/);
		assert.match(html, /<dt>What ran<\/dt><dd><p>A script read <code translate="no">a\.js<\/code>\.<\/p>/);
		assert.match(html, /<dt>Checked<\/dt>/);
		assert.match(
			html,
			/<dt>Third-party software<\/dt><dd><p>Octicons<\/p><\/dd><\/dl><ol><\/ol><\/div><\/details><\/section>$/,
		);
		assert.doesNotMatch(html, /Repeat it yourself|<dt>Synthetic data<|<dt>With/);
	});

	it('names what is synthetic, the versions, and the commands with what to know before them', () => {
		const html = render({
			ran: ['One.', 'Two.'],
			versions: 'Node.js <26>',
			synthetic: ['The answers.'],
			details: '<p>More</p>',
			commands: ['echo "<a>"'],
			compare: 'Times differ.',
		});

		assert.match(html, /<ul><li>One\.<\/li><li>Two\.<\/li><\/ul>/);
		assert.match(html, /<dt>With<\/dt><dd><p>Node\.js &lt;26&gt;<\/p>/);
		assert.match(html, /<dt>Synthetic data<\/dt><dd><p>The answers\.<\/p>/);
		assert.match(
			html,
			/<p>More<\/p><details class="fold"><summary>[^<]*<\/summary><p>Times differ\.<\/p>.*echo &quot;&lt;a&gt;&quot;<\/hl><\/pre>/,
		);
	});
});
