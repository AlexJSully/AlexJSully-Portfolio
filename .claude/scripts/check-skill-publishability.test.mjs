// Tests for the skill and prompt rules in `check-skill-publishability.mjs`, run against a fixture
// repository from `fixture-repository.mjs`. Run with `make -f .claude/Makefile test-scripts`.
import assert from 'node:assert/strict';
import { mkdirSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
// `node:test` has no unprefixed name, unlike the other built-in modules imported here.
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
	ALPHA_FIELDS,
	ALPHA_MANIFEST,
	ALPHA_PLUGIN,
	ALPHA_README,
	ALPHA_SKILL,
	BETA_FIELDS,
	MARKETPLACE,
	createFixtureRepository,
	marketplace,
	skillFile,
} from './fixture-repository.mjs';

/** Returns the text of a prompt file with valid frontmatter and `body` beneath it. */
function promptFile(body) {
	return `---\ndescription: Alpha prompt.\n---\n\n${body}`;
}

/** Returns the text of a prompt file exactly `length` characters long. */
function promptOfLength(length) {
	return promptFile('x'.repeat(length - promptFile('').length));
}

/**
 * Returns the text of a passing SKILL.md for the skill `name`, padded with `unit` to at least `bytes` bytes.
 * `extra` adds frontmatter keys before the padding is measured.
 */
function skillOfBytes(name, bytes, unit = 'x', extra = {}) {
	const fields = { ...ALPHA_FIELDS, name, description: `${name} skill.`, ...extra };
	const head = skillFile(fields, '');

	return head + unit.repeat(Math.ceil((bytes - Buffer.byteLength(head)) / Buffer.byteLength(unit)));
}

let fixture;

beforeEach(() => {
	fixture = createFixtureRepository();
});

afterEach(() => fixture.remove());

