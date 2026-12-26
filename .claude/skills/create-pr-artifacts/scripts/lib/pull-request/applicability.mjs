// Decides which artifacts could apply to a pull request, from its files, its application, and what the user said.

/** A code tour is made above either limit, counting only files a person reviews. */
const TOUR_FILES = 5;
const TOUR_LINES = 200;

/** An architecture comparison is offered when imports change in at least this many source files. */
const REWIRED_FILES = 3;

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
	['docs', /\.(?:md|mdx|rst|adoc|txt)$|(?:^|\/)(?:LICENSE|CHANGELOG)(?:-\w+)?$/i],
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
		/(?:^|\/)(?:package\.json|requirements\.txt|pyproject\.toml|Cargo\.toml|go\.mod|pom\.xml|build\.gradle(?:\.kts)?|Gemfile|composer\.json)$/,
	],
	[
		'source',
		/\.(?:[cm]?[jt]s|py|rb|go|rs|java|kts?|swift|php|cs|fs|c|h|cc|cpp|hpp|m|mm|scala|ex|exs|clj|dart|lua|r|jl|sh|bash|zsh|ps1|sql|graphql|proto)$|(?:^|\/)(?:bin|scripts)\/(?!Makefile$)[^/.]+$/i,
	],
	['config', /\.(?:json|ya?ml|toml|ini|cfg|conf|properties|xml)$/],
];

/** Artifacts that run the pull request's code. */
export const NEEDS_CODE = ['visual-diff', 'performance', 'demo'];

/** Kinds a person does not review line by line. */
export const NOT_REVIEWED = ['lockfile', 'generated', 'asset'];

/** An added or removed line that connects one module to another. */
const IMPORT_LINE =
	/^[+-]\s*(?:import\b|from\s+\S+\s+import\b|export\s+.*\bfrom\b|use\s+[\w:]+|#include\b|using\s+\w|require\b|.*\brequire\()/m;

/** A file that says what data holds: a schema, a model, a migration, or a message format. */
const DATA_FILE =
	/\.(?:sql|proto|graphqls?|gql|avsc|prisma|xsd|thrift)$|(?:^|\/)(?:migrations?|migrate|schemas?|models?|entities|dtos?)\/|(?:^|[._/-])(?:schema|model|migration|dto|entity|entities|models)\.\w+$/i;

/** An added or removed line that sends, stores, reads, parses or serializes data. */
const DATA_LINE =
	/^[+-].*(?:\b(?:fetch|axios(?:\.\w+)?|requests\.\w+|urlopen|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\s*\(|\bhttp\.(?:get|post|put|patch|delete|request|NewRequest)\s*\(|\.(?:query|execute|insert\w*|upsert|save|publish|enqueue|produce|putItem|send_?message|send)\s*\(|\b(?:localStorage|sessionStorage|indexedDB)\b|\bJSON\.(?:parse|stringify)\s*\(|\bjson\.(?:loads?|dumps?|Unmarshal|Marshal|NewDecoder|NewEncoder)\s*\(|\b(?:de)?seriali[sz]e\w*\s*(?:<[^()]*>)?\s*\()/im;

/** An added or removed line with a query in SQL, which is told from words such as "select" and "from" by its capitals. */
const SQL_LINE = /^[+-].*\b(?:INSERT\s+INTO|DELETE\s+FROM|SELECT\b.+\bFROM|UPDATE\b.+\bSET)\b/m;

/** Kinds in which data that is mentioned is not data that the project moves. */
const NOT_DATA = ['lockfile', 'generated', 'test', 'docs', 'tooling'];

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
 * Returns whether a file holds something that a person can use, run or see. A folder that starts with a dot can hold a
 * tool, such as a hook, an action or a skill, so its code counts as well.
 */
function isUsable(path) {
	const shown = path.replace(/(^|\/)\.(?=[^/]+\/)/g, '$1');

	return ['source', 'ui', 'infrastructure'].includes(kindOf(shown));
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
 * @param {{ app: object | null, choice?: import('./choice.mjs').Choice }} context The application found in the
 *     repository, and what the user said, which goes before what the files say.
 * @returns {Record<string, Verdict>} One verdict per artifact.
 */
export function assess(files, { app, choice = { asked: [], ruledOut: [] } }) {
	return Object.fromEntries(
		Object.entries(assessFiles(files, app)).map(([name, found]) => {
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

/** Decides from the changed files and the application, before what the user said. */
function assessFiles(files, app) {
	const changed = files.map((file) => ({ ...file, kind: kindOf(file.path) }));
	const of = (...kinds) => changed.filter(({ kind }) => kinds.includes(kind));
	const reviewed = changed.filter(({ kind }) => !NOT_REVIEWED.includes(kind));
	const lines = reviewed.reduce((sum, file) => sum + file.additions + file.deletions, 0);
	const code = of('source', 'ui', 'infrastructure');
	const usable = files.filter(({ path }) => isUsable(path));
	const added = usable.filter(({ status }) => status === 'added').length;
	const moved = code.filter(({ status }) => status !== 'modified');
	const rewired = code.filter(({ patch }) => IMPORT_LINE.test(patch));
	const movesData = ({ patch }) => DATA_LINE.test(patch) || SQL_LINE.test(patch);
	const data = changed.filter(
		(file) =>
			!NOT_DATA.includes(file.kind) && (DATA_FILE.test(file.path) || (code.includes(file) && movesData(file))),
	);
	const visual = of('ui', 'asset');
	const weighed = of('source', 'ui', 'asset', 'manifest', 'lockfile');
	const noApp = 'no web application or static page was found to run';

	return {
		'code-tour': verdict(
			reviewed.length > TOUR_FILES || lines > TOUR_LINES,
			`${reviewed.length} reviewable files and ${lines} lines; the limits are ${TOUR_FILES} files or ${TOUR_LINES} lines`,
		),
		architecture: verdict(
			of('infrastructure').length > 0 || moved.length > 1 || rewired.length >= REWIRED_FILES || data.length > 0,
			`${moved.length} code files added, removed or renamed, imports changed in ${rewired.length}, and ${data.length} files that define or move data${data.length > 0 ? `: ${nameSome(data)}` : ''}`,
		),
		'visual-diff': app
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
		demo: verdict(
			usable.length > 0,
			added > 0
				? `adds ${added} code files, so it may bring something new to use: show it`
				: `${usable.length} code files changed`,
		),
	};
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
