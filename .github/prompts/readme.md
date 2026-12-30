# Prompts directory

Reusable audit prompts for code review, documentation, and codebase quality. Each one ships **twice**, so it works whether or not you can install a directory into your repository:

| Prompt file, one file you can copy                   | Skill directory, for any Agent Skills host                              |
| ---------------------------------------------------- | ----------------------------------------------------------------------- |
| [`audit-docs.prompt.md`](audit-docs.prompt.md)       | [`audit-docs/SKILL.md`](../../.claude/skills/audit-docs/SKILL.md)       |
| [`audit-pr.prompt.md`](audit-pr.prompt.md)           | [`audit-pr/SKILL.md`](../../.claude/skills/audit-pr/SKILL.md)           |
| [`audit-quality.prompt.md`](audit-quality.prompt.md) | [`audit-quality/SKILL.md`](../../.claude/skills/audit-quality/SKILL.md) |

**The two halves carry the same objective, not the same bytes.** Both describe the same job, hold you to the same rules, and produce the same shape of report. The skill can carry more to get there, because a directory can bundle reference material, subagents, and templates that a single file cannot.

Take whichever suits your constraints. Each half works alone: a prompt names nothing beside it, a skill names nothing outside itself, and neither refers to the other or to a sibling audit.

> [!CAUTION]
> **AI makes mistakes and hallucinations.** These prompts drive AI-driven analysis and documentation generation, so review all output before merging. Verify that changes are factually accurate against your codebase, aligned with your standards, free of invented function names, file paths, or logic, and tested. Do not blindly merge AI-generated changes.

## Picking one

- **`audit-pr`** reviews a diff: what a change does, what it breaks, and whether it should merge. Categories entered selectively through a triage table, every finding quoting the changed line, and a refutation pass that deletes findings which do not survive scrutiny.
- **`audit-quality`** audits code as it stands rather than a change. Thirteen categories, discovery before findings, and the same evidence and refutation discipline.
- **`audit-docs`** owns documentation accuracy for both. Evidence is a file, a symbol, and a verbatim quote rather than a line number, and unverifiable claims go to an explicit "unverified" list instead of into the prose. It holds every page to two readers, a newcomer meeting the system for the first time and someone who already works in it, and reports which of the two a document fails.

Run one, not all three.

## Scope defaults

None of them audits your whole repository by default, which matters on a large codebase or a monorepo.

`audit-docs` and `audit-quality` resolve scope in order, stopping at the first rule that applies: an explicit instruction, the active pull request, uncommitted changes, the component or system the surrounding task concerns (for `audit-docs`, the files that task created or changed), and only then everything. That last rung differs by what each one edits: the whole documentation set for `audit-docs`, the whole repository for `audit-quality`. Both state which rule applied in their output.

`audit-pr` stops at the branch's own commits and has no whole-repository rung at all: with no change to review it reports nothing rather than widening.

## Installing

**As a single prompt file.** Copy the `.prompt.md` into `.github/prompts/` and invoke it with `/audit-pr` in chat. Use this path when repository policy prevents installing anything else, since it is one file with no dependencies.

**As a skill, by package manager.** Every prompt above also ships as a skill directory. Two installers do the job, and either places it wherever your agent reads it. The skill names are `audit-docs`, `audit-pr`, and `audit-quality`.

