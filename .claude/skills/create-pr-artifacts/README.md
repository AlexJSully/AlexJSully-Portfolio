# create-pr-artifacts

Builds interactive artifacts for a GitHub pull request, so that reviewers can see and explore a change in the pull request's Artifacts tab. It works with any pull request in any repository you can read, and publishes only after you say yes.

## How it decides what to show

It reads the description, the commits, the issues that the pull request closes, and the diff. From these the agent first writes down what works differently, for whom, and in which situation. Every artifact then has to name which of these behaviours it shows, and a behaviour that none of them shows is reported. A small change is treated like a large one: what it does decides, not how many files it has.

## What it makes

Each one is a separate artifact, made only when it applies to the pull request, unless you ask for it or rule it out.

- **Visual diff**: base and head screenshots of up to three states on one page, at desktop and phone size, with a curtain to drag, a split view, an onion skin, and pins on what changed. When a step moves the whole view on one commit only, the page opens in the split view and pins what else is different.
- **Code tour**: the risks to verify, a flow diagram, and ordered stops that link to the file and line. A stop whose note names code that its lines do not hold is refused.
- **Architecture**: a page to learn the change from, offered for any change to code or settings. Diagrams show how the parts connect before and after, in the same viewer as the screenshots. Select a part to see what changes there, why, and where its code is, or follow one real action step by step while the page lights each arrow. Each box has the shape of what it is, such as a database, a function, a server, or a document, and a frame can surround the parts that belong together. Words a reader may not know are explained. When the change alters data, or how data is read, a second diagram follows one made-up example through the code and marks each line of it that differs. It follows the steps of the first diagram that concern this data, and shows the whole flow at the others. Where data passes through from a start to an end, both are marked, and a strip shows what goes in and what comes out. Fields that are added, removed, renamed, or of another type are listed in a table. Where it can be recorded, a few made-up records then go through the same places on both commits. A lane for each record shows where it is altered, refused, or left out, and a table says what happened to those that the two commits treat differently.
- **Contract**: what the people who use the project have to change, offered when the pull request alters something that others call, type, configure, or read, such as a function, an endpoint, an option, or a file format. It opens with a map from what callers have in their code to what goes there instead, and says how they notice a change that they miss: nothing warns them, the program fails, the build fails, or the result differs. A search command finds which of these their code uses. Below the map, each change is one edit, shown as code before and after. One switch turns every edit to the definitions on both commits, with links to the code and the places where the repository still has an old name. A script checks that every name and every replacement is in the code, and that a name that is gone is not called safe.
- **Performance**: a card for each measurement with every figure now and before, how much it changed, and who took it, for the situation that the change is about. Below are a dot for every run, the way from the data through the code to the result, and the commands to repeat it. Time that passes only inside a game or a simulation is marked. Green is better, orange is up to 10% worse, red is worse by more, and grey is unclear or neither. It holds whichever of these apply:
    - What a command costs, in any language: time, processor time, peak memory, and the size of what it prints and writes.
    - Figures that a command counts itself, such as queries, calls to a service, rows, or cache hits.
    - How fast a server answers a request, and how much it sends.
    - What a page costs in the browser: paint, main-thread work, script memory, and network calls, and where the change can affect them, its frame rate, its response to an action, and its layout shift. For a game or an animation, a line shows the frames and the memory over time, so that a stutter stands out.
    - The size of the built files, and what a page downloads.
- **Network calls**: every HTTP call that both commits make in the same situation, drawn by their order. It shows how many calls there are, which are open at the same time, how long the project's code pauses before it tries again, what is sent, and what comes out. It never shows how long a call took, because that would say nothing about the real service. It is offered when the pull request alters calls to a service. A cloud service or one of another company is played by a stand-in on your computer with made-up answers, to which the project is led by its settings. A call to an address that is fixed in the code can still reach the real service.
- **Bug fix**: what went wrong beside what happens now, as output or as pictures of the page, followed by the lines that caused it, the lines that repair it, and the test that guards it. It is made only when a script saw the fault on the base commit and did not see it on the head commit.
- **Demo**: one short video of how to use what the change adds or alters, what it does, and what comes out. It shows the change and not the rest of the project: every scene is also played on the base commit, and one that looks the same there is refused. It opens the folder or archive that a command works on and points at the line that matters, before the command runs, and then shows what the project makes of it, before and after side by side where that helps. It types and runs the project's own commands, uses its pages with a pointer you can follow, and opens and uses the files they make, close enough to read. A command that reads something which the video never showed is refused. The video says under each title what is different, and names the data that is made up. A demo in which too little happens is refused. Where a tool needs an account or a service, a small script stands in for it off camera. A script that the agent wrote is refused in the video, and is listed below it so that you can repeat the demo. A tool that only an AI agent can run gets no demo.

The visual diff, the demo, and the measurement of a page compare both commits from the same start. For a map, a game, or another picture that a step cannot find a button in, the agent uses what the project already has for its tests, such as a seed, a saved game, or a function that places the camera, and names the things on screen that the steps are about. Each commit then finds those things for itself, so a drag starts on the same thing on both. A comparison is refused when the two views do not line up, or when a step would touch something else on the base commit. When a project has nothing to line them up with, the comparison is left out and the reason is given.

Pages are shown and measured in a desktop window. A phone is used instead when you ask for one, when the change is made for phones, or when the project is a mobile app. It is then used with a finger, which the video shows. If a change does not show on that screen but does on the other, `build` says so.

