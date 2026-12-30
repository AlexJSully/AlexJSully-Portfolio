---
paths:
    - '.claude-plugin/marketplace.json'
    - '.claude/skills/*/.claude-plugin/plugin.json'
    - '.claude/skills/*/README.md'
    - '.claude/skills/*/SKILL.md'
    - '.claude/skills/*/agents/*.md'
    - '.claude/skills/*/assets/*.md'
    - '.claude/skills/*/references/*.md'
    - '.github/prompts/*.prompt.md'
---

# Published skills and their prompt halves

Three audits ship twice, once as a skill directory and once as a single prompt file:

| Prompt, for an agent that reads prompt files                               | Skill, for an agent that reads the Agent Skills format |
| -------------------------------------------------------------------------- | ------------------------------------------------------ |
| [`audit-docs.prompt.md`](../../.github/prompts/audit-docs.prompt.md)       | [`audit-docs/`](../skills/audit-docs/SKILL.md)         |
| [`audit-pr.prompt.md`](../../.github/prompts/audit-pr.prompt.md)           | [`audit-pr/`](../skills/audit-pr/SKILL.md)             |
| [`audit-quality.prompt.md`](../../.github/prompts/audit-quality.prompt.md) | [`audit-quality/`](../skills/audit-quality/SKILL.md)   |

