// Tests for the plugin rules in `plugin-manifests.mjs`, run through the checker that reports them
// against a fixture repository from `fixture-repository.mjs`. Run with
// `make -f .claude/Makefile test-scripts`.
import assert from 'node:assert/strict';
import { mkdirSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
// `node:test` has no unprefixed name, unlike the other built-in modules imported here.
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
	ALPHA_DESCRIPTION,
	ALPHA_MANIFEST,
	ALPHA_README,
	MARKETPLACE,
	createFixtureRepository,
	marketplace,
} from './fixture-repository.mjs';

/** The size at which the Claude directory stops accepting a text file without a reviewer. */
const DIRECTORY_TEXT_LIMIT = 256 * 1024;

let fixture;

beforeEach(() => {
	fixture = createFixtureRepository();
});

afterEach(() => fixture.remove());

describe('plugin manifest checks', () => {
	it('passes a skill whose manifest and marketplace entry agree', () => {
		const { status, output } = fixture.check();

		assert.equal(status, 0, output);
		assert.match(output, /ok {3}\.claude-plugin\/marketplace\.json/);
	});

	for (const { label, manifest, message } of [
		{ label: 'a version', manifest: { version: '1.0.0' }, message: 'sets a version' },
		{ label: 'a name unlike its directory', manifest: { name: 'other' }, message: 'does not match the directory' },
		{ label: 'a non-string agents entry', manifest: { agents: [7] }, message: 'declares agent 7;' },
		{
			label: 'an agents path without "./"',
			manifest: { agents: 'agents/helper.md' },
			message: 'starting with "./"',
		},
		{
			label: 'an agents path leaving the skill',
			manifest: { agents: './../beta/SKILL.md' },
			message: 'outside the skill',
		},
		{
			label: 'an agents path that does not exist',
			manifest: { agents: './agents/gone.md' },
			message: 'does not exist',
		},
	]) {
		it(`reports a manifest carrying ${label}`, () => {
			fixture.write(ALPHA_MANIFEST, { name: 'alpha', description: ALPHA_DESCRIPTION, ...manifest });

			fixture.assertFailsOnce(message);
		});
	}

	it('reports an agents path whose symbolic link leads out of the skill', () => {
		symlinkSync(
			join(fixture.root, '.claude/skills/beta'),
			join(fixture.root, '.claude/skills/alpha/agents/escape'),
		);
		fixture.write(ALPHA_MANIFEST, { name: 'alpha', description: ALPHA_DESCRIPTION, agents: './agents/escape' });

		fixture.assertFailsOnce('outside the skill', 'agents/escape: is a symbolic link');
	});

	it('accepts an agents path pointing at a directory inside the skill', () => {
		fixture.write(ALPHA_MANIFEST, { name: 'alpha', description: ALPHA_DESCRIPTION, agents: './agents' });

		assert.equal(fixture.check().status, 0);
	});

	for (const competing of ['plugin.json', '.plugin/plugin.json', '.github/plugin/plugin.json']) {
		it(`reports a second manifest at ${competing}, which a host reads first`, () => {
			fixture.write(`.claude/skills/alpha/${competing}`, { name: 'alpha' });

			fixture.assertFailsOnce('a host reads this ahead of');
		});
	}

	for (const { label, contents, message } of [
		{ label: 'does not parse', contents: '{', message: 'does not parse as JSON' },
		{ label: 'is not an object', contents: 'null', message: 'is not a JSON object' },
	]) {
		it(`reports a manifest that ${label}, and goes on to check the marketplace`, () => {
			fixture.write(ALPHA_MANIFEST, contents);
			fixture.write(MARKETPLACE, marketplace({ metadata: { pluginRoot: './plugins' } }));

			fixture.assertFailsOnce(message, 'sets `metadata.pluginRoot`');
		});
	}
});