One slim bar stays in view while you scroll. It holds the buttons that switch a comparison, step through a diagram, go to a stop of the code tour, or turn the contract to its definitions. Everything else scrolls with the page, and stepping through a diagram never moves it.

Each artifact is about what the change is about, so none of them holds everything above. It takes the colours, corners, font, icon, and name of the project that it shows, from its running page, its style sheets, or its web manifest. In a repository of several projects, that is the one on screen, or the one that changes. A project without a design system gets GitHub's colours, and so does a change to several projects at once. Both follow your light or dark setting.

The agent writes the words and picks what to show. Scripts take every screenshot, measure every number, and draw every page, so nothing in an artifact is mocked up. What could not be shown is reported as skipped, with the reason.

Every figure on a page is measured from the project's own code. A benchmark that prints a typed number or waits for a fixed time is refused, and so is a text that states a measured value. Data that is made up to show what happens to it, such as the answers of a service, is marked "Made-up data" where it is shown. A script cannot prove that a benchmark is fair, so the page shows its source.

Every artifact ends with a note that says it was made with AI, by this skill, with which model, tool and thinking effort, and from which pull request and commits. It works with any agent, so the agent states its own model name, and the scripts cannot confirm it.

## What you need

- Node.js 22 or later, with npm.
- [GitHub CLI](https://cli.github.com), signed in with `gh auth login`.
- GitHub's artifact extension: `gh extension install github/gh-pr-artifact`.
- Write access to the repository, to publish.
- Optional: ffmpeg on your path, for an MP4 demo. Without it the demo is a WebM video, which GitHub also plays.

The first run asks before it downloads a headless browser, which cannot open a window, into your cache folder.

## Usage

Invoke `create-pr-artifacts` the way your agent invokes a skill, with a pull request number or URL. A number is looked up in the repository of the current folder. For example:

- `42`
- `https://github.com/owner/name/pull/42`
- `42 with a demo`, to ask for an artifact whatever changed
- `42 without performance`, to leave one out
- `42 only the code tour and the visual diff`, to leave out the rest

Without such words, the changed files and the agent decide.

Run it again after each push, because GitHub shows the artifacts of the current head commit.

## What it does on your computer

- It reads the pull request, its commits, and the issues it closes, and downloads both commits from GitHub into a temporary folder, and never touches your checkout.
- It installs, builds, and starts the project there, without your tokens or home folder in its environment. This is not a sandbox: the project's code runs as you, so it can read your files, your saved credentials, and the environment variables of programs you are running, and it can use the network. For a pull request by someone else, or from someone else's fork, it asks you first.
- It starts a project only with a command that serves a page, so a command-line tool is not run unless the agent picks one of its commands to time or to show.
- A demo runs the project's commands in the downloaded copy, without your sign-ins. Files that only the demo needs are added there while it runs, and commands that prepare its data run before the video starts.
- A demo of a Visual Studio Code extension uses the web version of the editor, which the extension's own test tool downloads.
- For the network calls, a bug fix, and the records of an architecture page, it runs a command, sends requests to the project's own server, or uses a page, at least three times on each commit. Files that these need are added to the downloaded copies.
- The browser it uses reaches only your own computer, whose names include every address that ends in `.localhost`. The project's own server can still reach the network.
- It watches the memory of your computer. One build runs at a time, few pages are open at once, and both commits are installed one after the other when memory is short. When too little is left, the build stops its browser, servers, and installs, and says so. Processes that a crashed run left behind are stopped by the next one. This makes a build slower than running everything at once.
- A command that runs a script of `package.json` that deploys or publishes is refused, on either commit, and the output says so.
- Email addresses in a page's text and form fields are covered with dots. Tokens, keys, home folders, your account name, and your computer's name and network address are replaced in what a command prints. Tokens, keys, and email addresses are replaced in the code that a tour shows. The performance page names the project's environment variables without their values. Each file is checked for tokens, keys, email addresses, and personal paths before you see it. No script reads the text inside a picture, a canvas, or a video, so look at those before you agree to publish.

Runs stay in your system's temporary folder. The browser library and packages stay in `create-pr-artifacts` inside your cache folder. The browser itself is in the folder that Playwright shares between projects, `ms-playwright` inside your cache folder (`%LOCALAPPDATA%` on Windows), so one that is already there is not downloaded again. You can delete both at any time. Set `CREATE_PR_ARTIFACTS_CACHE` to a folder to keep everything there.

## Limits

- Pull request artifacts are a GitHub preview feature, so GitHub can change them.
- Node.js projects and static sites are recognized. For any other project, the agent takes the commands from the project's documentation.
- Speed is measured on your computer, so it compares two commits and does not predict what a visitor sees. A difference is stated only when every run of one commit beats every run of the other.
- Processor time and peak memory come from `/usr/bin/time`, which macOS has and some Linux systems need installed. They are not measured on Windows.
- A page's calls to outside hosts are counted, but the browser answers none of them.
- Only calls over HTTP are recorded, not those of a database driver or a message queue. A project whose address of a service cannot be set from outside needs a small program that passes it on.
- The memory of a running server and of a graphics card is not measured on any system.
- It has been run on macOS. It is written for Linux and Windows too, but has not been tested there.

## Licence

MIT. The full text is in `LICENSE.txt`. The comparison viewer adapts GitHub's own recipe, which is also MIT. Its licence and source are in `scripts/vendor/visual-diff-report`.