Two audiences drive this. Someone whose employer allows a single file in the repository takes the prompt. Someone who can install a directory takes the skill, and gets the bundled `references/`, `agents/`, and `assets/` with it, subject to the caveat in [the plugin manifest section](#the-plugin-manifest-and-what-it-does-not-change) about which of those the specification actually covers.

## The contract: same objective, not same bytes

**Both halves aim at the same outcome. The skill may carry more capability to reach it.**

A reader of either half should be able to run the audit and get the same kind of result, held to the same rules, producing the same shape of report. What the skill adds is depth a single file cannot carry: reference material loaded on demand, subagents, and templates.

What must never differ:

- **A hard rule.** If one half forbids something, so does the other. A rule that exists in the skill and not the prompt is a silent downgrade for every prompt reader.
- **The scope resolution**, the evidence standard, and the output format.
- **The objective.** Both halves describe the same job.

What may differ:

- **Bundled depth.** Only the skill can point at `references/`, `agents/`, or `assets/`.
- **Fallback instructions for an agent that resolves less automatically.** The skill half of `audit-docs` carries a context-resolution table the prompt does not need.
- **Frontmatter**, which was never shared. The prompt carries the prompt-file keys; the skill carries the Agent Skills keys.

**This is a judgement, not a diff.** Nothing decides it mechanically, so after editing either half, hand both to the `prompt-skill-sync` subagent and read its verdict rather than assuming.

## Each half is downloaded alone

Whichever half someone takes is the only thing they get. Four rules follow.

- **A skill never names a prompt.** No `.prompt.md`, no `.github/prompts/`. The adopter has no such file. This includes the `description`, which loads at startup on every run.
- **A prompt never names a skill or anything beside it.** No `SKILL.md`, no `references/`, no `.claude/`, and no link to a real file in this repository. It is one file in a repository that has no directory for it.
- **A skill may name its own bundled files**, because they travel with it. This is what the skill format is for.
- **Neither half names a sibling audit or this repository.** A reader may hold exactly one of the three, and knows nothing of where it came from. The skill's plugin manifest is the exception: its [listing links](#listing-details-in-the-plugin-manifest) point at this repository, because no agent reads them as instructions.

An illustrative link, such as `[config.py](../src/config.py)` inside an example teaching the citation format, is not a real link and is allowed. The test is whether the target exists here: if it does, the author linked to something real and it will break.

`make -f .claude/Makefile check-skills` enforces every rule in this section, plus the specification itself: `name` matching the directory, `description` within its character limit, a body under 500 lines, every Markdown file in a skill within 39,000 bytes, so that one Codex read of 40,000 bytes returns all of it, a licence on every skill, and every bundled path resolving inside the skill directory. It holds each skill to the [skill authoring best practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices) a machine can decide: every file in `references/` and `assets/` linked from `SKILL.md` itself, a table of contents on every bundled Markdown file over 100 lines, a third-person `description` with no XML tag, a `name` free of the reserved words `anthropic` and `claude`, no backslash in a file path, and every package that a `package.json` in the skill installs named in `SKILL.md`. It refuses a locked package or a vendored folder that `scripts/runtime/third-party.json` does not list with a scan, or whose version the skill's `README.md` does not name. It also refuses a `metadata.version`, which nothing here keeps current, and gives each prompt a character budget: 36,000 for [`audit-docs.prompt.md`](../../.github/prompts/audit-docs.prompt.md), whose subject is narrower, and 52,000 for the other two. A skill can move detail into `references/`; a prompt is one file a reader scrolls, so its budget is the whole of what it can say. **Growth past a budget is a signal to condense, never to raise it.** What a prompt loses first is a rule restated across sections and a worked example following the rule it illustrates, and never a rule, a checklist item, or a category.

**Characters, because a line here is a paragraph.** `MD013` is off repository-wide and Prettier leaves prose unwrapped, so a single line runs to seventeen hundred characters. A line budget charges a prompt for its blank lines and its headings and lets it pay by deleting them, which makes the document harder to read while the number improves and nothing is condensed at all. Characters do not move when a file is reformatted, so the only way down is to cut what the prompt says. It is deliberately **not** part of `npm run validate`, because the repository must build, test, and lint with no agent tooling present.

## The plugin manifest, and what it does not change

A skill directory is a plugin root in two ways. In the repository holding it, a `.claude-plugin/plugin.json` inside it makes Claude Code load it as `<name>@skills-dir` on the next session, with no marketplace and no install step, and that manifest is what turns the files in `agents/` into agents a run can delegate to. Everywhere else, the marketplace at [`.claude-plugin/marketplace.json`](../../.claude-plugin/marketplace.json) lists it with a `source` of `./.claude/skills/<name>`, and VS Code and Claude Code install the directory as a plugin whose root `SKILL.md` is its one skill and whose `agents/` they find by default, manifest or not. Without either route the files in `agents/` stay ordinary files, which is what each `SKILL.md` already treats as the default when it tells the run to open one and follow it: `agents/` is a host extension, not part of the Agent Skills specification, which defines `references/`, `assets/`, and `scripts/` and nothing else.

**The manifest is an optimization, never a dependency.** Every bundled procedure is written to be run by opening its file, and each `SKILL.md` says so before it mentions delegating, because a skill that tells an agent to delegate to something the host never registered has no documented fallback: the call fails and the run improvises. An improvised prompt carries none of the scope bound or evidence bar written inside the procedure, which is the whole reason the file exists.

Consequences to know before editing a skill, its manifest, or the marketplace:

- **The delegation identifier differs by route.** It is `<skill>@skills-dir:<agent>` in place and `<skill>:<agent>` after a Claude Code marketplace install. Write neither into a published skill: naming the file and letting the run resolve the identifier is what keeps the instruction true on every host.
- **The skill's manifest and `agents/` travel with every install.** `npx skills` copies every file except `metadata.json` and the `.git`, `__pycache__`, and `__pypackages__` directories, and `gh skill` copies every file in the tree, so a recipient's copy carries `.claude-plugin/` and loads as `<name>@skills-dir` in their repository too.
- **No manifest carries a `version`.** Claude Code keys a marketplace install on it, so a fixed value freezes every recipient on the copy they first installed. Left out, the version is the commit the plugin came from, and a push to `main` reaches marketplace installs the way it reaches `npx skills`. VS Code ignores the field and pulls the repository instead.
- **A marketplace entry carries only `name`, `source`, and `description`.** VS Code reads `name`, `description`, `version`, and `source` from an entry and drops the rest, so a component declared there would exist in Claude Code alone, and `npx skills` skips any path without the leading `./`. The entry repeats the manifest's `description` because that is the copy VS Code shows. For the same reason the marketplace sets no `metadata.pluginRoot`, which VS Code applies to `./` sources and Claude Code does not.
- **Every listed skill carries a `README.md`, and it travels too.** VS Code renders `<source>/README.md` as the plugin's page, under exactly that name and with no fallback to `SKILL.md`, so a skill without one shows an empty page. It is a regular file rather than a symbolic link, because GitHub serves a link as the text of the path it points to, which `gh skill` installs in the file's place and VS Code can show before install. Every installer copies it with the skill, so it names nothing outside the skill directory and invokes the skill by name rather than by one host's command form. It also links nothing relative, naming a file beside it such as `LICENSE.txt` in a code span instead. This overrides the clickable-link rule in [`docs-authoring.md`](docs-authoring.md), because the plugin page VS Code opens from its Agent Plugins view strips a relative link's target and leaves link-coloured text that opens nothing.
- **One manifest per skill, one marketplace per repository.** VS Code reads `.plugin/plugin.json`, or a root `plugin.json` declaring the Agent Plugins `$schema`, ahead of `.claude-plugin/plugin.json`, and that format finds skills only under `skills/`, which would leave the directory's own `SKILL.md` unloaded. The Copilot CLI reads `.plugin/plugin.json`, any root `plugin.json`, and `.github/plugin/plugin.json` first. For marketplaces, VS Code and the Copilot CLI try `marketplace.json`, `.plugin/marketplace.json`, and `.github/plugin/marketplace.json` before `.claude-plugin/marketplace.json`, and the first one found is the whole catalogue.

[`plugin-manifests.mjs`](../scripts/plugin-manifests.mjs), which `make -f .claude/Makefile check-skills` runs, holds every manifest to these rules: it parses, its `name` matches the directory, it sets no `version`, it has an `author` object with a `name`, no competing manifest sits beside it, and every path in an `agents` key starts with `./`, stays inside the skill directory, and resolves. It requires the marketplace to list every skill that is not internal and nothing else, each entry carrying exactly the three keys above, with a `description` equal to its manifest's. That comparison is why a listed skill needs a manifest even though the marketplace route does not. It also requires each listed skill to carry a `README.md` that is a regular file and an [icon the Claude directory accepts](#submitting-to-the-claude-directory), to fill in its [listing details](#listing-details-in-the-plugin-manifest), to hold no symbolic link or nested plugin folder, and, unless the script's `SKILLS_WITH_SCRIPTS` array names it, to hold only [files the Claude directory accepts](#submitting-to-the-claude-directory). [`plugin-manifests.test.mjs`](../scripts/plugin-manifests.test.mjs) covers each of these rules, and `make -f .claude/Makefile test-scripts` runs it.

### Submitting to the Claude directory

The [Claude directory](https://claude.com/docs/plugins/submit) takes one submission per plugin, made by the maintainer in the [developer portal](https://claude.ai/directory/manage). **Set Plugin path to the skill directory**, such as `.claude/skills/audit-docs`. The directory then "reads and scans only that folder", whose own `.claude-plugin/plugin.json` it requires. With the field empty, the portal scans the repository root, which holds the site and every skill, so its findings do not describe any one plugin.

**Reproduce a portal finding with Plugin path set before changing a skill or adding a check for it.** A finding that disappears once the path is set needs no change here.

**Settle the icon before the first save.** The portal takes the listing icon from `.claude-plugin/icon.png` only the first time a plugin is saved or submitted, and changing the file later does not change the listing. The icon is a square PNG of 512 to 2048 pixels per side and under 2 MB, as the portal finding in [issue #635](https://github.com/AlexJSully/AlexJSully-Portfolio/issues/635) states, and `check-skills` fails a listed skill without one.

**Submission is paused.** The directory's policy check, which runs after validation passes, refuses `audit-docs`, `audit-pr`, `audit-quality`, and `typescript-code-and-test-standards`. Neither `check-skills` nor `claude plugin validate` reports its findings:

- **Images or fonts that can't be checked** ([issue #680](https://github.com/AlexJSully/AlexJSully-Portfolio/issues/680)): the finding allows only an icon, and not even that when any text names an image file or points to the icon. It also refused two plugins that name no image file. Taking the icon out of the plugin clears it, but `check-skills` requires the icon.
- **Commands in the plugin's text** and **Files with commands or web addresses** ([issue #682](https://github.com/AlexJSully/AlexJSully-Portfolio/issues/682)): these cover package manager names, install steps, shell commands, variables, settings file names, hook names, and agent file names. The skills name those in order to review code.

Check a plugin before submitting it, which needs Claude Code 2.1.305 or later. This runs a subset of the portal's checks. It passes a plugin holding a script, a nested plugin folder, a symbolic link, a restricted tool, or an icon of the wrong size, which `check-skills` catches:

```bash
claude plugin validate ./.claude/skills/audit-docs --profile directory
```

From a publisher without Verified status, the directory restricts scripts, `CLAUDE.md`, `AGENTS.md`, package manager configuration, and any `.claude-plugin/` or `.claude/skills/` folder nested inside the plugin, as the portal finding in [issue #628](https://github.com/AlexJSully/AlexJSully-Portfolio/issues/628) states. Its checklist also [rules out symbolic links](https://claude.com/docs/plugins/pre-submission-checklist#repository-and-folder-layout). `check-skills` fails a listed skill holding any of those, anything in a nested `.claude/` folder, or any file other than Markdown, text, JSON, YAML, PNG, JPEG, GIF, or WebP. An `.ico` fails too, because the directory [holds it for a reviewer](https://claude.com/docs/plugins/pre-submission-checklist#files-in-the-plugin-folder).

**These limits belong to that directory, not to a plugin.** The [Agent Skills specification](https://agentskills.io/specification) defines `scripts/`, and this repository's marketplace, `npx skills`, and `gh skill` install any file. A listed skill that bundles `scripts/`, such as [`create-pr-artifacts`](../skills/create-pr-artifacts/SKILL.md), is named in the `SKILLS_WITH_SCRIPTS` array of [`plugin-manifests.mjs`](../scripts/plugin-manifests.mjs), which lifts the limits on file types and names. It still holds no symbolic link and no nested plugin folder. An internal skill may bundle scripts without being named there, because the check covers only listed skills.

The directory also restricts the tools a skill pre-approves to `Read`, `Grep`, `Glob`, and `LS`, as the portal finding in [issue #627](https://github.com/AlexJSully/AlexJSully-Portfolio/issues/627) states. `check-skills` fails a listed skill whose `allowed-tools` or `allowedTools` holds anything but those bare names, so a path rule such as `Read(./docs/**)` fails too. An internal skill may pre-approve any tool.

The directory refuses a frontmatter value holding more than two recursive `**` globs, as the portal finding in [issue #662](https://github.com/AlexJSully/AlexJSully-Portfolio/issues/662) states, and `claude plugin validate` does not report it. `check-skills` fails a listed skill with more than two on one frontmatter line of any Markdown file, so write several extensions as one brace pattern, such as `**/*.{ts,tsx}`.

The directory warns about a download-and-run command without naming the line, as the portal finding in [issue #663](https://github.com/AlexJSully/AlexJSully-Portfolio/issues/663) states, and `claude plugin validate` does not report it. The word `eval` directly before a backtick is the inferred trigger, because a shell reads that as running a command's output. `check-skills` fails a listed skill with that text in any Markdown file, so write `eval()`.

### Listing details in the plugin manifest

The directory fills a listing from `plugin.json` and shows a missing value as "Not set", which `claude plugin validate` does not report. `check-skills` fails a listed skill without:

- `displayName`, the name shown in place of `name`.
- `keywords`, a list of one or more search terms.
- `homepage`, `repository`, `documentationUrl`, `supportUrl`, and `privacyPolicyUrl`, each an `https://` URL. The manifest reference [asks for that form](https://code.claude.com/docs/en/plugins/manifest-reference#directory-listing-fields) in the last three, and `check-skills` holds the first two to it as well. `documentationUrl` ends in that skill's own `README.md`.

`privacyPolicyUrl` opens the site's policy, whose "Agent plugins" section in [`policy.ts`](../../src/data/policy.ts) states what the plugins send and to whom. **Update that section when a skill starts or stops contacting a service.**

Three keys stay out. `version` would pin installs, as described above. `termsOfServiceUrl` has no page to point at, and the MIT licence in each skill sets the terms of use. `classification` is not in the [manifest reference](https://code.claude.com/docs/en/plugins/manifest-reference), and the portal fills it in after submission.

### Secret scanners read the tests too

skills.sh has Snyk [audit each skill after its first install](https://www.skills.sh/docs/api), tests included, and Snyk [reports a credential in one as a high risk](https://github.com/snyk/agent-scan/blob/main/docs/issue-codes.md#W008), a made-up one included. A test that needs one assembles it from pieces, as [`fake-secret.mjs`](../skills/create-pr-artifacts/scripts/test-support/fake-secret.mjs) does. `make -f .claude/Makefile scan-secrets` searches every skill with [gitleaks](https://github.com/gitleaks/gitleaks), which has to be installed, and fails on any match.

## A published skill stays reachable by name

**A published skill carries neither `user-invocable: false` nor `paths:`.** An adopter installs the directory and has the name on it and nothing else, so a key narrowing who may reach the skill, or when it activates, takes away the only handle they have. `user-invocable: false` hides it from the `/` menu outright. `paths:` is documented as limiting "when this skill is activated", and a skill carrying it did not answer to its own name here, though the documentation does not describe what happens when the command is typed while no matching file is open.

Where a project wants a skill to load automatically on certain files, the path glob belongs on a rules file, which is where [`code-style.md`](code-style.md) carries one. That mechanism stays inside the project and leaves the skill reachable everywhere.

An installable or internal skill may use both keys freely, and [`check-skill-publishability.mjs`](../scripts/check-skill-publishability.mjs) enforces this only against the `PUBLISHED` list. Nothing in the specification defines either key, so this is a policy of this repository rather than a rule of the format.

## The three states

Every skill is in exactly one, and [`check-skill-publishability.mjs`](../scripts/check-skill-publishability.mjs) prints which.

- **Published**, listed in that script's `PUBLISHED` array: used outside this repository, so **codebase-agnostic** (no path, script name, framework, or convention from here) and **language-agnostic**, except `typescript-code-and-test-standards`, whose subject is the language. Where an example needs a language, vary it across examples so no single one reads as required.
- **Installable**: an installer can offer it, but it is not held to the agnosticism bar.
- **Internal**: carries `metadata: internal: true`, which hides it from `npx skills` discovery and from installation unless `INSTALL_INTERNAL_SKILLS=1` is set, and keeps it out of the plugin marketplace, which offers every published and installable skill.

**Every skill carries a licence**, meaning both a `license` frontmatter key and a `LICENSE.txt` in the directory, because a copied directory is the whole of what the recipient gets. Nothing is exempt, internal skills included.

There is no `public` marker, because public is the absence of `internal`, and the Agent Skills specification defines no visibility field at all. `metadata` is its designated free-form map, and `internal` is the one key an installer actually reads, which is why the state does not survive every installer. `gh skill` reads none of it: `gh skill install <owner>/<repo> <skill> --allow-hidden-dirs` installs any skill here by name, and the same command without the name lists them all. Repository visibility is the only lever there, and the licence on every skill is what keeps that harmless. That flag is also what makes the skills visible at all, since `gh skill` skips `.claude/` as a hidden directory; `npx skills` clones the repository and reads `.claude/skills/` without one.

**No third-party skill is vendored into this repository.** One is fetched when wanted with `npx skills add <owner>/<repo> --skill <name>`, rather than copied in and then maintained. A skill may bundle or adapt a third-party file its scripts need, keeping the licence and a `SOURCE.txt` that names the commit and every change, as [`visual-diff-report`](../skills/create-pr-artifacts/scripts/vendor/visual-diff-report/SOURCE.txt) does.

## Frontmatter must parse as YAML

A `description` is usually the longest value in the file and the one most likely to contain a colon. An unquoted plain scalar may not contain a colon followed by a space, so a description reading `standards linters cannot catch: comment discipline` makes the whole document unparseable, and a host that uses a real YAML parser cannot load the skill at all. Quote any value containing `": "`. The check catches this class, because the script reads frontmatter with a regex that would otherwise accept what a parser rejects.

## Adding a new pair

Create `.github/prompts/<name>.prompt.md` and `.claude/skills/<name>/SKILL.md`, write both, then run the check. Add the name to `PUBLISHED` in the script only when it is meant for people outside this repository, since that list is what turns on the isolation and licensing rules.
