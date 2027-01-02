// The parts that the forms of recorded situations share: what is played, and the services that stand-ins play.
import { validateHeaderName, validateHeaderValue } from 'node:http';
import { CALL_PATTERN, LOADS } from '../../runs/stand-in.mjs';
import { checkScope } from './change.mjs';
import {
	COMMAND_RULE,
	STEP_RULES,
	checkAddedFiles,
	checkCommand,
	checkEnv,
	checkPage,
	checkPlace,
	listOf,
} from './checker.mjs';

/** The most situations that a form holds. */
export const MAX_CASES = 3;

/** The most of each thing that these parts hold. */
const MAX_SERVICES = 4;
const MAX_ANSWERS = 12;
const MAX_REQUESTS = 5;
const MAX_FILES = MAX_CASES + 1;
const MAX_NAME = 60;
const MAX_WHY = 200;

const MAX_CODE_LINES = 20;

/** How late an answer may come, in milliseconds. Only a caller that gives up can tell it from one that comes at once. */
const LATE_MS = { least: 1000, most: 5000 };

/** Who can run a service. */
const SERVICE_KINDS = ['cloud', 'third-party', 'internal', 'own'];

const ANSWER_FIELDS = ['call', 'status', 'body', 'headers', 'afterMs', 'times', 'drops'];
const WAYS = ['command', 'requests', 'page'];

/** Blank parts of the forms. */
export const BLANK_SERVICE = {
	name: '',
	kind: 'third-party',
	why: '',
	env: { API_URL: '{url}/v1' },
	hosts: [],
	answers: [{ call: 'GET /v1/items*', status: 200, body: {} }],
};
export const BLANK_FILE = { path: 'demo/run.mjs', text: '' };

/** What the parts do not show. */
export const PLAY_RULES = [
	COMMAND_RULE,
	...STEP_RULES,
	`A situation has one of three ways to play it, best first: a \`page\` with its \`path\` and \`steps\` where a person meets it, or up to ${MAX_REQUESTS} \`requests\` to the project's own server, such as \`{"call":"POST /orders","body":{"id":1}}\`, or a \`command\`. Each runs two or three times on both commits, from the same start, after one run that is not counted. Where no command of the project reaches the changed code, run a small program from \`files\`, up to ${MAX_FILES}, that calls it on either commit and prints what it returns, without a copy of the project's code.`,
];

/** How the services that a project calls, and their answers, are described. */
export const SERVICE_RULES = [
	`\`services\` are what the project calls over HTTP and does not hold: a cloud store, an API of another company (\`third-party\`), or another service of the same people (\`internal\`). A local stand-in plays each. \`env\` holds the variables from which the project, or its cloud library, takes the address, such as \`AWS_ENDPOINT_URL\`, with \`{url}\` for that of the stand-in, and fake values for a key. When the address is a parameter, a program in \`files\` passes it on. When it is fixed in the code, that program first leads the project's HTTP client to the stand-in, such as by an interceptor. For what a page itself calls, give \`hosts\` in place of \`env\`, or the kind \`own\` for the project's own server, where a call without an answer reaches the real code.`,
	`\`why\` says in up to ${MAX_WHY} characters how the form of the answers is known, with a source: the official docs of the service, or the code that reads them. \`answers\` say what it sends in that form, with synthetic values. \`call\` is a method, or \`*\`, and an address in which \`*\` stands for anything. It means the address with any query, unless it has a \`?\`, as in \`GET /v1/items?*page=2*\`. The first that fits is taken, at most \`times\` times: \`{"call":"GET /v1/items*","status":503,"times":2}\` fails twice. \`"drops":true\` closes the connection. \`build\` refuses an answer that no call got. Every answer takes the same short time, and no page shows how long a call takes, because that would be synthetic as well. \`afterMs\`, from ${LATE_MS.least} to ${LATE_MS.most}, is only for a caller that gives up on a slow answer. A situation can put its own \`answers\`, each with its \`service\`, before these.`,
];

/** Says where the form of a service is, in the forms that seldom have one. */
export const SERVICE_POINTER =
	'What the project calls over HTTP and does not hold, such as a cloud store or an API of another company, is never called: a local stand-in answers for it. Only then add `services`, whose form `forms --only services` prints.';

/** Says why a header cannot be sent, or returns `null` when it can. */
function findHeaderProblem([name, value]) {
	try {
		validateHeaderName(name);
		validateHeaderValue(name, value);

		return null;
	} catch (error) {
		if (!['ERR_INVALID_HTTP_TOKEN', 'ERR_INVALID_CHAR'].includes(error.code)) {
			throw error;
		}

		return `"${name}" cannot be sent: ${error.message}`;
	}
}