describe('skill checks', () => {
	it('passes the fixture and totals its skills by state', () => {
		const { status, output } = fixture.check();

		assert.equal(status, 0, output);
		assert.match(output, /ok {3}alpha +installable/);
		assert.match(output, /ok {3}beta +internal/);
		assert.match(output, /Checked 2 skill\(s\) and 0 prompt\(s\): 0 published, 1 installable, 1 internal\./);
	});

	it('reports a skill named in the published list as published', () => {
		fixture.addOfferedSkill('audit-pr');

		const { status, output } = fixture.check();

		assert.equal(status, 0, output);
		assert.match(output, /ok {3}audit-pr +published/);
		assert.match(output, /1 published, 1 installable, 1 internal\./);
	});

	for (const { label, contents, message } of [
		{ label: 'no frontmatter block', contents: '# Alpha\n', message: 'no frontmatter block' },
		{
			label: 'a name unlike its directory',
			contents: skillFile({ ...ALPHA_FIELDS, name: 'other' }),
			message: 'does not match the directory name "alpha"',
		},
		{
			label: 'no description',
			contents: skillFile({ ...ALPHA_FIELDS, description: undefined }),
			message: 'no description, which is how',
		},
		{
			label: 'a description of 1025 characters',
			contents: skillFile({ ...ALPHA_FIELDS, description: 'x'.repeat(1025) }),
			message: 'over the 1024 allowed',
		},
		{
			label: 'an unquoted description containing ": "',
			contents: skillFile({ ...ALPHA_FIELDS, description: 'Audit: everything' }),
			message: '`description` is an unquoted scalar',
		},
		{
			label: 'no license key',
			contents: skillFile({ ...ALPHA_FIELDS, license: undefined }),
			message: 'so it needs a license key',
		},
		{
			// The blank line after the frontmatter is the body's first line, so this body has 501.
			label: 'a body of 501 lines',
			contents: skillFile(ALPHA_FIELDS, 'line\n'.repeat(500)),
			message: 'body is 501 lines',
		},
		{
			label: 'a link to a bundled file that does not exist',
			contents: skillFile(ALPHA_FIELDS, '[guide](references/gone.md)\n'),
			message: 'references "references/gone.md"',
		},
		{
			label: 'a link with a fragment to a bundled file that does not exist',
			contents: skillFile(ALPHA_FIELDS, '[guide](references/gone.md#part)\n'),
			message: 'references "references/gone.md"',
		},
		{
			label: 'a code span naming a bundled file that does not exist',
			contents: skillFile(ALPHA_FIELDS, 'Open `references/gone.md`.\n'),
			message: 'references "references/gone.md"',
		},
		{
			label: 'a link climbing out of the skill to a file that exists',
			contents: skillFile(ALPHA_FIELDS, '[beta](agents/../../beta/SKILL.md)\n'),
			message: 'references "agents/../../beta/SKILL.md", which resolves outside the skill directory',
		},
		{
			label: 'a code span climbing out of the skill to a file that exists',
			contents: skillFile(ALPHA_FIELDS, 'Compare `agents/../../beta/SKILL.md`.\n'),
			message: 'references "agents/../../beta/SKILL.md", which resolves outside the skill directory',
		},
	]) {
		it(`reports a SKILL.md with ${label}`, () => {
			fixture.write(ALPHA_SKILL, contents);

			fixture.assertFailsOnce(message);
		});
	}

	for (const { label, contents } of [
		{
			label: 'a quoted description containing ": "',
			contents: skillFile({ ...ALPHA_FIELDS, description: '"Audit: everything"' }),
		},
		{
			label: 'a description of exactly 1024 characters',
			contents: skillFile({ ...ALPHA_FIELDS, description: 'x'.repeat(1024) }),
		},
		{
			// The blank line after the frontmatter is the body's first line, so this body has 500.
			label: 'a body of exactly 500 lines',
			contents: skillFile(ALPHA_FIELDS, 'line\n'.repeat(499)),
		},
		{
			label: 'a link and a code span naming a bundled file that exists',
			contents: skillFile(ALPHA_FIELDS, '[helper](agents/helper.md) and `agents/helper.md`\n'),
		},
		{
			label: '`user-invocable: false` on a skill that is not published',
			contents: skillFile({ ...ALPHA_FIELDS, 'user-invocable': 'false' }),
		},
	]) {
		it(`accepts a SKILL.md with ${label}`, () => {
			fixture.write(ALPHA_SKILL, contents);

			const { status, output } = fixture.check();

			assert.equal(status, 0, output);
		});
	}

	for (const { label, name, message } of [
		{ label: 'characters outside the allowed set', name: 'Bad_Name', message: 'must be lowercase alphanumeric' },
		{ label: '65 characters', name: 'a'.repeat(65), message: 'over the 64 the specification allows' },
	]) {
		it(`reports a skill name with ${label}`, () => {
			fixture.addInternalSkill(name);

			fixture.assertFailsOnce(message);
		});
	}

	it('accepts a skill name of exactly 64 characters', () => {
		fixture.addInternalSkill('a'.repeat(64));

		assert.equal(fixture.check().status, 0);
	});

	it('reports a link to a bundled symbolic link that leads out of the skill', () => {
		fixture.write('shared/guide.md', '# Guide\n');
		symlinkSync(join(fixture.root, 'shared/guide.md'), join(fixture.root, '.claude/skills/alpha/agents/guide.md'));
		fixture.write(ALPHA_SKILL, skillFile(ALPHA_FIELDS, '[guide](agents/guide.md)\n'));

		fixture.assertFailsOnce(
			'references "agents/guide.md", which resolves outside the skill directory',
			'agents/guide.md: is a symbolic link',
		);
	});

	it('checks a skill directory reached through a symbolic link', () => {
		fixture.write('shared/gamma/SKILL.md', skillFile({ ...BETA_FIELDS, name: 'gamma' }));
		fixture.write('shared/gamma/LICENSE.txt', 'MIT');
		symlinkSync(join(fixture.root, 'shared/gamma'), join(fixture.root, '.claude/skills/gamma'));

		const { status, output } = fixture.check();

		assert.equal(status, 0, output);
		assert.match(output, /ok {3}gamma +internal/);
	});

	for (const { label, metadata } of [
		{ label: 'below a comment beside `metadata`', metadata: ' # notes\n    internal: true' },
		{ label: 'with a comment beside it', metadata: '\n    internal: true # notes' },
		{ label: 'in an inline map', metadata: "{ origin: 'fixture', internal: true }" },
	]) {
		it(`reads \`internal: true\` ${label}`, () => {
			fixture.addInternalSkill('gamma', { metadata });

			const { status, output } = fixture.check();

			assert.equal(status, 0, output);
			assert.match(output, /ok {3}gamma +internal/);
		});
	}

	it('ignores `internal: true` under a key other than `metadata`', () => {
		fixture.write(
			ALPHA_SKILL,
			skillFile({ ...ALPHA_FIELDS, metadata: '\n    origin: fixture', other: '\n    internal: true' }),
		);

		const { status, output } = fixture.check();

		assert.equal(status, 0, output);
		assert.match(output, /ok {3}alpha +installable/);
	});

	it('reports a skill directory whose SKILL.md is a directory', () => {
		mkdirSync(join(fixture.root, '.claude/skills/empty/SKILL.md'), { recursive: true });

		fixture.assertFailsOnce('.claude/skills/empty/SKILL.md: no SKILL.md');
	});

	it('reports a skill whose LICENSE.txt is a directory', () => {
		const licence = join(fixture.root, '.claude/skills/alpha/LICENSE.txt');

		unlinkSync(licence);
		mkdirSync(licence);

		fixture.assertFailsOnce('so it needs a LICENSE.txt beside it');
	});

	it('reports a skill directory with no SKILL.md', () => {
		fixture.write('.claude/skills/empty/notes.txt', 'notes');

		fixture.assertFailsOnce('.claude/skills/empty/SKILL.md: no SKILL.md');
	});

	it('reports a skill with no LICENSE.txt, and prints no ok line for it', () => {
		unlinkSync(join(fixture.root, '.claude/skills/alpha/LICENSE.txt'));

		const output = fixture.assertFailsOnce('so it needs a LICENSE.txt beside it');

		assert.doesNotMatch(output, /ok {3}alpha /);
	});

	for (const { label, path, contents, message } of [
		{
			label: 'its README naming a prompt file',
			path: ALPHA_README,
			contents: '# alpha\n\nPairs with `alpha.prompt.md`.\n',
			message: 'README.md: names a prompt file',
		},
		{
			label: 'its README naming the prompts directory',
			path: ALPHA_README,
			contents: '# alpha\n\nSee .github/prompts/ for the other half.\n',
			message: 'README.md: names a prompt file',
		},
		{
			label: 'a bundled agent naming a prompt file',
			path: '.claude/skills/alpha/agents/helper.md',
			contents: '# Helper\n\nSee `alpha.prompt.md`.\n',
			message: 'agents/helper.md: names a prompt file',
		},
	]) {
		it(`reports a skill that is not internal with ${label}`, () => {
			fixture.write(path, contents);

			fixture.assertFailsOnce(message);
		});
	}

	it('reports a plugin manifest whose description names a prompt file', () => {
		const description = 'Pairs with alpha.prompt.md.';
		const entry = { name: 'alpha', source: './.claude/skills/alpha', description };

		fixture.write(ALPHA_MANIFEST, { ...ALPHA_PLUGIN, description });
		fixture.write(MARKETPLACE, marketplace({ plugins: [entry] }));

		fixture.assertFailsOnce('.claude-plugin/plugin.json: names a prompt file');
	});

	it('lets an internal skill name a prompt file', () => {
		const beta = skillFile(BETA_FIELDS, 'Edit `.github/prompts/beta.prompt.md` alongside this file.\n');

		fixture.write('.claude/skills/beta/SKILL.md', beta);

		assert.equal(fixture.check().status, 0);
	});

	for (const { label, key = 'allowed-tools', written = key, value } of [
		{ label: 'a Bash rule', value: 'Bash(make check) Read Grep Glob' },
		{ label: 'another tool after a comma', value: 'Read, Edit' },
		{ label: 'another tool in an inline list', value: '[Read, Bash]' },
		{ label: 'another tool in an indented list', value: '\n    - Read\n    - Bash' },
		{ label: 'another tool in an unindented list', value: '\n- Read\n- Bash' },
		{ label: 'another tool under the `allowedTools` spelling', key: 'allowedTools', value: 'Bash' },
		{ label: 'another tool under a double-quoted key', written: '"allowed-tools"', value: 'Bash' },
		{ label: 'another tool under a single-quoted key', written: "'allowed-tools'", value: 'Bash' },
		{
			label: 'another tool under a key spaced from its colon',
			key: 'allowedTools',
			written: 'allowedTools ',
			value: 'Edit',
		},
		{ label: 'another tool after a comment', value: '\n    - Read # read-only\n    - Bash' },
		{ label: 'another tool after a "#" inside quotes', value: '"Read # Bash"' },
		{ label: 'an absolute path', value: 'Read(//etc/hosts)' },
		{ label: 'a path holding a variable', value: 'Read(${HOME}/notes.md)' },
	]) {
		it(`reports an offered skill pre-approving ${label}`, () => {
			fixture.write(ALPHA_SKILL, skillFile({ ...ALPHA_FIELDS, [written]: value }));

			fixture.assertFailsOnce(`${ALPHA_SKILL}: \`${key}\` lists more than`);
		});
	}

	for (const { label, value } of [
		{ label: 'separated by spaces', value: 'Read Grep Glob LS' },
		{ label: 'separated by commas', value: 'Read, Grep, Glob, LS' },
		{ label: 'as list items', value: '\n    - Read\n    - Grep\n    - Glob\n    - LS' },
		{ label: 'before a comment', value: 'Read # not Bash' },
		{ label: 'as quoted items before a comment', value: '["Read", \'Grep\'] # not Bash' },
		{ label: 'as list items carrying comments', value: '\n    - Read # not Bash\n    # nor Edit\n    - Grep' },
		{ label: 'above a comment line', value: 'Read\n# not Bash' },
	]) {
		it(`accepts an offered skill pre-approving only the directory's tools, ${label}`, () => {
			fixture.write(ALPHA_SKILL, skillFile({ 'allowed-tools': value, ...ALPHA_FIELDS }));

			const { status, output } = fixture.check();

			assert.equal(status, 0, output);
		});
	}

	it('lets an internal skill pre-approve any tool', () => {
		fixture.addInternalSkill('gamma', { 'allowed-tools': 'Bash(make check) Read' });

		const { status, output } = fixture.check();

		assert.equal(status, 0, output);
	});

	for (const { label, text } of [
		{ label: 'in one string', text: "---\napplyTo: '**/*.ts,src/**/*.js,docs/**'\n---\n" },
		{ label: 'in an unquoted flow list', text: '---\npaths: [**/*.ts, src/**, docs/**]\n---\n' },
		{
			label: 'in a file ending at the closing fence',
			text: "---\napplyTo: '**/*.ts,**/*.js,**/*.jsx'\n---",
		},
	]) {
		it(`reports a bundled file with three recursive globs on one frontmatter line, ${label}`, () => {
			fixture.write('.claude/skills/alpha/agents/rules.md', text);

			fixture.assertFailsOnce('.claude/skills/alpha/agents/rules.md: frontmatter line "');
		});
	}

	for (const { label, text } of [
		{ label: 'two recursive globs on one frontmatter line', text: "---\napplyTo: '**/*.ts,**/*.js'\n---\n" },
		{ label: 'one recursive glob with braces', text: "---\napplyTo: '**/*.{ts,tsx,js,jsx}'\n---\n" },
		{
			label: 'three recursive globs on separate frontmatter lines',
			text: "---\npaths:\n    - '**/*.ts'\n    - '**/*.js'\n    - '**/*.jsx'\n---\n",
		},
		{ label: 'bold text in the frontmatter', text: '---\ndescription: **One**, **two**, **three**.\n---\n' },
		{ label: 'three recursive globs in the body', text: '---\nname: rules\n---\n\n`**/*.ts,**/*.js,**/*.jsx`\n' },
	]) {
		it(`accepts a bundled file with ${label}`, () => {
			fixture.write('.claude/skills/alpha/agents/rules.md', text);

			const { status, output } = fixture.check();

			assert.equal(status, 0, output);
		});
	}

	it('reports three recursive globs in a folder the specification does not define', () => {
		fixture.write('.claude/skills/alpha/docs/guide.md', "---\napplyTo: '**/*.ts,**/*.js,**/*.jsx'\n---\n");

		fixture.assertFailsOnce('.claude/skills/alpha/docs/guide.md: frontmatter line "');
	});

	it('lets an internal skill put any number of recursive globs on one frontmatter line', () => {
		fixture.write('.claude/skills/beta/agents/rules.md', "---\napplyTo: '**/*.ts,**/*.js,**/*.jsx'\n---\n");

		const { status, output } = fixture.check();

		assert.equal(status, 0, output);
	});

	for (const { label, text } of [
		{ label: '`eval` as inline code', text: 'Never call `eval` on input.\n' },
		{ label: 'a code span ending in "eval"', text: 'Run `tool eval` first.\n' },
		{ label: 'a code span straight after "eval"', text: 'Never eval `input`.\n' },
	]) {
		it(`reports a bundled file with ${label}`, () => {
			fixture.write('.claude/skills/alpha/agents/rules.md', text);

			fixture.assertFailsOnce('.claude/skills/alpha/agents/rules.md: writes "eval" directly before a backtick');
		});
	}

	for (const { label, text } of [
		{ label: '`eval()` as inline code', text: 'Never call `eval()` on input.\n' },
		{ label: 'the plain word "eval"', text: 'Run the eval suite, then read `report.md`.\n' },
		{ label: 'a code span ending in a longer word', text: 'The `medieval` theme.\n' },
	]) {
		it(`accepts a bundled file with ${label}`, () => {
			fixture.write('.claude/skills/alpha/agents/rules.md', text);

			const { status, output } = fixture.check();

			assert.equal(status, 0, output);
		});
	}

	it('reports `eval` as inline code in a folder the specification does not define', () => {
		fixture.write('.claude/skills/alpha/docs/guide.md', 'Never call `eval` on input.\n');

		fixture.assertFailsOnce('.claude/skills/alpha/docs/guide.md: writes "eval" directly before a backtick');
	});

	it('lets an internal skill write `eval` as inline code', () => {
		fixture.write('.claude/skills/beta/agents/rules.md', 'Never call `eval` on input.\n');

		const { status, output } = fixture.check();

		assert.equal(status, 0, output);
	});

	it('reports a bundled symbolic link whose target names a prompt file', () => {
		fixture.write('shared/linked.md', 'See `alpha.prompt.md`.\n');
		symlinkSync(
			join(fixture.root, 'shared/linked.md'),
			join(fixture.root, '.claude/skills/alpha/agents/linked.md'),
		);

		fixture.assertFailsOnce('agents/linked.md: names a prompt file', 'agents/linked.md: is a symbolic link');
	});

	for (const { label, create } of [
		{
			label: 'a directory named like Markdown at the top of a skill',
			create: (at) => mkdirSync(at('.claude/skills/alpha/notes.md')),
		},
		{
			label: 'a symbolic link to nothing at the top of an internal skill',
			create: (at) => symlinkSync(at('gone.md'), at('.claude/skills/beta/notes.md')),
		},
		{
			label: 'a file where a bundle directory of an internal skill belongs',
			create: (at) => writeFileSync(at('.claude/skills/beta/assets'), 'x'),
		},
		{
			label: 'a directory named like a prompt file',
			create: (at) => mkdirSync(at('.github/prompts/alpha.prompt.md'), { recursive: true }),
		},
	]) {
		it(`skips ${label}`, () => {
			create((path) => join(fixture.root, path));

			const { status, output } = fixture.check();

			assert.equal(status, 0, output);
		});
	}

	it('walks a directory of an internal skill linked back up the tree once', () => {
		fixture.write('.claude/skills/beta/SKILL.md', skillFile(BETA_FIELDS, '[deep](references/nested/deep.md)\n'));
		fixture.write('.claude/skills/beta/references/nested/deep.md', '# Deep\n');
		symlinkSync('..', join(fixture.root, '.claude/skills/beta/references/nested/loop'));

		const { status, output } = fixture.check();

		assert.equal(status, 0, output);
	});

	it('accepts a SKILL.md at exactly its budget of 39000 bytes', () => {
		fixture.write(ALPHA_SKILL, skillOfBytes('alpha', 39_000));

		const { status, output } = fixture.check();

		assert.equal(status, 0, output);
	});

	it('reports a SKILL.md one byte over its budget of 39000', () => {
		fixture.write(ALPHA_SKILL, skillOfBytes('alpha', 39_001));

		fixture.assertFailsOnce('is 39001 bytes against a budget of 39000');
	});

	it('counts the budget in bytes, so text under 39000 characters can still exceed it', () => {
		const text = skillOfBytes('alpha', 39_002, 'é');

		assert.ok(text.length < 39_000);
		fixture.write(ALPHA_SKILL, text);

		fixture.assertFailsOnce('against a budget of 39000');
	});

	it('holds an internal skill to the same budget', () => {
		fixture.write('.claude/skills/beta/SKILL.md', skillOfBytes('beta', 39_001, 'x', BETA_FIELDS));

		fixture.assertFailsOnce('is 39001 bytes against a budget of 39000');
	});

	it('holds a bundled reference to the same budget', () => {
		fixture.write(ALPHA_SKILL, skillFile(ALPHA_FIELDS, '[detail](references/detail.md)\n'));
		fixture.write('.claude/skills/alpha/references/detail.md', 'x'.repeat(39_001));

		fixture.assertFailsOnce('references/detail.md: is 39001 bytes against a budget of 39000');
	});

	it('holds a Markdown file nested in a bundle directory to the same budget', () => {
		fixture.write(ALPHA_SKILL, skillFile(ALPHA_FIELDS, '[deep](references/nested/deep.md)\n'));
		fixture.write('.claude/skills/alpha/references/nested/deep.md', 'x'.repeat(39_001));

		fixture.assertFailsOnce('references/nested/deep.md: is 39001 bytes against a budget of 39000');
	});

	for (const { label, fields, message } of [
		{ label: '`user-invocable: false`', fields: { 'user-invocable': 'false' }, message: 'user-invocable: false' },
		{ label: '`user-invocable: no`', fields: { 'user-invocable': 'no' }, message: 'user-invocable: false' },
		{ label: '`user-invocable: False`', fields: { 'user-invocable': 'False' }, message: 'user-invocable: false' },
		{ label: '`paths:`', fields: { paths: "['src/**']" }, message: 'may not carry `paths:`' },
	]) {
		it(`reports a published skill carrying ${label}`, () => {
			fixture.addOfferedSkill('audit-pr', fields);

			fixture.assertFailsOnce(message);
		});
	}
});