describe('plugin file checks', () => {
	for (const { file, message } of [
		{ file: 'vendor/.claude-plugin/plugin.json', message: 'sits in a plugin folder nested inside this one' },
		{ file: '.claude/skills/gamma/SKILL.md', message: 'sits in a plugin folder nested inside this one' },
		{ file: 'agents/CLAUDE.md', message: 'the Claude directory restricts a file named CLAUDE.md' },
		{ file: 'AGENTS.md', message: 'the Claude directory restricts a file named AGENTS.md' },
		{ file: 'package.json', message: 'the Claude directory restricts a file named package.json' },
		{ file: 'package-lock.json', message: 'the Claude directory restricts a file named package-lock.json' },
		{ file: 'npm-shrinkwrap.json', message: 'the Claude directory restricts a file named npm-shrinkwrap.json' },
		{ file: 'pnpm-lock.yaml', message: 'the Claude directory restricts a file named pnpm-lock.yaml' },
		{ file: 'pnpm-workspace.yaml', message: 'the Claude directory restricts a file named pnpm-workspace.yaml' },
		{ file: '.yarnrc.yml', message: 'the Claude directory restricts a file named .yarnrc.yml' },
		{ file: 'requirements.txt', message: 'the Claude directory restricts a file named requirements.txt' },
		{ file: 'scripts/run.mjs', message: 'is not a file type the Claude directory accepts' },
		{ file: '.npmrc', message: 'is not a file type the Claude directory accepts' },
		{ file: '.claude-plugin/icon.svg', message: 'is not a file type the Claude directory accepts' },
		{ file: 'agents/icon.ico', message: 'is not a file type the Claude directory accepts' },
	]) {
		it(`reports ${file} in an offered skill`, () => {
			fixture.write(`.claude/skills/alpha/${file}`, '{}');

			fixture.assertFailsOnce(`.claude/skills/alpha/${file}: ${message}`);
		});
	}

	for (const file of [
		'.claude-plugin/icon.png',
		'agents/notes.txt',
		'agents/data.json',
		'agents/data.yaml',
		'agents/data.yml',
		'agents/photo.jpg',
		'agents/photo.jpeg',
		'agents/photo.gif',
		'agents/photo.webp',
		'agents/PHOTO.PNG',
		'agents/.DS_Store',
	]) {
		it(`accepts ${file} in an offered skill`, () => {
			fixture.write(`.claude/skills/alpha/${file}`, 'contents');

			const { status, output } = fixture.check();

			assert.equal(status, 0, output);
		});
	}

	for (const { label, file, contents, message } of [
		{
			label: 'as large as the directory limit',
			file: 'agents/data.json',
			contents: ' '.repeat(DIRECTORY_TEXT_LIMIT),
			message: `is ${DIRECTORY_TEXT_LIMIT} bytes`,
		},
		{
			label: 'that is not UTF-8',
			file: 'agents/notes.txt',
			contents: Buffer.from('café', 'latin1'),
			message: 'is not UTF-8 text',
		},
		{
			label: 'holding a NUL byte',
			file: 'agents/notes.txt',
			contents: 'before\0after',
			message: 'is not UTF-8 text',
		},
	]) {
		it(`reports a text file ${label} in an offered skill`, () => {
			writeFileSync(join(fixture.root, '.claude/skills/alpha', file), contents);

			fixture.assertFailsOnce(`.claude/skills/alpha/${file}: ${message}`);
		});
	}

	for (const { label, file, contents } of [
		{
			label: 'a text file one byte under the directory limit',
			file: 'agents/data.json',
			contents: ' '.repeat(DIRECTORY_TEXT_LIMIT - 1),
		},
		{ label: 'UTF-8 text beyond ASCII', file: 'agents/notes.txt', contents: 'café ✅' },
		{
			label: 'an image, whose bytes are not UTF-8',
			file: 'agents/photo.png',
			contents: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00]),
		},
	]) {
		it(`accepts ${label} in an offered skill`, () => {
			writeFileSync(join(fixture.root, '.claude/skills/alpha', file), contents);

			const { status, output } = fixture.check();

			assert.equal(status, 0, output);
		});
	}

	for (const { label, target } of [
		{ label: 'a file', target: 'shared/guide.md' },
		{ label: 'a directory, without reading what it holds', target: 'shared' },
		{ label: 'a directory above it', target: '.claude/skills/alpha' },
		{ label: 'nothing', target: 'shared/gone.md' },
	]) {
		it(`reports a symbolic link in an offered skill to ${label}`, () => {
			fixture.write('shared/guide.md', '# Guide\n');
			fixture.write('shared/run.mjs', 'export {};\n');
			symlinkSync(join(fixture.root, target), join(fixture.root, '.claude/skills/alpha/agents/linked.md'));

			fixture.assertFailsOnce('.claude/skills/alpha/agents/linked.md: is a symbolic link');
		});
	}

	it('reports an offered skill whose directory is a symbolic link, and prints no ok line for it', () => {
		const skill = join(fixture.root, '.claude/skills/gamma');
		const target = join(fixture.root, 'gamma');

		fixture.addOfferedSkill('gamma');
		renameSync(skill, target);
		symlinkSync(target, skill);

		const output = fixture.assertFailsOnce('.claude/skills/gamma/: is a symbolic link');

		assert.doesNotMatch(output, /ok {3}gamma /);
	});

	describe('in a skill that bundles an image', () => {
		beforeEach(() => fixture.write('.claude/skills/alpha/.claude-plugin/icon.png', 'contents'));

		for (const { label, file, contents, message } of [
			{
				label: 'a file naming the image',
				file: 'agents/helper.md',
				contents: 'The icon is `.claude-plugin/icon.png`.\n',
				message: 'names the bundled image icon.png',
			},
			{
				label: 'a README naming the image in backticks',
				file: 'README.md',
				contents: 'The icon is `.claude-plugin/icon.png`.\n',
				message: 'names the bundled image icon.png',
			},
			{
				label: 'a file other than the README showing the image',
				file: 'agents/helper.md',
				contents: '![Alpha icon](../.claude-plugin/icon.png)\n',
				message: 'names the bundled image icon.png',
			},
			{
				label: 'a file joining globs with commas',
				file: 'agents/helper.md',
				contents: "---\napplyTo: '**/*.ts,**/*.tsx'\n---\n",
				message: 'joins globs with commas',
			},
			{
				label: 'a file joining globs with a comma and a space',
				file: 'agents/helper.md',
				contents: "---\napplyTo: '**/*.ts, **/*.tsx'\n---\n",
				message: 'joins globs with commas',
			},
			{
				label: 'a file doing both, once',
				file: 'agents/helper.md',
				contents: "---\napplyTo: '**/*.ts,**/*.tsx'\n---\n\nSee icon.png.\n",
				message: 'names the bundled image icon.png',
			},
		]) {
			it(`reports ${label}`, () => {
				fixture.write(`.claude/skills/alpha/${file}`, contents);

				fixture.assertFailsOnce(`.claude/skills/alpha/${file}: ${message}`);
			});
		}

		for (const { label, file, contents } of [
			{
				label: 'a README showing the image with Markdown image syntax',
				file: 'README.md',
				contents: '# alpha\n\n![Alpha icon](.claude-plugin/icon.png)\n',
			},
			{
				label: 'a manifest whose icon key names the image',
				file: '.claude-plugin/plugin.json',
				contents: { name: 'alpha', description: ALPHA_DESCRIPTION, icon: './.claude-plugin/icon.png' },
			},
			{
				label: 'a file holding one glob per string',
				file: 'agents/helper.md',
				contents: "---\npaths:\n    - '**/*.ts'\n    - '**/*.tsx'\n---\n",
			},
			{
				label: 'a file listing globs in separate code spans',
				file: 'agents/helper.md',
				contents: 'Read `*.csproj`, `*.vbproj`, and `*.sln`.\n',
			},
			{
				label: 'a file naming an image the skill does not bundle',
				file: 'agents/helper.md',
				contents: '![Queue depth](images/queue-dashboard.png)\n',
			},
		]) {
			it(`accepts ${label}`, () => {
				fixture.write(`.claude/skills/alpha/${file}`, contents);

				const { status, output } = fixture.check();

				assert.equal(status, 0, output);
			});
		}
	});

	it('accepts a file joining globs with commas in a skill that bundles no image', () => {
		fixture.write('.claude/skills/alpha/agents/helper.md', "---\napplyTo: '**/*.ts,**/*.tsx'\n---\n");

		const { status, output } = fixture.check();

		assert.equal(status, 0, output);
	});

	describe('in a listed skill that runs bundled scripts', () => {
		const skill = '.claude/skills/create-pr-artifacts';

		beforeEach(() => fixture.addOfferedSkill('create-pr-artifacts'));

		it('accepts scripts, HTML, and a lockfile', () => {
			fixture.write(`${skill}/scripts/run.mjs`, 'export {};\n');
			fixture.write(`${skill}/scripts/template.html`, '<!doctype html>\n');
			fixture.write(`${skill}/scripts/runtime/package-lock.json`, '{}');

			const { status, output } = fixture.check();

			assert.equal(status, 0, output);
		});

		it('accepts a text file over the directory limit', () => {
			fixture.write(`${skill}/scripts/data.json`, ' '.repeat(DIRECTORY_TEXT_LIMIT));

			const { status, output } = fixture.check();

			assert.equal(status, 0, output);
		});

		it('accepts a file naming a bundled image', () => {
			fixture.write(`${skill}/scripts/logo.png`, 'contents');
			fixture.write(`${skill}/scripts/notes.md`, 'The logo is `logo.png`.\n');

			const { status, output } = fixture.check();

			assert.equal(status, 0, output);
		});

		it('still reports a nested plugin folder', () => {
			fixture.write(`${skill}/scripts/.claude-plugin/plugin.json`, '{}');

			fixture.assertFailsOnce('sits in a plugin folder nested inside this one');
		});

		it('still reports a symbolic link', () => {
			fixture.write(`${skill}/scripts/run.mjs`, 'export {};\n');
			symlinkSync(join(fixture.root, skill, 'scripts/run.mjs'), join(fixture.root, skill, 'scripts/linked.mjs'));

			fixture.assertFailsOnce('scripts/linked.mjs: is a symbolic link');
		});
	});

	it('lets an internal skill bundle a script', () => {
		fixture.write('.claude/skills/beta/scripts/run.mjs', 'export {};\n');

		const { status, output } = fixture.check();

		assert.equal(status, 0, output);
	});
});