/** Checks answers of a stand-in. */
function checkAnswers(check, answers, path, services) {
	check.list(answers, path, services ? 0 : 1, MAX_ANSWERS).forEach((answer, index) => {
		const at = `${path}[${index}]`;
		const { call, status, afterMs, times, headers } = answer;
		const isWhole = (value, least, most) => Number.isInteger(value) && value >= least && value <= most;

		check.keys(answer, at, services ? ['service', ...ANSWER_FIELDS] : ANSWER_FIELDS);

		if (services && !services.includes(answer.service)) {
			check.add(`${at}.service`, `must be the name of one of the \`services\`: ${services.join(', ') || 'none'}`);
		}

		if (!CALL_PATTERN.test(call ?? '')) {
			check.add(`${at}.call`, 'must be a method and an address, such as "GET /v1/items*"');
		} else if (!call.includes('?') && /\*[^/(]*[=&]/.test(call)) {
			check.add(
				`${at}.call`,
				'names a part of the query without a `?`, so it fits no call; write it as "GET /v1/items?*page=2*"',
			);
		}

		if (status !== undefined && !isWhole(status, 200, 599)) {
			check.add(`${at}.status`, 'must be 200 to 599');
		}

		if (afterMs !== undefined && !isWhole(afterMs, LATE_MS.least, LATE_MS.most)) {
			check.add(
				`${at}.afterMs`,
				`must be ${LATE_MS.least} to ${LATE_MS.most} milliseconds, for a caller that gives up; else leave it out`,
			);
		}

		if (times !== undefined && !isWhole(times, 1, 1000)) {
			check.add(`${at}.times`, 'must be 1 or more; leave it out for any number');
		}

		if (Object.values(headers ?? {}).some((value) => typeof value !== 'string')) {
			check.add(`${at}.headers`, 'must hold only text values');
		} else {
			Object.entries(headers ?? {})
				.map(findHeaderProblem)
				.filter(Boolean)
				.forEach((problem) => check.add(`${at}.headers`, problem));
		}
	});
}

/**
 * Checks the services that stand-ins play.
 *
 * @param {import('./checker.mjs').Checker} check Collects the problems.
 * @param {unknown} services The services.
 * @param {string} path Their path in the data.
 */
export function checkServices(check, services = [], path) {
	const names = listOf(services).map((service) => service?.name);

	check.list(services, path, 0, MAX_SERVICES).forEach((service, index) => {
		const at = `${path}[${index}]`;
		const { name, kind, env, hosts = [] } = service;
		const isReached = Object.values(env ?? {}).some((value) => String(value).includes('{url}')) || hosts.length > 0;

		check.keys(service, at, Object.keys(BLANK_SERVICE));
		check.statement(service.why, `${at}.why`, MAX_WHY, { needsSource: true, about: name });
		checkEnv(check, env, `${at}.env`);
		checkAnswers(check, service.answers, `${at}.answers`);

		if (check.text(name, `${at}.name`, MAX_NAME) && names.indexOf(name) !== index) {
			check.add(`${at}.name`, `"${name}" is used twice`);
		}

		if (!SERVICE_KINDS.includes(kind)) {
			check.add(`${at}.kind`, `must be one of ${SERVICE_KINDS.join(', ')}`);
		} else if (kind !== 'own' && !isReached) {
			check.add(at, 'cannot be reached: give `env` with `{url}` in a value, or the `hosts` that a page calls');
		}

		check.list(hosts, `${at}.hosts`, 0, 5).forEach((host, place) => {
			if (!/^[a-z\d.-]+$/i.test(host)) {
				check.add(`${at}.hosts[${place}]`, 'must be the name of a host, such as api.example.com');
			}
		});
	});
}

/** Checks the requests of a situation. */
function checkRequests(check, requests, path) {
	check.list(requests, path, 1, MAX_REQUESTS).forEach((request, index) => {
		check.keys(request, `${path}[${index}]`, ['call', 'body']);

		if (!CALL_PATTERN.test(request.call ?? '') || request.call.includes('*')) {
			check.add(`${path}[${index}].call`, 'must be a method and an address, such as "GET /api/items"');
		}
	});
}

/**
 * Checks how something is played, and what the services answer meanwhile.
 *
 * @param {import('./checker.mjs').Checker} check Collects the problems.
 * @param {any} item What is played.
 * @param {string} path Its path in the data.
 * @param {{ services?: unknown, things?: string[], ways?: string[] }} [form] The services, the names of the things of the
 *     scene, and the ways that the form has.
 */
export function checkPlay(check, item, path, { services, things = [], ways: known = WAYS } = {}) {
	const ways = known.filter((way) => item[way] !== undefined);
	const { answers = [] } = item;

	if (ways.length !== 1) {
		check.add(path, `needs one of ${known.map((way) => `\`${way}\``).join(', ')}, and has ${ways.length}`);
	} else if (item.command !== undefined) {
		checkCommand(check, item.command, `${path}.command`);
	} else if (item.requests !== undefined) {
		checkRequests(check, item.requests, `${path}.requests`);
	} else {
		const { page } = item;
		const { loads = [] } = page ?? {};

		check.keys(page, `${path}.page`, ['path', 'steps', 'loads', 'colorScheme']);
		checkPage(check, { steps: [], ...page }, `${path}.page`, { things });
		check.list(loads, `${path}.page.loads`, 0, LOADS.length).forEach((name, index) => {
			if (!LOADS.includes(name)) {
				check.add(`${path}.page.loads[${index}]`, `must be one of ${LOADS.join(', ')}`);
			}
		});
	}

	checkAnswers(
		check,
		answers,
		`${path}.answers`,
		listOf(services).map((service) => service?.name),
	);
}

/**
 * Checks how a situation is played, and which behaviours it shows, or why it shows none.
 *
 * @param {import('./checker.mjs').Checker} check Collects the problems.
 * @param {any} item The situation.
 * @param {string} path Its path in the data.
 * @param {{ behaviours: unknown[], things: string[] }} context The pull request.
 * @param {{ services?: unknown, fields?: string[] }} [form] The services, and the fields that only this form has.
 */
function checkSituation(check, item, path, context, { services, fields = [] } = {}) {
	const { path: address, steps, ...known } = item;
	const isUnnested = item.page === undefined && (address !== undefined || steps !== undefined);

	if (isUnnested) {
		check.add(
			path,
			'has the address and the steps of a page beside `title`; write them as "page":{"path":"/","steps":[]}',
		);
	}

	check.keys(isUnnested ? known : item, path, ['covers', 'control', 'title', ...WAYS, 'answers', ...fields]);
	check.prose(item.title, `${path}.title`, 90);
	checkScope(check, item, path, context, 'a situation');
	checkPlay(check, isUnnested ? { ...known, page: { path: address, steps } } : item, path, {
		services,
		things: context.things,
	});
}

/**
 * Returns the behaviours that the situations of a form show.
 *
 * @param {{ cases: { covers?: string[] }[] }} form The form.
 * @returns {string[]} Their ids.
 */
export const coversOfCases = ({ cases }) => cases.flatMap(({ covers }) => covers ?? []);

/**
 * Checks the situations of a form, of which one or more have to show a behaviour.
 *
 * @param {import('./checker.mjs').Checker} check Collects the problems.
 * @param {{ cases?: unknown, services?: unknown }} data The form.
 * @param {string} path Its path in the data.
 * @param {{ behaviours: unknown[], things: string[] }} context The pull request.
 * @param {{ fields?: string[], checkMore?: (check: import('./checker.mjs').Checker, item: any, path: string) => void }} [form]
 *     The fields that only the situations of this form have, and what checks them.
 */
export function checkCases(check, data, path, context, { fields = [], checkMore } = {}) {
	const cases = check.list(data.cases, `${path}.cases`, 1, MAX_CASES);

	cases.forEach((item, index) => {
		const at = `${path}.cases[${index}]`;

		checkSituation(check, item, at, context, { services: data.services, fields });
		checkMore?.(check, item, at);
	});

	if (cases.length > 0 && cases.every(({ covers }) => covers === undefined)) {
		check.add(`${path}.cases`, 'show no behaviour of `change`; one of them needs `covers`');
	}
}

/**
 * Checks the files that a situation needs on both commits.
 *
 * @param {import('./checker.mjs').Checker} check Collects the problems.
 * @param {{ path: string, text: string }[] | undefined} files The files.
 * @param {string} path Their path in the data.
 */
export const checkFiles = (check, files, path) => checkAddedFiles(check, files, path, MAX_FILES);

/**
 * Checks a text about some lines of a commit.
 *
 * @param {import('./checker.mjs').Checker} check Collects the problems.
 * @param {any} place The text, the file, and the first and last line.
 * @param {'base' | 'head'} side The commit.
 * @param {string} path Its path in the data.
 * @param {import('./checker.mjs').Context} context The pull request.
 * @param {number} most The most characters of the text.
 */
export async function checkExplained(check, place, side, path, context, most) {
	check.keys(place, path, ['text', 'file', 'lines']);
	check.statement(place?.text, `${path}.text`, most, { beside: [{ file: place?.file, side, lines: place?.lines }] });
	await checkPlace(
		check,
		{ ...place, side },
		{ file: `${path}.file`, lines: `${path}.lines`, removed: 'name a file that the head commit has' },
		context,
	);

	const [first, last] = listOf(place?.lines);

	if (last - first >= MAX_CODE_LINES) {
		check.add(`${path}.lines`, `may hold ${MAX_CODE_LINES} lines; point to those that decide it`);
	}
}
