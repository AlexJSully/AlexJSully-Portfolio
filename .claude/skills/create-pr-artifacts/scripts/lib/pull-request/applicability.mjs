// Decides which artifacts could apply to a pull request, from its files, its application, and what the user said.

/** A pull request without code or settings, such as one of documentation, gets a code tour above either limit. */
const TOUR_FILES = 5;
const TOUR_LINES = 200;

/** The most files that a reason names. */
const MOST_NAMED = 3;

/**
 * What each kind of file is, tried in order. A path that matches nothing is `other`.
 *
 * @type {[string, RegExp][]}
 */
const KINDS = [
	[
		'lockfile',
		/(?:^|\/)(?:package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|deno\.lock|composer\.lock|Gemfile\.lock|poetry\.lock|uv\.lock|Pipfile\.lock|Cargo\.lock|go\.sum|packages\.lock\.json|gradle\.lockfile|Podfile\.lock|pubspec\.lock|mix\.lock|flake\.lock)$/,
	],
	[
		'generated',
		/(?:^|\/)(?:node_modules|vendor|third_party|dist|__snapshots__|__generated__)\/|\.(?:min\.(?:js|css)|map|snap|pb\.go|g\.dart)$|[._-]generated\.|_pb2\.py$/,
	],
	[
		'test',
		/(?:^|\/)(?:tests?|__tests__|e2e|cypress|spec|fixtures|__fixtures__|testdata|__mocks__)\/|[._-](?:test|spec|cy|stories)\.|_test\.\w+$|(?:^|\/)test_[^/]+\.py$|[a-z\d]Tests?\.(?:cs|fs|java|kts?|scala|groovy|swift|php)$|Tests\//,
	],
	[
		'docs',
		/\.(?:md|mdx|rst|adoc)$|(?<!(?:^|\/)(?:(?:requirements|constraints)[^/]*|requirements\/[^/]+|CMakeLists))\.txt$|(?:^|\/)(?:LICENSE|CHANGELOG)(?:-\w+)?$/i,
	],
	['tooling', /(?:^|\/)\.[^/]+/],
	[
		'ui',
		/\.(?:tsx|jsx|vue|svelte|astro|html?|css|scss|sass|less|styl|hbs|ejs|erb|twig|liquid|cshtml|razor)$|\.blade\.php$/,
	],
	['asset', /\.(?:png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|otf|mp4|webm)$/i],
	[
		'infrastructure',
		/(?:^|\/)(?:Dockerfile|docker-compose[^/]*|compose\.ya?ml)$|\.(?:tf|bicep)$|(?:^|\/)(?:k8s|helm|terraform)\//,
	],
	[
		'manifest',
		/(?:^|\/)(?:package\.json|(?:requirements|constraints)[^/]*\.txt|requirements\/[^/]+\.txt|CMakeLists\.txt|pyproject\.toml|Cargo\.toml|go\.mod|pom\.xml|build\.gradle(?:\.kts)?|Gemfile|composer\.json)$/,
	],
	[
		'source',
		/\.(?:[cm]?[jt]s|py|rb|go|rs|java|kts?|swift|php|cs|fs|c|h|cc|cpp|hpp|m|mm|scala|ex|exs|clj|dart|lua|r|jl|sh|bash|zsh|ps1|sql|graphql|proto)$|(?:^|\/)(?:bin|scripts)\/(?!Makefile$)[^/.]+$/i,
	],
	['config', /\.(?:json|ya?ml|toml|ini|cfg|conf|properties|xml)$/],
];

/** How a file that says how a project is built can be named. */
const BUILD_FILE =
	/(?:^|\/)(?:(?:vite|webpack|rollup|rolldown|esbuild|rspack|rsbuild|parcel|turbo|next|nuxt|astro|svelte|angular|babel|metro|gulpfile|Gruntfile|tsup|craco)(?:\.[\w-]+)*\.(?:[cm]?[jt]s|json)|Makefile|CMakeLists\.txt|meson\.build|BUILD(?:\.bazel)?|WORKSPACE|build\.gradle(?:\.kts)?|pom\.xml|setup\.py|build\.rs|build\.sbt|Rakefile|\w+\.(?:csproj|fsproj|sln))$/;

/** From how many changed code files on a change is large enough to alter how the parts fit together. */
const MANY_FILES = 15;

/** Artifacts that cannot be made without running the pull request's code. */
export const NEEDS_CODE = ['visual-diff', 'performance', 'network', 'bug-fix', 'demo'];

/** Artifacts that run it only where their form says how: to follow records, and to record what the code of a caller gives. */
const RUNS_WHEN = {
	architecture: ({ data }) => Boolean(data?.recorded),
	contract: ({ entries }) => Array.isArray(entries) && entries.some((entry) => entry?.outcome?.unchanged),
};

