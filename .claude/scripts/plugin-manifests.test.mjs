// Tests for the plugin rules in `plugin-manifests.mjs`, run through the checker that reports them
// against a fixture repository from `fixture-repository.mjs`. Run with
// `make -f .claude/Makefile test-scripts`.
import assert from 'node:assert/strict';
import { mkdirSync, renameSync, rmSync, symlinkSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
// `node:test` has no unprefixed name, unlike the other built-in modules imported here.
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
	ALPHA_DESCRIPTION,
	ALPHA_ICON,
	ALPHA_MANIFEST,
	ALPHA_PLUGIN,
	ALPHA_README,
	MARKETPLACE,
	SCRIPTED_ICON,
	SCRIPTED_SKILL,
	createFixtureRepository,
	marketplace,
	pngFile,
} from './fixture-repository.mjs';

let fixture;

/** Returns a PNG from `pngFile` with only its header and closing chunks, which take 33 and 12 bytes. */
function withoutImageData(image) {
	return Buffer.concat([image.subarray(0, 33), image.subarray(-12)]);
}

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
		{ label: 'no author', manifest: { author: undefined }, message: 'has no `author.name`' },
		{ label: 'an author that is a string', manifest: { author: 'Fixture' }, message: 'has no `author.name`' },
		{ label: 'an author with no name', manifest: { author: {} }, message: 'has no `author.name`' },
		{ label: 'an empty author name', manifest: { author: { name: '' } }, message: 'has no `author.name`' },
		{ label: 'a non-string author name', manifest: { author: { name: 7 } }, message: 'has no `author.name`' },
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
			fixture.write(ALPHA_MANIFEST, { ...ALPHA_PLUGIN, ...manifest });

			fixture.assertFailsOnce(message);
		});
	}

	it('reports an agents path whose symbolic link leads out of the skill', () => {
		symlinkSync(
			join(fixture.root, '.claude/skills/beta'),
			join(fixture.root, '.claude/skills/alpha/agents/escape'),
		);
		fixture.write(ALPHA_MANIFEST, { ...ALPHA_PLUGIN, agents: './agents/escape' });

		fixture.assertFailsOnce('outside the skill', 'agents/escape: is a symbolic link');
	});

	it('accepts an agents path pointing at a directory inside the skill', () => {
		fixture.write(ALPHA_MANIFEST, { ...ALPHA_PLUGIN, agents: './agents' });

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

describe('plugin listing checks', () => {
	for (const { label, value } of [
		{ label: 'missing', value: undefined },
		{ label: 'an http:// URL', value: 'http://example.com' },
		{ label: 'a relative path', value: './README.md' },
		{ label: 'not a string', value: 7 },
		{ label: 'a list holding an https:// URL', value: ['https://example.com'] },
	]) {
		it(`reports each link of a listed skill when it is ${label}`, () => {
			const keys = ['homepage', 'repository', 'documentationUrl', 'supportUrl', 'privacyPolicyUrl'];
			const links = Object.fromEntries(keys.map((key) => [key, value]));

			fixture.write(ALPHA_MANIFEST, { ...ALPHA_PLUGIN, ...links });

			fixture.assertFailsOnce(...keys.map((key) => `${ALPHA_MANIFEST}: needs an https:// \`${key}\``));
		});
	}

	for (const { label, manifest, message } of [
		{ label: 'no displayName', manifest: { displayName: undefined }, message: 'needs a `displayName`' },
		{ label: 'an empty displayName', manifest: { displayName: '' }, message: 'needs a `displayName`' },
		{ label: 'a non-string displayName', manifest: { displayName: 7 }, message: 'needs a `displayName`' },
		{ label: 'no keywords', manifest: { keywords: undefined }, message: 'needs `keywords`' },
		{ label: 'an empty keywords list', manifest: { keywords: [] }, message: 'needs `keywords`' },
		{ label: 'keywords that are a string', manifest: { keywords: 'docs' }, message: 'needs `keywords`' },
		{ label: 'an empty keyword', manifest: { keywords: ['docs', ''] }, message: 'needs `keywords`' },
		{ label: 'a non-string keyword', manifest: { keywords: ['docs', 7] }, message: 'needs `keywords`' },
		{
			label: "another skill's README as its documentation",
			manifest: { documentationUrl: 'https://example.com/fixture/.claude/skills/beta/README.md' },
			message: 'must end in /.claude/skills/alpha/README.md',
		},
	]) {
		it(`reports a listed skill with ${label}`, () => {
			fixture.write(ALPHA_MANIFEST, { ...ALPHA_PLUGIN, ...manifest });

			fixture.assertFailsOnce(message);
		});
	}

	it('lets an internal skill carry a manifest with no listing fields', () => {
		const manifest = { name: 'beta', description: 'Beta plugin.', author: { name: 'Fixture' } };

		fixture.write('.claude/skills/beta/.claude-plugin/plugin.json', manifest);

		const { status, output } = fixture.check();

		assert.equal(status, 0, output);
	});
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
		{ file: 'agents/photo.jpg', message: 'is not a file type the Claude directory accepts' },
		{ file: 'agents/photo.jpeg', message: 'is not a file type the Claude directory accepts' },
		{ file: 'agents/photo.gif', message: 'is not a file type the Claude directory accepts' },
		{ file: 'agents/photo.webp', message: 'is not a file type the Claude directory accepts' },
		{ file: 'agents/PHOTO.PNG', message: 'is not a file type the Claude directory accepts' },
	]) {
		it(`reports ${file} in an offered skill`, () => {
			fixture.write(`.claude/skills/alpha/${file}`, '{}');

			fixture.assertFailsOnce(`.claude/skills/alpha/${file}: ${message}`);
		});
	}

	for (const file of [
		'agents/notes.txt',
		'agents/data.json',
		'agents/data.yaml',
		'agents/data.yml',
		'agents/.DS_Store',
	]) {
		it(`accepts ${file} in an offered skill`, () => {
			fixture.write(`.claude/skills/alpha/${file}`, 'contents');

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

	describe('in a listed skill that runs bundled scripts', () => {
		const skill = `.claude/skills/${SCRIPTED_SKILL}`;

		beforeEach(() => fixture.addOfferedSkill(SCRIPTED_SKILL));

		it('accepts scripts, HTML, and a lockfile', () => {
			fixture.write(`${skill}/scripts/run.mjs`, 'export {};\n');
			fixture.write(`${skill}/scripts/template.html`, '<!doctype html>\n');
			fixture.write(`${skill}/scripts/runtime/package-lock.json`, '{}');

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

describe('plugin icon checks', () => {
	const skill = `.claude/skills/${SCRIPTED_SKILL}`;

	beforeEach(() => fixture.addOfferedSkill(SCRIPTED_SKILL));

	it('reports a valid icon in a skill without scripts', () => {
		fixture.write(ALPHA_ICON, pngFile(512, 512));

		fixture.assertFailsOnce(`${ALPHA_ICON}: is not a file type the Claude directory accepts`);
	});

	for (const { label, contents, message } of [
		{ label: 'is not a PNG', contents: 'contents', message: 'is not a PNG' },
		{ label: 'is not square', contents: pngFile(1024, 512), message: 'is 1024 by 512 pixels' },
		{ label: 'is one pixel too small', contents: pngFile(511, 511), message: 'is 511 by 511 pixels' },
		{ label: 'is one pixel too large', contents: pngFile(2049, 2049), message: 'is 2049 by 2049 pixels' },
		{ label: 'reaches 2 MB', contents: pngFile(512, 512, 2_000_000), message: 'is 2000000 bytes' },
		{ label: 'ends before its size', contents: pngFile(512, 512).subarray(0, 20), message: 'is damaged' },
		{ label: 'ends inside its image data', contents: pngFile(512, 512).subarray(0, 60), message: 'is damaged' },
		{ label: 'has an altered header', contents: pngFile(512, 512).fill(0x77, 24, 25), message: 'is damaged' },
		{ label: 'has altered image data', contents: pngFile(512, 512).fill(0xff, 45, 60), message: 'is damaged' },
		{ label: 'has no image data', contents: withoutImageData(pngFile(512, 512)), message: 'is damaged' },
		{ label: 'has no closing chunk', contents: pngFile(512, 512).subarray(0, -12), message: 'is damaged' },
	]) {
		it(`reports an icon that ${label}`, () => {
			fixture.write(SCRIPTED_ICON, contents);

			fixture.assertFailsOnce(`${SCRIPTED_ICON}: ${message}`);
		});
	}

	it('reports a skill with scripts and no icon', () => {
		unlinkSync(join(fixture.root, SCRIPTED_ICON));

		fixture.assertFailsOnce(`${SCRIPTED_ICON}: is missing`);
	});

	it('reports a missing icon when the marketplace is missing too', () => {
		unlinkSync(join(fixture.root, SCRIPTED_ICON));
		unlinkSync(join(fixture.root, MARKETPLACE));

		fixture.assertFailsOnce(`${SCRIPTED_ICON}: is missing`, 'missing, so no skill is installable');
	});

	it('reports a missing icon when .claude-plugin is a file', () => {
		const folder = `${skill}/.claude-plugin`;

		rmSync(join(fixture.root, folder), { recursive: true });
		fixture.write(folder, 'contents');

		fixture.assertFailsOnce(`${SCRIPTED_ICON}: is missing`, 'has no .claude-plugin/plugin.json');
	});

	it('reports an icon whose name differs from icon.png only in case', () => {
		renameSync(join(fixture.root, SCRIPTED_ICON), join(fixture.root, skill, '.claude-plugin/Icon.png'));

		fixture.assertFailsOnce(`${SCRIPTED_ICON}: is missing`);
	});

	// A case-sensitive file system also reports the manifest in that folder as missing.
	it('reports an icon whose folder differs from .claude-plugin only in case', () => {
		const root = join(fixture.root, skill);

		renameSync(join(root, '.claude-plugin'), join(root, '.Claude-Plugin'));

		const { status, output } = fixture.check();

		assert.equal(status, 1, output);
		assert.ok(output.includes(`${SCRIPTED_ICON}: is missing`), output);
	});

	it('reports an icon that is a symbolic link to itself once, as a link', () => {
		unlinkSync(join(fixture.root, SCRIPTED_ICON));
		symlinkSync('icon.png', join(fixture.root, SCRIPTED_ICON));

		fixture.assertFailsOnce(`${SCRIPTED_ICON}: is a symbolic link`);
	});

	it('reports a bundled file that is a symbolic link to itself once, as a link', () => {
		symlinkSync('loop.md', join(fixture.root, '.claude/skills/alpha/agents/loop.md'));

		fixture.assertFailsOnce('.claude/skills/alpha/agents/loop.md: is a symbolic link');
	});

	it('reports a .claude-plugin that is a symbolic link once, as a link', () => {
		const folder = join(fixture.root, skill, '.claude-plugin');

		renameSync(folder, join(fixture.root, 'moved'));
		symlinkSync(join(fixture.root, 'moved'), folder);

		fixture.assertFailsOnce(`${skill}/.claude-plugin: is a symbolic link`);
	});

	for (const { label, contents } of [
		{ label: 'the smallest size', contents: pngFile(512, 512) },
		{ label: 'the largest size', contents: pngFile(2048, 2048) },
		{ label: 'one byte under 2 MB', contents: pngFile(512, 512, 1_999_999) },
	]) {
		it(`accepts an icon of ${label}`, () => {
			fixture.write(SCRIPTED_ICON, contents);

			const { status, output } = fixture.check();

			assert.equal(status, 0, output);
		});
	}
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