describe('plugin marketplace checks', () => {
	for (const { label, overrides, message } of [
		{ label: 'no name', overrides: { name: undefined }, message: 'needs a `name` and an `owner.name`' },
		{ label: 'no owner', overrides: { owner: undefined }, message: 'needs a `name` and an `owner.name`' },
		{
			label: 'a plugin root',
			overrides: { metadata: { pluginRoot: './plugins' } },
			message: 'sets `metadata.pluginRoot`',
		},
		{ label: 'no plugins array', overrides: { plugins: undefined }, message: 'has no `plugins` array' },
		{ label: 'no entry for an offered skill', overrides: { plugins: [] }, message: 'does not list "alpha"' },
	]) {
		it(`reports a marketplace with ${label}`, () => {
			fixture.write(MARKETPLACE, marketplace(overrides));

			fixture.assertFailsOnce(message);
		});
	}

	for (const { label, entry, message } of [
		{
			label: 'the wrong source',
			entry: { source: './alpha' },
			message: 'must have source "./.claude/skills/alpha"',
		},
		{ label: 'a key hosts read differently', entry: { strict: false }, message: 'sets `strict`' },
		{ label: 'no description', entry: { description: undefined }, message: 'has no description' },
		{
			label: 'a description unlike its manifest',
			entry: { description: 'Other.' },
			message: 'description differs',
		},
	]) {
		it(`reports an entry with ${label}`, () => {
			const alpha = { name: 'alpha', source: './.claude/skills/alpha', description: ALPHA_DESCRIPTION, ...entry };

			fixture.write(MARKETPLACE, marketplace({ plugins: [alpha] }));

			fixture.assertFailsOnce(message);
		});
	}

	it('reports an entry for an internal skill', () => {
		const beta = { name: 'beta', source: './.claude/skills/beta', description: 'Beta plugin.' };

		fixture.write(MARKETPLACE, marketplace({ plugins: [...marketplace().plugins, beta] }));

		fixture.assertFailsOnce('lists "beta", which is not a skill an installer may offer');
	});

	it('reports a repeated entry once, and its other failures once', () => {
		const wrong = { name: 'alpha', source: './alpha', description: ALPHA_DESCRIPTION };

		fixture.write(MARKETPLACE, marketplace({ plugins: [wrong, wrong] }));

		fixture.assertFailsOnce('lists "alpha" more than once', 'must have source');
	});

	for (const { label, replace, alsoReported = [] } of [
		{ label: 'a directory', replace: (readme) => mkdirSync(readme) },
		// The check reads only the entry's own type, never a link's target, so one link stands for every target.
		{
			label: 'a symbolic link to a file inside the skill',
			replace: (readme) => symlinkSync(join(fixture.root, '.claude/skills/alpha/SKILL.md'), readme),
			alsoReported: ['README.md: is a symbolic link'],
		},
	]) {
		it(`reports a README.md that is ${label}`, () => {
			const readme = join(fixture.root, ALPHA_README);

			unlinkSync(readme);
			replace(readme);

			fixture.assertFailsOnce('has no README.md that is a regular file', ...alsoReported);
		});
	}

	it('reports a listed skill with no README.md', () => {
		unlinkSync(join(fixture.root, ALPHA_README));

		fixture.assertFailsOnce('has no README.md');
	});

	// Only a case-insensitive file system, such as macOS's default, tells this case apart from an
	// `existsSync` check; on a case-sensitive one both approaches report the renamed file.
	it('reports a README whose name differs from README.md only in case', () => {
		renameSync(join(fixture.root, ALPHA_README), join(fixture.root, '.claude/skills/alpha/readme.md'));

		fixture.assertFailsOnce('has no README.md');
	});

	it('reports a listed skill that has no manifest to compare against', () => {
		unlinkSync(join(fixture.root, ALPHA_MANIFEST));

		fixture.assertFailsOnce('has no .claude-plugin/plugin.json');
	});

	for (const shadowing of ['marketplace.json', '.plugin/marketplace.json', '.github/plugin/marketplace.json']) {
		it(`reports a marketplace file at ${shadowing}, which hosts read first, and prints no ok line`, () => {
			fixture.write(shadowing, { plugins: [] });

			const output = fixture.assertFailsOnce('so it hides that catalogue');

			assert.doesNotMatch(output, /ok {3}\.claude-plugin\/marketplace\.json/);
		});
	}

	it('reports a missing marketplace', () => {
		unlinkSync(join(fixture.root, MARKETPLACE));

		fixture.assertFailsOnce('missing, so no skill is installable');
	});
});