/** Artifacts that can run it. */
export const CAN_RUN_CODE = [...NEEDS_CODE, ...Object.keys(RUNS_WHEN)];

/**
 * Returns whether an artifact runs the pull request's code as its form is filled in.
 *
 * @param {string} name The artifact.
 * @param {any} form Its form, or a reason to skip it.
 * @returns {boolean} Whether it does.
 */
export function runsCode(name, form) {
	return Boolean(form) && !form.skip && (NEEDS_CODE.includes(name) || (RUNS_WHEN[name]?.(form) ?? false));
}

/**
 * Returns whether an artifact opens a page of the application as its form is filled in.
 *
 * @param {string} name The artifact.
 * @param {any} form Its form, or a reason to skip it.
 * @returns {boolean} Whether it does.
 */
export function opensPage(name, form) {
	if (!form || form.skip) {
		return false;
	}

	switch (name) {
		case 'visual-diff':
			return true;
		case 'performance':
			return Boolean(form.page || !form.timing?.length);
		case 'network':
		case 'bug-fix':
			return form.cases.some(({ page }) => page);
		case 'demo':
			return form.scenes.some(({ kind }) => kind === 'ui');
		default:
			return false;
	}
}

/** Kinds a person does not review line by line. */
export const NOT_REVIEWED = ['lockfile', 'generated', 'asset'];

/** Kinds that hold neither code nor settings. A change to any other can alter how the project works, however small it is. */
const NO_LOGIC = [...NOT_REVIEWED, 'test', 'docs', 'tooling'];

/**
 * Returns what kind of file a path is.
 *
 * @param {string} path Path in the repository.
 * @returns {string} One of the names in {@link KINDS}, or `other`.
 */
export function kindOf(path) {
	return KINDS.find(([, pattern]) => pattern.test(path))?.[0] ?? 'other';
}

/**
 * Returns what kind of file a path is once the folders that start with a dot count as any other, because such a folder can
 * hold a tool, a hook, an action, a workflow or a skill.
 */
const kindInside = (path) => kindOf(path.replace(/(^|\/)\.(?=[^/]+\/)/g, '$1'));

/** Returns whether a file holds something that a person can use, run or see. */
const isUsable = (path) => ['source', 'ui', 'infrastructure'].includes(kindInside(path));

/** Returns the names that the lines of one sign begin with in the patch of a manifest, without versions. */
const namesIn = (patch, sign) =>
	new Set(
		patch
			.split('\n')
			.filter((line) => line.startsWith(sign) && !line.startsWith(sign.repeat(3)))
			.flatMap((line) => /[@\p{L}][\w@./-]*/u.exec(line.slice(1))?.[0] ?? []),
	);

/** Returns whether a manifest names something that it did not before, or no longer does, so more than a version changes. */
function changesPackages({ patch = '' }) {
	const [added, removed] = ['+', '-'].map((sign) => namesIn(patch, sign));

	return added.symmetricDifference(removed).size > 0;
}

/**
 * Says why a change can hardly leave the architecture as it was, so that a reason to leave that artifact out has to be proved.
 *
 * @param {import('./github.mjs').ChangedFile[]} files The changed files.
 * @returns {string | null} The reason, or `null` for a change that is not of that kind.
 */
export function describeRebuild(files) {
	const built = files.filter(({ path, status }) => BUILD_FILE.test(path) && ['added', 'removed'].includes(status));
	const packages = files.filter((file) => kindOf(file.path) === 'manifest' && changesPackages(file));
	const written = files.filter(({ path }) => ['source', 'ui'].includes(kindOf(path)));

	if (built.length > 0) {
		return `the way the project is built changes in ${nameSome(built)}`;
	}

	if (packages.length > 0) {
		return `${nameSome(packages)} names other packages or scripts than before`;
	}

	return written.length >= MANY_FILES ? `${written.length} code files change` : null;
}

/**
 * Whether one artifact could apply, and why.
 *
 * @typedef {{ applies: boolean, reason: string, asked?: boolean, ruledOut?: boolean }} Verdict
 */

/**
 * Decides which artifacts could apply. A `true` means the change can have that effect, not that it
 * does: whoever fills in the data may still skip one with a reason.
 *
 * @param {import('./github.mjs').ChangedFile[]} files The changed files.
 * @param {{ app: object | null, isMobile?: boolean, choice?: import('./choice.mjs').Choice }} context The application found in the
 *     repository, whether it is one for phones, and what the user said, which goes before what the files say.
 * @returns {Record<string, Verdict>} One verdict per artifact.
 */
export function assess(files, { app, isMobile = false, choice = { asked: [], ruledOut: [] } }) {
	return Object.fromEntries(
		Object.entries(assessFiles(files, app, isMobile)).map(([name, found]) => {
			if (choice.ruledOut.includes(name)) {
				return [name, { applies: false, reason: 'the user ruled it out', ruledOut: true }];
			}

			return [
				name,
				choice.asked.includes(name)
					? { applies: true, reason: `the user asked for it; ${found.reason}`, asked: true }
					: found,
			];
		}),
	);
}