/** Returns a Markdown reference over the table-of-contents threshold, opening with `contents`, with one section per heading. */
function longReference(contents, headings) {
	const sections = headings.map((heading) => `## ${heading}\n\n${'Detail.\n\n'.repeat(30)}`).join('');

	return `# Reference\n\nWhat this file covers.\n\n${contents}${sections}`;
}

describe('skill authoring guide checks', () => {
	it('reports a reference that SKILL.md does not link, so it would sit two levels deep', () => {
		fixture.write('.claude/skills/alpha/references/hidden.md', '# Hidden\n');

		fixture.assertFailsOnce('bundles "references/hidden.md" without linking it');
	});

	it('reports a bundled asset that SKILL.md does not link', () => {
		fixture.write('.claude/skills/alpha/assets/template.md', '# Template\n');

		fixture.assertFailsOnce('bundles "assets/template.md" without linking it');
	});

	it('does not require SKILL.md to link a file under agents/, which a host registers as a subagent', () => {
		const { status, output } = fixture.check();

		assert.equal(status, 0, output);
	});

	it('reports a reference over 100 lines with no table of contents', () => {
		fixture.write(ALPHA_SKILL, skillFile(ALPHA_FIELDS, '[guide](references/guide.md)\n'));
		fixture.write('.claude/skills/alpha/references/guide.md', longReference('', ['Setup', 'Usage']));

		fixture.assertFailsOnce('references/guide.md: is over 100 lines with no table of contents at the top');
	});

	it('accepts a "## Contents" list naming every section, one entry carrying a parenthetical', () => {
		fixture.write(ALPHA_SKILL, skillFile(ALPHA_FIELDS, '[guide](references/guide.md)\n'));
		fixture.write(
			'.claude/skills/alpha/references/guide.md',
			longReference('## Contents\n\n- Setup\n- Usage (commands, then flags)\n\n', ['Setup', 'Usage']),
		);

		const { status, output } = fixture.check();

		assert.equal(status, 0, output);
	});

	it('accepts a nested list of in-page links above the first section as the table of contents', () => {
		fixture.write(ALPHA_SKILL, skillFile(ALPHA_FIELDS, '[guide](references/guide.md)\n'));
		fixture.write(
			'.claude/skills/alpha/references/guide.md',
			longReference('- [Reference](#reference)\n    - [Setup](#setup)\n    - [Usage](#usage)\n\n', [
				'Setup',
				'Usage',
			]),
		);

		const { status, output } = fixture.check();

		assert.equal(status, 0, output);
	});

	it('reports a section the table of contents leaves out', () => {
		fixture.write(ALPHA_SKILL, skillFile(ALPHA_FIELDS, '[guide](references/guide.md)\n'));
		fixture.write(
			'.claude/skills/alpha/references/guide.md',
			longReference('## Contents\n\n- Setup\n\n', ['Setup', 'Usage']),
		);

		fixture.assertFailsOnce('the table of contents does not list the section "Usage"');
	});

	it('ignores a heading inside a fenced code block when checking the table of contents', () => {
		const example = '````markdown\n## Example output\n````\n\n';

		fixture.write(ALPHA_SKILL, skillFile(ALPHA_FIELDS, '[guide](references/guide.md)\n'));
		fixture.write(
			'.claude/skills/alpha/references/guide.md',
			longReference(`## Contents\n\n- Setup\n\n${example}`, ['Setup']),
		);

		const { status, output } = fixture.check();

		assert.equal(status, 0, output);
	});

	for (const { label, description } of [
		{ label: 'the first person', description: 'I can help you format release notes.' },
		{ label: 'the second person', description: 'You can use this to format release notes.' },
	]) {
		it(`reports a description written in ${label}`, () => {
			fixture.write(ALPHA_SKILL, skillFile({ ...ALPHA_FIELDS, description }));

			fixture.assertFailsOnce('description must be written in the third person');
		});
	}

	it('reports a name holding a reserved word', () => {
		fixture.addInternalSkill('claude-notes');

		fixture.assertFailsOnce('contains the reserved word "claude"');
	});

	it('reports an XML tag in the description', () => {
		fixture.write(ALPHA_SKILL, skillFile({ ...ALPHA_FIELDS, description: 'Formats <notes> for release.' }));

		fixture.assertFailsOnce('description contains an XML tag');
	});

	it('reports a file path written with a backslash', () => {
		fixture.write(ALPHA_SKILL, skillFile(ALPHA_FIELDS, 'Run `scripts\\helper.py` first.\n'));

		fixture.assertFailsOnce('writes the path "scripts\\helper.py" with a backslash');
	});

	for (const { label, metadata } of [
		{ label: 'on a line of its own', metadata: "\n    version: '1.0.0'" },
		{ label: 'below another key', metadata: "\n    origin: fixture's\n    version: '1.0.0'" },
		{ label: 'under a quoted key', metadata: "\n    'version': '1.0.0'" },
		{ label: 'below a comment beside the key', metadata: " # notes\n    version: '1.0.0'" },
		{ label: 'below an unindented comment', metadata: "\n# notes\n    version: '1.0.0'" },
		{ label: 'below a blank line', metadata: "\n\n    version: '1.0.0'" },
		{ label: 'in an inline map', metadata: "{ version: '1.0.0' }" },
		{ label: 'in an inline map with quoted keys', metadata: '{"origin":"fixture","version":"1.0.0"}' },
		{ label: 'in an inline map over two lines', metadata: "{ origin: fixture,\n    version: '1.0.0' }" },
	]) {
		it(`reports a version in the metadata of a SKILL.md, ${label}`, () => {
			fixture.write(ALPHA_SKILL, skillFile({ ...ALPHA_FIELDS, metadata }));

			fixture.assertFailsOnce('sets `metadata.version`');
		});
	}

	it('reports a version in the metadata of a SKILL.md with CRLF line endings', () => {
		const contents = skillFile({ ...ALPHA_FIELDS, metadata: "\n    version: '1.0.0'" });

		fixture.write(ALPHA_SKILL, contents.replaceAll('\n', '\r\n'));

		fixture.assertFailsOnce('sets `metadata.version`');
	});

	for (const { label, metadata } of [
		{ label: 'another key', metadata: '\n    origin: fixture' },
		{ label: 'a key ending in "version"', metadata: "\n    schema-version: '2'" },
		{ label: 'a comment naming one', metadata: '\n    # version: 2\n    origin: fixture' },
		{ label: 'a quoted value naming one', metadata: '{ origin: "fixture, version: 2" }' },
	]) {
		it(`accepts metadata holding only ${label}, and a body that shows a version`, () => {
			fixture.write(ALPHA_SKILL, skillFile({ ...ALPHA_FIELDS, metadata }, 'metadata:\n    version: 2\n'));

			const { status, output } = fixture.check();

			assert.equal(status, 0, output);
		});
	}

	it('reports each package a bundled package.json depends on that SKILL.md does not name', () => {
		fixture.write('.claude/skills/beta/SKILL.md', skillFile(BETA_FIELDS, 'Installs `named`.\n'));
		fixture.write('.claude/skills/beta/scripts/runtime/package.json', {
			dependencies: { named: '1.0.0', 'named-core': '1.0.0' },
		});

		fixture.assertFailsOnce('does not name "named-core", which scripts/runtime/package.json installs');
	});

	it('reports a package that a package.json beside SKILL.md depends on', () => {
		fixture.write('.claude/skills/beta/package.json', { dependencies: { unnamed: '1.0.0' } });

		fixture.assertFailsOnce('does not name "unnamed", which package.json installs');
	});

	for (const field of ['devDependencies', 'optionalDependencies', 'peerDependencies']) {
		it(`reports a package listed only in ${field}`, () => {
			fixture.write('.claude/skills/beta/scripts/package.json', { [field]: { unnamed: '1.0.0' } });

			fixture.assertFailsOnce('does not name "unnamed", which scripts/package.json installs');
		});
	}

	it('reports a package listed in two fields once', () => {
		fixture.write('.claude/skills/beta/scripts/package.json', {
			devDependencies: { unnamed: '1.0.0' },
			peerDependencies: { unnamed: '1.0.0' },
		});

		fixture.assertFailsOnce('does not name "unnamed", which scripts/package.json installs');
	});

	it('accepts a bundled package.json whose packages SKILL.md names, or that has none', () => {
		fixture.write('.claude/skills/beta/SKILL.md', skillFile(BETA_FIELDS, 'Installs `@scope/named`.\n'));
		fixture.write('.claude/skills/beta/scripts/runtime/package.json', {
			dependencies: { '@scope/named': '1.0.0' },
		});
		fixture.write('.claude/skills/beta/scripts/other/package.json', { private: true });

		const { status, output } = fixture.check();

		assert.equal(status, 0, output);
	});

	it('reports a bundled lockfile whose packages were not scanned', () => {
		fixture.write('.claude/skills/beta/scripts/runtime/package-lock.json', {
			packages: { 'node_modules/named': { version: '1.0.0', integrity: 'sha512-a' } },
		});

		fixture.assertFailsOnce('has packages or files of others, and no scripts/runtime/third-party.json');
	});

	it('reports a bundled package.json that does not parse', () => {
		fixture.write('.claude/skills/beta/scripts/package.json', '{');

		fixture.assertFailsOnce('scripts/package.json: does not parse as JSON');
	});

	it('counts a reference linked with a leading "./" as linked', () => {
		fixture.write(ALPHA_SKILL, skillFile(ALPHA_FIELDS, '[guide](./references/guide.md)\n'));
		fixture.write('.claude/skills/alpha/references/guide.md', '# Guide\n');

		const { status, output } = fixture.check();

		assert.equal(status, 0, output);
	});

	it('accepts a section heading carrying the same parenthetical as its contents entry', () => {
		fixture.write(ALPHA_SKILL, skillFile(ALPHA_FIELDS, '[guide](references/guide.md)\n'));
		fixture.write(
			'.claude/skills/alpha/references/guide.md',
			longReference('## Contents\n\n- Setup\n- Retry (backoff)\n\n', ['Setup', 'Retry (backoff)']),
		);

		const { status, output } = fixture.check();

		assert.equal(status, 0, output);
	});

	it('ignores a heading inside a tilde-fenced block whose closing fence is longer', () => {
		const example = '~~~markdown\n## Example output\n~~~~\n\n';

		fixture.write(ALPHA_SKILL, skillFile(ALPHA_FIELDS, '[guide](references/guide.md)\n'));
		fixture.write(
			'.claude/skills/alpha/references/guide.md',
			longReference(`## Contents\n\n- Setup\n\n${example}`, ['Setup']),
		);

		const { status, output } = fixture.check();

		assert.equal(status, 0, output);
	});

	it('accepts a description using "<" and ">" as comparisons rather than a tag', () => {
		fixture.write(
			ALPHA_SKILL,
			skillFile({ ...ALPHA_FIELDS, description: 'Flags a count that is < 10 or > 100 in release notes.' }),
		);

		const { status, output } = fixture.check();

		assert.equal(status, 0, output);
	});
});

