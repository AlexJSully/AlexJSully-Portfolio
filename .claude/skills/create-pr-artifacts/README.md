# create-pr-artifacts

Builds interactive artifacts for a GitHub pull request, so that reviewers can see and explore a change in the pull request's Artifacts tab. It works with any pull request in any repository you can read, and publishes only after you say yes.

## How it decides what to show

It reads the description, the commits, the issues that the pull request closes, and the diff. From these the agent first writes down what works differently, for whom, and in which situation. Every artifact then has to name which of these behaviours it shows, and a behaviour that none of them shows is reported. A small change is treated like a large one: what it does decides, not how many files it has.

## How it proves what it says

- **Every statement names its source**: lines of the code, words of the author, a recorded run, a search that finds nothing, or a page of documentation. Scripts look for each quote and each code name where it is said to be, and refuse one that is not there. On the page a source is a small number, as in a scientific paper. Hover over it, tab to it, or tap it to read the quoted words, and open it to see them on GitHub or in the documentation.
- **Every artifact is audited before you see it.** The agent has to compare each statement with its source, in a new session where your tool can start one. Where the project has enough text for it, among them are statements beside evidence that is not theirs. An agent that approves one has to do the whole audit again. A statement that fails is corrected or removed. The skill brings a small agent for this, which has only the tools that it needs.
- **Every page can be repeated.** It ends with "How this was made, and how to repeat it": what ran, how often, on which commits, which data is synthetic, what was checked and by whom, the commands to repeat it, and the list of sources. Each page is drawn only from a saved record, and the audit draws it again and requires the same bytes.
- **Results come only from running the project's code.** What a page shows as coming out of the project's code is from a run on both commits. The records that go in and the answers of stand-ins are written by the agent and labelled as synthetic.

## How it keeps data private

- **Data is always synthetic.** The agent learns the format from its specification and from the project, then writes new records that are valid for it. It never copies a record of a real person, patient, customer, or account, from any source. Synthetic data is labelled where it is shown.
- **The project's own code, tests, docs, and settings can be shown as they are.**
- **Scripts check for what can be about somebody real**: phone numbers, national identity, health, card, and bank account numbers, public network addresses, email addresses, and web addresses that nobody has named. They check all of these in the data before anything runs. In what a program prints and in the text of a page, they check the numbers and network addresses, and keep nothing when they find one. The agent then writes synthetic data in its place. Email addresses there are covered or replaced.
- **You decide what is published.** Nothing is published before you say yes to the list of finished files, also when your request already asked for it.

No script can prove that a name belongs to nobody, or certify that a page complies with a law such as HIPAA or the GDPR. Look at the data in each file before you agree to publish.

This is no guarantee. Scripts can prove that a quote is in the code, but not that a sentence draws the right conclusion from it. An AI model judges that, and it can be wrong. The page says so.

## How to read a page