/** The artifacts that only the reader of the diff can call for, with the field of `change` that does, and why not. */
const ON_REQUEST = {
	contract: { field: 'publicChanges', without: 'nothing that others call, set or read changes' },
	network: { field: 'calls', without: 'no call to a service changes' },
	'bug-fix': { field: 'fixes', without: 'the change repairs no fault' },
};

/**
 * Takes back the offer of each artifact that the reader of the diff has to call for and does not.
 *
 * @param {Record<string, Verdict>} verdicts What the files say.
 * @param {{ publicChanges?: string[], calls?: string[], fixes?: string } | null} [change] The change, as the
 *     data file describes it.
 * @param {string[]} [measuredCalls] The requests that a measurement found to differ, which call for `network` by themselves.
 * @returns {Record<string, Verdict>} The verdicts.
 */
export function settle(verdicts, change, measuredCalls = []) {
	return Object.fromEntries(
		Object.entries(verdicts).map(([name, found]) => {
			const { field, without } = ON_REQUEST[name] ?? {};

			if (name === 'network' && measuredCalls.length > 0 && !found.ruledOut && !found.asked) {
				return [name, verdict(true, 'the measurement of the page found other requests after the change')];
			}

			const isUncalled = field && found.applies && !found.asked && !change?.[field]?.length;

			return [name, isUncalled ? verdict(false, without) : found];
		}),
	);
}

/** Says of an artifact that only the reader of the diff can call for what calls for it. */
function onRequest(name, logic) {
	return verdict(
		logic.length > 0,
		logic.length > 0
			? `only when \`${ON_REQUEST[name].field}\` in \`change\` names something`
			: 'no code or settings change',
	);
}

/** Decides from the changed files and the application, before what the user said. */
function assessFiles(files, app, isMobile) {
	const changed = files.map((file) => ({ ...file, kind: kindOf(file.path) }));
	const of = (...kinds) => changed.filter(({ kind }) => kinds.includes(kind));
	const reviewed = changed.filter(({ kind }) => !NOT_REVIEWED.includes(kind));
	const lines = reviewed.reduce((sum, file) => sum + file.additions + file.deletions, 0);
	const logic = files.filter(({ path }) => !NO_LOGIC.includes(kindInside(path)));
	const usable = files.filter(({ path }) => isUsable(path));
	const added = usable.filter(({ status }) => status === 'added').length;
	const visual = of('ui', 'asset');
	const weighed = of('source', 'ui', 'asset', 'manifest', 'lockfile');
	const isServed = app && (!isMobile || app.start || app.kind === 'static');
	const noApp = isMobile
		? 'the application is a mobile app, and nothing was found that opens it in a browser'
		: 'no web application or static page was found to run';

	return {
		'code-tour':
			logic.length > 0
				? verdict(true, worksDifferently(logic))
				: verdict(
						reviewed.length > TOUR_FILES || lines > TOUR_LINES,
						`no code or settings change, and there are ${reviewed.length} files with ${lines} changed lines to read`,
					),
		architecture: verdict(
			logic.length > 0,
			logic.length > 0 ? worksDifferently(logic) : 'no code or settings change',
		),
		contract: onRequest('contract', logic),
		'visual-diff': isServed
			? verdict(
					visual.length > 0 || (of('manifest').length > 0 && Boolean(app.start)),
					visual.length > 0
						? `${visual.length} interface files changed`
						: `no interface file changed${app.start ? ', though a dependency can change how a page looks' : ''}`,
				)
			: verdict(false, noApp),
		performance: app
			? verdict(
					weighed.length > 0,
					`${weighed.length} files that can reach the built output changed${weighed.length > 0 ? `: ${nameSome(weighed)}` : ''}`,
				)
			: verdict(
					of('source').length > 0,
					`${of('source').length} source files changed, and with no page to load, a command shows their speed and memory`,
				),
		network: onRequest('network', logic),
		'bug-fix': onRequest('bug-fix', logic),
		demo: verdict(
			usable.length > 0,
			added > 0
				? `adds ${added} code files, so it may bring something new to use: show it`
				: `${usable.length} code files changed`,
		),
	};
}

/** Says where a change can alter how the project works. It gives no count, because one line can alter all of it. */
function worksDifferently(files) {
	return `code or settings change in ${nameSome(files)}; the diff decides whether a part, the data or a rule does`;
}

/** Names the first files of a list. */
function nameSome(files) {
	const names = files.slice(0, MOST_NAMED).map(({ path }) => path);

	return `${names.join(', ')}${files.length > names.length ? ` and ${files.length - names.length} more` : ''}`;
}

/** Pairs a decision with its reason. */
function verdict(applies, reason) {
	return { applies, reason };
}