With [`npx skills`](https://github.com/vercel-labs/skills), from Vercel Labs:

```bash
npx skills add AlexJSully/AlexJSully-Portfolio                     # pick from a list
npx skills add AlexJSully/AlexJSully-Portfolio --skill audit-docs  # or name one
npx skills add AlexJSully/AlexJSully-Portfolio --all               # or take every one
npx skills update                                                  # take later changes
```

It clones the repository and reads the default branch, so what you get is the current state of `main`. `list` and `remove` manage what you already have.

With [`gh skill`](https://cli.github.com/manual/gh_skill), from the GitHub CLI, in public preview. The skills sit in this repository's `.claude/skills/`, a hidden directory that `gh skill` skips unless told to include it, so every command below carries `--allow-hidden-dirs`. That flag puts the floor at version 2.91.0. Given no version, `gh skill` resolves the newest tagged release rather than the default branch, and a release carries only the skills present at its tag, so `--pin` is what reaches any other commit:

```bash
gh skill install AlexJSully/AlexJSully-Portfolio audit-pr --allow-hidden-dirs                        # newest release
gh skill install AlexJSully/AlexJSully-Portfolio audit-pr --allow-hidden-dirs --pin <tag-or-commit>  # a chosen ref
gh skill install AlexJSully/AlexJSully-Portfolio audit-pr --allow-hidden-dirs --force                # overwrite what is installed
```

Three things differ from `npx skills`. The skill name is positional rather than a `--skill` value. `--pin` takes a git tag or a commit SHA, which is how to ask for a ref the newest release predates. And `gh skill update` accepts no `--allow-hidden-dirs` of its own; where it does not pick up a change, re-running `install --force` does. Expect a warning that skills in a hidden directory may be copies from another publisher: this repository is where these ones are written.

Both target Claude Code, Copilot, Cursor, Codex, and Gemini CLI. `gh skill` installs for Copilot by default and reaches the others through `--agent`.

**As an agent plugin.** An agent plugin is an installable bundle of agent customizations, here one skill and the subagents it ships with, which VS Code lists under **Agent Plugins** in the Extensions view and Claude Code installs with `claude plugin install`. This repository is a plugin marketplace, meaning a repository whose manifest lists plugins a host can install: [`marketplace.json`](../../.claude-plugin/marketplace.json) offers `audit-docs`, `audit-pr`, `audit-quality`, `create-pr-artifacts`, and `typescript-code-and-test-standards` as one plugin each. A host lists them only once you have added the marketplace, because the only one VS Code knows by default, as of version 1.139, is `github/awesome-copilot`.

In VS Code 1.112 or later, run **Chat: Install Plugin from Source** and enter `AlexJSully/AlexJSully-Portfolio`, or from 1.113 [add the marketplace](https://vscode.dev/redirect?url=vscode%3A%2F%2Fchat-plugin%2Fadd-marketplace%3Fref%3DQWxleEpTdWxseS9BbGV4SlN1bGx5LVBvcnRmb2xpbw%253D%253D) in one click. Then search `@agentPlugins` in the Extensions view, install a plugin, and run its skill as `/audit-docs`. A list you set by hand replaces the default rather than adding to it, so keep the default entry:

```json
"chat.plugins.marketplaces": ["github/awesome-copilot#marketplace", "AlexJSully/AlexJSully-Portfolio"]
```

VS Code reads the catalogue from the `main` branch and caches it for eight hours, which **Chat: Refresh Plugin Marketplaces** clears. The first install clones the whole repository, about 31 MB, and with extension auto-update on, VS Code pulls it about once a day after that.

In Claude Code 2.1.142 or later, the first version that loads a plugin's root `SKILL.md`, `--sparse` limits the checkout to the two directories the plugins read rather than the whole site:

```bash
claude plugin marketplace add AlexJSully/AlexJSully-Portfolio --sparse .claude-plugin .claude/skills
claude plugin install audit-docs@alexjsully-skills
```

The installed skill runs as `/audit-docs:audit-docs`. Each plugin is versioned by the commit it was installed from, so any later commit to `main` counts as an update: `claude plugin marketplace update alexjsully-skills` fetches it, and `claude plugin update audit-docs@alexjsully-skills` installs it.

**Resolving the `#` references.** Some hosts resolve `#codebase`, `#changes`, and the rest automatically; the ones that do not need to be told what each stands for. `audit-pr` and `audit-quality` carry a **context resolution** table in both halves, mapping each reference to what it refers to and how to reach it without the host's help. `audit-docs` carries that table in the skill half and, in the prompt half, pairs each reference with its plain meaning where the reference is used, because that file is held to a length budget a table would not fit inside. Which references appear varies: all three use `#codebase` and `#changes`, `audit-docs` and `audit-pr` add `#activePullRequest`, `audit-quality` adds `#file:path`, and `audit-pr` alone adds `#issue_fetch`.

Neither form names a host's tools. A skill installs onto every agent the list above names, so it describes a capability ("your file-search and file-read tools") rather than a product's tool names, which would be wrong everywhere except where they were written.

### Other skills in the same repository

Two more are published from the same place and have no prompt half, because neither is an audit you run. Either installer takes them:

```bash
npx skills add AlexJSully/AlexJSully-Portfolio --skill typescript-code-and-test-standards
gh skill install AlexJSully/AlexJSully-Portfolio typescript-code-and-test-standards --allow-hidden-dirs

npx skills add AlexJSully/AlexJSully-Portfolio --skill create-pr-artifacts
gh skill install AlexJSully/AlexJSully-Portfolio create-pr-artifacts --allow-hidden-dirs
```

`typescript-code-and-test-standards` applies while you write rather than after, carrying the TypeScript and JavaScript rules a formatter and a linter cannot check: comment discipline, documentation on every exported symbol, tests shipping alongside logic changes, and a mocking policy whose default is not to mock. It reads the host project's own Prettier, ESLint, and test-runner configuration instead of imposing one, and covers `.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs`, `.mts`, and `.cts`. It pairs with `audit-quality` rather than overlapping it: one applies as the code is written, the other audits it once it exists.

`create-pr-artifacts` builds separate, interactive artifacts for the Artifacts tab of a GitHub pull request: visual diffs, a code tour, architecture and data flow diagrams to explore step by step, a list of what callers have to change, performance charts of what the change touches, and a demo video of the change. The agent writes one small data file, and bundled scripts take every screenshot and measurement. It publishes only when your request says so or after you agree to the files it shows you. Its `README.md` lists what it needs, which includes Node.js 22 or later and GitHub CLI.

Two further skills live in that directory carrying `metadata.internal`. What that hides depends on the installer: `npx skills` reads the key and offers five skills, while `gh skill` reads no visibility field at all and lists all seven, so `--all` there takes the other two as well. They drive this repository's own tooling and would do nothing in yours, though they carry the same MIT licence as the rest, so nothing arrives unlicensed.

## Keeping the two halves honest

Only relevant if you keep both. Since they are no longer identical, a diff cannot tell you whether they still agree, and the question splits in two.

```bash
make -f .claude/Makefile check-skills   # the mechanical rules, exits 0 when they hold
```

That decides what a machine can: the frontmatter against the [Agent Skills specification](https://agentskills.io/specification), a licence on every skill, every bundled path resolving, and each half naming nothing it will not ship with.

Whether both halves still aim at the same outcome is a judgement, so it goes to a subagent that reads both, inventories the hard rules in each, and classifies every difference as bundled depth, a host fallback, or a real divergence. The failure worth catching is a rule that exists in the skill and not the prompt, which is a silent downgrade for everyone holding the prompt, and which passes the mechanical check cleanly.

In this repository both run on demand rather than as part of the build, so the project still builds and lints with no agent tooling present.

## Whether a run applies changes

**The prompts do not decide this.** The mode you invoke them in does: an agent mode with edits enabled applies changes, a plan or ask mode does not, and a permission prompt may sit between. `audit-pr` produces a review and never edits. `audit-docs` edits documentation only, never behaviour. `audit-quality` reports, and applies changes only where the invoking mode allows it.

## Related resources

- [Copilot prompt files](https://code.visualstudio.com/docs/copilot/customization/prompt-files) for the `.prompt.md` frontmatter schema
- [Agent Skills specification](https://agentskills.io/specification) for the `SKILL.md` format
- [Workspace Wiki](https://marketplace.visualstudio.com/items?itemName=alexjsully.workspace-wiki), a VS Code extension that organizes Markdown files into a unified tree