- **Glossary**: a page that uses technical words has a glossary that you can search. Each word is explained in simple words, then with its technical definition, and with an example where a source holds one. "Read more" links the code or the documentation that the definition rests on. An idea that words alone do not carry, such as a file format or a queue, can have a drawing that you go through step by step.
- **What this is**: point at the type of the artifact in its top left corner, tab to it, or tap it. A box says what this type shows, how to read it, and why it was made for this change.
- **Diagrams**: drag to move one, and turn the mouse wheel to zoom at the pointer. On a touch screen, move it with one finger and zoom with two. The arrow keys move it, and `+`, `-`, and `0` zoom. "Fit" shows all of it. The size changes in small steps, and at once for a reader whose system asks for less motion. A page that is already scrolling when the pointer reaches a diagram goes on scrolling.
- **Sections**: each one closes and opens by its heading, and two buttons at the top do that for all. Every section is open at first. Parts inside one that you only look up, such as the list of sources, are closed.
- **Charts**: point at a mark, or tap it, for its exact value. On a chart over time, drag or use the arrow keys to go from one measured point to the next.
- **Labels**: each group of labels has one colour and one sign on the whole page, such as `✎` for synthetic data and `✓` or `✗` for what got better or worse. A label with a border and a pointer is a button, and the others only inform.
- **Contrast**: text has a contrast of at least 4.5 to 1, and the edges of controls and the lines and marks of diagrams and charts have at least 3 to 1. These are the limits of [WCAG 2.2, level AA](https://www.w3.org/TR/WCAG22/#contrast-minimum), in the light and the dark theme. A colour of the project that is too faint is made darker or lighter until it reaches them. Where that is not possible, the page has the standard colours. The pictures of the project keep their own colours.
- **Code**: the words of code have colours, which are found while the page is built. A language that the skill does not know stays plain.
- **Links**: an icon before each link shows where it leads. A link that leaves the repository of the pull request shows its full address and a warning before it opens. Icons are part of the page, and none is fetched from another site.

## What it makes

Each one is a separate artifact, made only when it applies to the pull request, unless you ask for it or rule it out.

- **Visual diff**: base and head screenshots at desktop and phone size, with a curtain to drag, side by side, or as an onion skin, and with pins on what changed. One page holds every state, each on a tab. The tabs are one row, which scrolls sideways when they do not all fit. Where more changed than the pins can mark, a line under them says so. When a step moves the whole view on one commit only, the page pins what else is different.
- **Code tour**: the risks to verify, a flow diagram, and ordered stops that link to the file and line. A stop is refused when its note names code that is neither in its lines nor in a source that the sentence names.
- **Architecture**: a page to learn the change from, offered for any change to code or settings. Diagrams show how the parts connect before and after, with a curtain to drag, side by side, or as an onion skin. One whose two pictures are the same is refused. Select a part to see what changes there, why, and where its code is, or follow one real action step by step while the page lights each arrow. Each box has the shape of what it is, such as a database, a function, a server, or a document, and a frame can surround the parts that belong together. When the change alters data, or how data is read or checked, the page also follows a few synthetic records through the project's code on both commits. Pick a record from the list, which marks the ones that the two commits treat differently, or press Next to walk through each one step by step. An arrow lights up, and a numbered token travels along it to a box that shows the data at that point: as it went in, only the lines that changed, or the reason that the code printed when it refused the record. Beside it stands what the code reads, such as a schema. A switch turns the diagrams into text, with one part for each record. No code stands in this section, and what happens to each record comes from the run, not from the agent. Fields that are added, removed, renamed, or of another type are listed in a table.
- **Contract**: what the people who use the project have to change, offered when the pull request alters something that others call, type, configure, or read, such as a function, an endpoint, an option, or a file format. It is refused when nobody has to change anything and nobody gets another result. It opens with whether the change is breaking. For each edit, or each result that differs, it shows who is affected, what to do in their own project, what callers have in their code and what goes there instead, and how they notice a change that they miss, which is that nothing warns them, the program fails, the build fails, or the result differs. One line of each opens the edit as code, what happens without it, and what comes out before and after, which is recorded by running a small caller program on both commits. Where nothing could run it, the page says so and why. What only a reviewer needs is closed inside it: both signatures, links to the definitions on both commits, and the places where the repository still has an old name. A search command finds which of these edits a caller's code needs. A script checks that every name and every replacement is in the code, and that a name that is gone is called safe only where the code still takes it.
- **Performance**: a card for each measurement with every figure now and before, how much it changed, and who took it, for the situation that the change is about. Below are a dot for every run, the way from the data through the code to the result, and the commands to repeat it. Time that passes only inside a game or a simulation is marked. One colour stands for better, one for worse, and grey for unclear or neither. A ring marks what was before and a full dot what is after, so that the two can be told apart without colour. It holds whichever of these apply:
    - What a command costs, in any language: time, processor time, peak memory, and the size of what it prints and writes.
    - Figures that a command counts itself, such as queries, calls to a service, rows, or cache hits.
    - How fast a server answers a request, and how much it sends.
    - What a page costs in the browser: paint, main-thread work, script memory, and network calls with the files that were added or removed, and where the change can affect them, its frame rate, its response to an action, and its layout shift. For a game or an animation, a line shows the frames and the memory over time, so that a stutter stands out.
    - The size of the built files, and what a page downloads.
- **Network calls**: every HTTP call that both commits make in the same situation, drawn by their order. It shows how many calls there are, which are open at the same time, how long the project's code pauses before it tries again, what is sent, and what comes out. The calls of both commits stand one above the other, or over each other with a curtain to drag or as an onion skin, where a call that both make shares one row. A call that does something specific carries a label: a retry after a failure, a call repeated without one, or a switch to another service. It never shows how long a call took, because that would say nothing about the real service. It is offered when the pull request alters calls to a service, or when the measured requests of the two commits differ. A cloud service or one of another company is played by a stand-in on your computer with synthetic answers, to which the project is led by its settings. A call to an address that is fixed in the code cannot be led to the stand-in. On macOS the limits stop it, and elsewhere it can reach the real service.
- **Bug fix**: the synthetic data that goes in, with the line marked that sets the fault off and the reason, then what went wrong beside what happens now, as output or as pictures of the page, followed by the lines that caused it, the lines that repair it, and the test that guards it. It is made only when a script saw the fault on the base commit and did not see it on the head commit.
- **Demo**: one short video of how to use what the change adds or alters, what it does, and what comes out. It shows the change and not the rest of the project: every scene is also played on the base commit, and one that looks the same there is refused. It opens the folder or archive that a command works on and points at the line that matters, before the command runs, and then shows what the project makes of it, before and after side by side where that helps. It types and runs the project's own commands, uses its pages with a pointer you can follow, and opens and uses the files they make, close enough to read. A command that reads a file made off camera is refused unless the video showed that file first. The video says under each title what is different, and names the data that is synthetic. A demo in which too little happens is refused. Where a tool needs an account or a service, a small script stands in for it off camera. A script that the agent wrote is refused in the video, and is listed below it so that you can repeat the demo. A tool that only an AI agent can run gets no demo.

The visual diff, the demo, and the measurement of a page compare both commits from the same start. For a map, a game, or another picture that a step cannot find a button in, the agent uses what the project already has for its tests, such as a seed, a saved game, or a function that places the camera, and names the things on screen that the steps are about. Each commit then finds those things for itself, so a drag starts on the same thing on both. A comparison is refused when the two views do not line up, or when a step would touch something else on the base commit. When a project has nothing to line them up with, the comparison is left out and the reason is given.

Pages are shown and measured in a desktop window, and a visual diff shows a phone as well. A phone is used instead when you ask for one, when the change is made for phones, or when the project is a mobile app. It is then used with a finger, which the video shows. If a change does not show on that screen but does on the other, `build` says so.

One slim bar stays in view while you scroll. It holds the buttons that switch a comparison, step through a diagram, or go to a stop of the code tour. Everything else scrolls with the page, and stepping through a diagram never moves it. The buttons of its steps and parts stand above the text about them, so they stay in place while the text changes.

Each artifact is about what the change is about, so none of them holds everything above. It takes the colours, corners, font, icon, and name of the project that it shows, from its running page, its style sheets, its theme files, or its web manifest. The groups of labels take the project's colours for success, warnings, and errors, and the ones closest to them in its palette. A group for which the project has no fitting colour gets a standard one, such as red for what is wrong and blue-green for what is right. In a repository of several projects, that is the one on screen, or the one that changes. A project without a design system gets GitHub's colours, and so does a change to several projects at once. Both follow your light or dark setting.

The agent writes the words and picks what to show. Scripts take every screenshot, measure every number, and draw every page, so nothing in an artifact is mocked up. What could not be shown is reported as skipped, with the reason.

Every figure on a page is measured from the project's own code. A time is given as the range that the runs support, such as "40% to 190% more", because one exact figure would differ on the next try. Counts and sizes are exact. A benchmark that prints a typed number or waits for a fixed time is refused, and so is a text that states a measured value. A script cannot prove that a benchmark is fair, so the page shows its source.

Every artifact also says at its end that it was made with AI, by this skill, with which model, tool and thinking effort, and from which pull request and commits. It works with any agent, so the agent states its own model name, and the scripts cannot confirm it.

## What you need

- Node.js 22 or later, with npm.
- [GitHub CLI](https://cli.github.com), signed in with `gh auth login`.
- GitHub's artifact extension: `gh extension install github/gh-pr-artifact`.
- Write access to the repository, to publish.
- Optional: ffmpeg on your path, for an MP4 demo. Without it the demo is a WebM video, which GitHub also plays.

The first run asks before it downloads a headless browser, which cannot open a window, its FFmpeg video encoder, and a package that colours code, into your cache folder. It asks again when a new version of the skill needs another version of them.

## Usage

Invoke `create-pr-artifacts` the way your agent invokes a skill, with a pull request number or URL. A number is looked up in the repository of the current folder. For example:

- `42`
- `https://github.com/owner/name/pull/42`
- `42 with a demo`, to ask for an artifact whatever changed
- `42, and put the demo in the description as well`, to have the video in both places
- `42 without performance`, to leave one out
- `42 only the code tour and the visual diff`, to leave out the rest
- `42 and add them to the pull request`, to go on to publishing, which still waits for your yes

Without such words, the changed files and the agent decide what to make.

Publishing adds the artifacts to the pull request's Artifacts tab, or a new version of those you published before under the same name. It creates no branch, commit, tag, release, or comment, and leaves the description as it is. The agent follows your own agent instructions, such as a `CLAUDE.md` or `AGENTS.md`, where they are stricter.

### Videos in the description

The demo goes to the Artifacts tab. It goes into the description as well only when you ask for the demo there, in words that name it. A video that this skill did not make never becomes an artifact, and goes into the description only when you ask for that. A script compares the file with the demos of the runs that are still on your computer, and refuses one under any name.

The video lands where you or your own rules say. Otherwise it goes into a section for a video or a demo, before a ticket reference at the end such as `Close #12`, or at the end. Before anything changes, you see which video it is, where it goes, and your own words that asked for it, and nothing happens without your yes. The rest of the description stays word for word. The upload uses `gh pr edit --attach`, which needs GitHub CLI 2.99.0 or later. Nothing else here writes to GitHub.

Run it again after each push, because GitHub shows the artifacts of the current head commit.

## What it does on your computer

- It reads the pull request, its commits, and the issues it closes, and downloads both commits from GitHub into a temporary folder, and never touches your checkout.
- It installs, builds, and starts the project there, without your tokens or home folder in its environment. **On macOS the project's code runs within limits**, which the system's `sandbox-exec` enforces. It cannot read your home folder except for the tools it needs, write outside the run, open a window, control another program, read the keychain, or reach a database or a browser's debugger on your computer. Only its install reaches the internet. **On Linux and Windows the skill has no such limits.** There, and when a command needs more than the limits allow, it stops and asks you first, and names what the code could then reach. For a pull request by someone else, or from someone else's fork, it always asks you first.
- It starts a project only with a command that serves a page, so a command-line tool is not run unless the agent picks one of its commands to time or to show.
- A demo runs the project's commands in the downloaded copy, without your sign-ins. Files that only the demo needs are added there while it runs, and commands that prepare its data run before the video starts.
- A demo of a Visual Studio Code extension uses the web version of the editor, which the extension's own test tool downloads.
- For the network calls, a bug fix, the outcomes of a contract, and the records of an architecture page, it runs a command, sends requests to the project's own server, or uses a page, three to five times on each commit, after one run that is not counted. Files that these need are added to the downloaded copies.
- It reads the pages of documentation that the texts quote, each once in a run, and keeps them in the folder of the run. It opens only pages of official documentation, and pages below an address that the project or a package it installs already names. A site gets the address of the page and nothing about you or the project, but like any site it sees your IP address.
- The browser of its scripts opens no window, has a new and empty profile, and reaches only your own computer, whose names include every address that ends in `.localhost`.
- The agent is told to reach GitHub only through GitHub CLI, never to open GitHub or a sign-in page in a browser, never to use a browser that you are signed in to, and never to control your desktop, your mouse, or your keyboard. It opens a visible window only for a project that cannot be recorded without one, and only after you agree.
- A command in the data that opens a window or a browser, changes Git or GitHub, or uses `sudo` or `ssh` is refused.
- It watches the memory of your computer. One build runs at a time, few pages are open at once, and both commits are installed one after the other when memory is short. When too little is left, the build stops its browser, servers, and installs, and says so. Processes that a crashed run left behind are stopped by the next one, or named where the system cannot tell them from others. This makes a build slower than running everything at once.
- A command that runs a script of `package.json` that deploys or publishes is refused, on either commit, and the output says so.
- Email addresses in a page's text and form fields are covered with dots. Tokens, keys, home folders, your account name, and your computer's name and network address are replaced in what a command prints. Tokens, keys, and email addresses are replaced in the code that a tour shows. The performance page names the project's environment variables without their values, and tells of your computer only its operating system and the versions of the tools and the browser that ran. Each file is checked for tokens, keys, email addresses, and personal paths before you see it. The words of an SVG picture that a demo makes are checked too. No script reads the text inside any other picture, a canvas, or a video, so look at those yourself.

### The hook

A text can tell an agent what not to do, and cannot stop it. So the plugin brings a hook, which Claude Code and GitHub Copilot in VS Code can run before each tool call. It decides nothing in a session until this skill runs there. From then on, until that session ends, it:

- refuses control of the desktop, attaching to a running browser, and any browser tool on an address that is not your own computer,
- has you asked before a browser tool opens a local page, before `publish` and `attach`, and before a command that changes Git or GitHub, names the folder that lists the guarded sessions, or lets the shell fill in the options of `publish`, `attach`, or `prepare`.

The hook needs Node.js on your path. It reads each tool call on your computer, and sends and keeps none of it. It judges a command by its text, so it cannot catch every way to write one. Installing the skill without the plugin, or in an agent that runs no plugin hooks, leaves the hook out, and then only the written rules and the scripts protect you.

### What stays

Runs stay in your system's temporary folder. The browser library, the code highlighter, and the packages of the projects stay in `create-pr-artifacts` inside your cache folder. The browser itself is in the folder that Playwright shares between projects, `ms-playwright` inside your cache folder (`%LOCALAPPDATA%` on Windows), so one that is already there is not downloaded again. You can delete both at any time. Set `CREATE_PR_ARTIFACTS_CACHE` to a folder to keep everything there. If `PLAYWRIGHT_BROWSERS_PATH` is set as well, that decides where the browser is.

A finished page contacts nobody. It holds no script file, no tracker, and no address that it loads something from, and it carries a rule that makes the browser block any connection. Its links do not tell the other site which page they were on.

## Limits

- Pull request artifacts are a GitHub preview feature, so GitHub can change them.
- Node.js projects and static sites are recognized. For any other project, the agent takes the commands from the project's documentation.
- Speed is measured on your computer, so it compares two commits and does not predict what a visitor sees. A difference is stated only when every run of one commit beats every run of the other.
- Processor time and peak memory come from `/usr/bin/time`, which macOS has and some Linux systems need installed. They are not measured on Windows.
- A page's calls to outside hosts are counted, but the browser answers none of them.
- Only calls over HTTP are recorded, not those of a database driver or a message queue. A project whose address of a service cannot be set from outside needs a small program that passes it on.
- The memory of a running server and of a graphics card is not measured on any system.
- It has been run on macOS. It is written for Linux and Windows too, but has not been tested there.

## Third-party software

The skill uses the six things below that others made. Every artifact names them too, with their versions, and says which of them it used.

| Name                                                                                                                                                  | Version                      | Licence                 | What it does                                                     | How it arrives         | What it can reach                                                                                                                          |
| ----------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- | ----------------------- | ---------------------------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| [highlight.js](https://github.com/highlightjs/highlight.js/tree/11.12.0)                                                                              | 11.12.0                      | BSD-3-Clause            | Finds the words to colour in code, while a page is built         | npm, on `setup`        | The code to colour. It runs without the environment, other programs, or the right to write, and on Node.js 25 or later without the network |
| [playwright-core](https://github.com/microsoft/playwright/tree/v1.66.0)                                                                               | 1.66.0                       | Apache-2.0              | Drives the headless browser                                      | npm, on `setup`        | Playwright's servers, to download the browser on `setup`, and the browser on this computer after that                                      |
| [Chromium headless shell](https://www.chromium.org/Home/)                                                                                             | 160.0.8195.19                | BSD-3-Clause and others | Shows, measures and records pages                                | Playwright, on `setup` | Only addresses of this computer                                                                                                            |
| [FFmpeg](https://ffmpeg.org/)                                                                                                                         | 7.0.1, Playwright build 1013 | LGPL-2.1-or-later       | Records the video of a demo                                      | Playwright, on `setup` | Files and pipes. This build has no network access                                                                                          |
| [Octicons](https://github.com/primer/octicons/tree/35b70b19ae02abf88ae6d91af1e523ac44b9d9eb)                                                          | 19.43.0                      | MIT                     | Is GitHub's mark beside links to GitHub                          | Bundled, one icon      | Nothing. It is a drawing                                                                                                                   |
| [Visual diff report](https://github.com/github/pr-artifacts-getting-started/tree/32946a71ef72d44ec2f64b27ee2196c714b97137/recipes/visual-diff-report) | 32946a7                      | MIT                     | Is what the curtain, split and onion skin views are adapted from | Bundled, adapted       | Nothing outside the page                                                                                                                   |

Each version was scanned before it shipped:

- **highlight.js**, 2026-12-29: no known vulnerability, no install script, no network call, and a verified signature and build record.
- **playwright-core**, 2026-12-29: no known vulnerability, no install script, no usage tracking, and a verified signature and build record.
- **Chromium headless shell**, 2026-12-29: a stable build of 9 December 2026. Its code was not read, and later builds have fixes that it lacks.
- **FFmpeg**, 2026-12-29: built with only the formats that recording needs. Its code was not read, and later versions have fixes that it lacks.
- **Octicons**, 2026-12-29: no known vulnerability, and the same file as in its source.
- **Visual diff report**, 2026-12-29: adapted by hand and read in full. It contacts nothing.

- **The scan never runs on your computer.** Each version is fixed. `setup` installs an npm package only when its checksum matches the one that was scanned, and runs no install script of a package. The scanned version of Playwright decides which builds of Chromium and FFmpeg it downloads. A check of the skill fails when a version changes without a new scan.
- **A scan lowers a risk and does not rule it out.** A problem that is found later reaches you as a new version of the skill.
- **The code highlighter reads untrusted code**, so it runs in a separate process that can read only its input and its own files. It is stopped after ten seconds. The file that it was reading then has no colours, and it starts again for the others, up to three times in all.
- An MP4 demo is converted by the ffmpeg on your path, if you have one. That is your own copy, and it is not part of this list.
- The packages of the pull request's project are not part of this list either, because the skill does not choose them.

## Licence

MIT. The full text is in `LICENSE.txt`. The comparison viewer adapts GitHub's own recipe, which is also MIT. Its licence and source are in `scripts/vendor/visual-diff-report`, and those of the icon are in `scripts/vendor/octicons`.