describe('prompt checks', () => {
	it('passes a prompt whose links are an illustration and an in-page anchor', () => {
		fixture.write(
			'.github/prompts/alpha.prompt.md',
			promptFile('Cite as [config](../src/config.py). See [rules](#rules).\n'),
		);

		const { status, output } = fixture.check();

		assert.equal(status, 0, output);
		assert.match(output, /and 1 prompt\(s\)/);
	});

	for (const { file, budget } of [
		{ file: 'alpha.prompt.md', budget: 52_000 },
		{ file: 'audit-docs.prompt.md', budget: 36_000 },
	]) {
		it(`accepts ${file} at exactly its budget of ${budget} characters`, () => {
			fixture.write(`.github/prompts/${file}`, promptOfLength(budget));

			assert.equal(fixture.check().status, 0);
		});

		it(`reports ${file} one character over its budget of ${budget}`, () => {
			fixture.write(`.github/prompts/${file}`, promptOfLength(budget + 1));

			fixture.assertFailsOnce(`budget of ${budget}`);
		});
	}

	for (const { label, contents, message } of [
		{
			label: 'with a link to a real file',
			contents: promptFile('[catalogue](../../.claude-plugin/marketplace.json)\n'),
			message: 'a real file that will not travel',
		},
		{
			label: 'naming a bundle directory',
			contents: promptFile('Open `references/guide.md`.\n'),
			message: 'names "references/"',
		},
		{
			label: 'naming the skill half',
			contents: promptFile('Read SKILL.md first.\n'),
			message: 'names the skill half',
		},
		{ label: 'with no frontmatter block', contents: '# Alpha\n', message: 'alpha.prompt.md: no frontmatter block' },
	]) {
		it(`reports a prompt ${label}`, () => {
			fixture.write('.github/prompts/alpha.prompt.md', contents);

			fixture.assertFailsOnce(message);
		});
	}
});
