// Plays the services that a project calls, such as a cloud store or an API of another company: small servers on this
// computer that give synthetic answers and write down every call they get.
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { CliError } from '../core/cli-error.mjs';
import { escapePattern, redact } from '../core/text/guard.mjs';
import { stableName } from '../measure/measure-sizes.mjs';

/** The most characters of a call that are kept: its address, by which calls are told apart, and one header. */
const MAX_PATH = 4000;
const MAX_HEADER = 160;

/** The most characters that are kept of what a call sends. */
export const MAX_SENT = 600;

/**
 * How long a stand-in keeps every call open in milliseconds, so that calls made at the same time are seen to overlap. It is
 * the same for each, because how long a synthetic answer takes says nothing about the service.
 */
const HOLD_MS = 50;

/** Headers that clients send by themselves, which are left out of a comparison. */
const USUAL_HEADERS =
	/^(?:host|connection|content-length|content-type|accept|accept-encoding|accept-language|user-agent|keep-alive|transfer-encoding|origin|referer|cache-control|pragma|cookie|sec-.*|upgrade-insecure-requests)$/;

/** Headers whose value is for nobody to read. */
const PRIVATE_HEADERS = /auth|token|key|secret|signature|credential/i;

/**
 * What a stand-in answers to a call.
 *
 * @typedef {object} Answer
 * @property {string} call The method and the address, such as `GET /rates*`, where `*` stands for anything. Without a `?`,
 *     it means the address with any query.
 * @property {number} [status] The status, 200 when left out.
 * @property {unknown} [body] What it sends: a text, or a value that is sent as JSON.
 * @property {Record<string, string>} [headers] Headers beside the usual ones.
 * @property {number} [afterMs] How late it answers, for a caller that gives up. Every other answer takes {@link HOLD_MS}.
 * @property {number} [times] How many calls it answers before the next one in the list does. Any number when left out.
 * @property {boolean} [drops] Whether it closes the connection without an answer.
 */

/**
 * A service that a project calls.
 *
 * @typedef {object} Service
 * @property {string} name What people call it.
 * @property {'cloud' | 'third-party' | 'internal' | 'own'} kind Who runs it. `own` is the project's own server, called by
 *     its pages.
 * @property {Record<string, string>} [env] Variables that give the project its address, where `{url}` stands for that of the
 *     stand-in.
 * @property {string[]} [hosts] Names of the hosts that a page calls it by.
 * @property {Answer[]} answers What it answers. The first that fits a call, and is not used up, answers it.
 */

/**
 * One call that a stand-in got, with times in milliseconds.
 *
 * @typedef {object} Call
 * @property {string} service Name of the service.
 * @property {string} method The method.
 * @property {string} path The address with its query, without private values.
 * @property {string} sent What it sends, shortened and without private values.
 * @property {string} whole The same, not shortened. No record keeps it.
 * @property {string} content Identifies all that it sends.
 * @property {Record<string, string>} headers The headers that are not usual ones, without private values.
 * @property {number} start When it came in.
 * @property {number} end When it ended.
 * @property {number} status The status that it got, or 0 for none.
 * @property {'answered' | 'dropped' | 'left'} ended How it ended. The caller `left` when it stopped waiting.
 * @property {number} bytesSent Size of what it sends.
 * @property {boolean} isUnknown Whether nothing says how to answer it.
 */

/** How a call is written: a method, or `*` for any, and an address. */
export const CALL_PATTERN = /^(\*|[A-Z]+) (\/\S*)$/;

/** Splits `GET /rates*` into a test of the address and one of the method with it. */
function readPattern(call) {
	const [, method, path] = CALL_PATTERN.exec(call);
	const pattern = new RegExp(`^${path.split('*').map(escapePattern).join('.*')}$`);
	const fitsPath = (address) => pattern.test(path.includes('?') ? address : address.split('?')[0]);

	return { fitsPath, fits: (asked, address) => (method === '*' || method === asked) && fitsPath(address) };
}

/** Returns an answer as a service sends it: its bytes, and its headers by names in lower case, with its type among them. */
function encode({ body, headers = {} }) {
	const isText = typeof body === 'string';
	const textType = /^\s*</.test(body) ? 'text/html' : 'text/plain';
	const own = Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]);

	return {
		bytes: Buffer.from(isText ? body : body === undefined ? '' : JSON.stringify(body)),
		headers: { 'content-type': isText ? textType : 'application/json', ...Object.fromEntries(own) },
	};
}

/** Returns the headers of a call that a reader may want to compare. */
function tellingHeaders(headers) {
	return Object.fromEntries(
		Object.entries(headers)
			.filter(([name]) => !USUAL_HEADERS.test(name))
			.map(([name, value]) => [
				name,
				PRIVATE_HEADERS.test(name) ? 'given' : redact(String(value)).text.slice(0, MAX_HEADER),
			]),
	);
}

/** Describes what a call sends: the start of it, all of it, a mark of the whole, and its size. */
function describeSent(sent) {
	const whole = redact(sent.toString('utf8')).text;

	return {
		sent: whole.slice(0, MAX_SENT),
		whole,
		content: createHash('sha256').update(sent).digest('hex').slice(0, 12),
		bytesSent: sent.length,
	};
}

/**
 * Describes a call before it has ended.
 *
 * @param {string} service Name of the service.
 * @param {{ method: string, path: string, headers?: Record<string, string>, sent?: Buffer }} request What was asked.
 * @returns {Call} The call, which counts as left by its caller until something ends it.
 */
function beginCall(service, { method, path, headers = {}, sent = Buffer.alloc(0) }) {
	return {
		service,
		method,
		path: redact(path).text.slice(0, MAX_PATH),
		...describeSent(sent),
		headers: tellingHeaders(headers),
		start: performance.now(),
		end: NaN,
		status: 0,
		ended: 'left',
		isUnknown: false,
	};
}

/**
 * Notes how a call ended.
 *
 * @param {Call} call The call.
 * @param {Partial<Call>} [result] Its status, what it got, and how it ended.
 */
function endCall(call, result = {}) {
	if (Number.isNaN(call.end)) {
		Object.assign(call, { end: performance.now(), ...result });
	}
}

/**
 * Refuses an answer that no call got, which a page would list as one that was sent.
 *
 * @param {{ answers?: Answer[] }[]} places The services and the situations, with their answers.
 * @param {Set<Answer>} taken The answers that a call got.
 * @throws {CliError} When an answer was never sent.
 */
export function requireTaken(places, taken) {
	const spare = places.flatMap(({ answers = [] }) => answers).find((answer) => !taken.has(answer));

	if (spare) {
		throw new CliError(
			`no call got the answer to \`${spare.call}\`. Correct its \`call\`, or its place in the list, where the first that fits is taken. Leave it out when nothing asks for it`,
		);
	}
}

/** The stand-ins of a project, which answer over HTTP and to the browser. */
export class StandIns {
	/** The calls since the last {@link begin}, in the order in which they came in. @type {Call[]} */
	calls = [];

	#services;
	#servers = [];
	#urls = new Map();
	#rules = new Map();
	#failure = null;
	#taken;

	/**
	 * @param {Service[]} services The services to play.
	 * @param {Set<Answer>} [taken] Where to note each answer that a call got.
	 */
	constructor(services, taken = new Set()) {
		this.#services = services;
		this.#taken = taken;
		this.begin();
	}

	/**
	 * Forgets every call, and gives every answer anew.
	 *
	 * @param {(Answer & { service: string })[]} [answers] Answers for one situation, which go before those of the services.
	 */
	begin(answers = []) {
		this.calls = [];

		for (const { name, answers: usual } of this.#services) {
			const own = answers.filter(({ service }) => service === name);

			this.#rules.set(
				name,
				[...own, ...usual].map((answer) => ({
					answer,
					...readPattern(answer.call),
					left: answer.times ?? Infinity,
				})),
			);
		}
	}

	/** Returns the next answer to a call, or `null` when nothing says how to answer it. */
	take(service, method, path) {
		const rule = this.#rules.get(service).find(({ fits, left }) => left > 0 && fits(method, path));

		if (!rule) {
			return null;
		}

		rule.left -= 1;
		this.#taken.add(rule.answer);

		return rule.answer;
	}

	/** Starts a server for each service that the project finds by a variable. */
	async start() {
		for (const { name } of this.#services.filter(isFoundByVariable)) {
			const server = createServer((request, response) =>
				this.#keepFailure(name, request.method, request.url, async () => {
					try {
						await this.#serve(name, request, response);
					} catch (error) {
						response.destroy();

						throw error;
					}
				}),
			);

			this.#servers.push(server);
			await new Promise((resolve, reject) => {
				server.once('error', reject);
				server.listen(0, '127.0.0.1', resolve);
			});
			this.#urls.set(name, `http://127.0.0.1:${server.address().port}`);
		}
	}

	/** Does the work of an event, whose caller cannot take an error, and keeps the first for {@link requireNoFailure}. */
	async #keepFailure(service, method, path, work) {
		try {
			await work();
		} catch (error) {
			this.#failure ??= Object.assign(
				new CliError(
					`the stand-in of "${service}" could not answer \`${method} ${redact(path).text}\`: ${error.message}`,
				),
				{ cause: error },
			);
		}
	}

	/**
	 * Requires that every call since the start was answered as the data says.
	 *
	 * @throws {CliError} When a stand-in could not answer a call.
	 */
	requireNoFailure() {
		if (this.#failure) {
			throw this.#failure;
		}
	}

	/** The variables that lead the project to the stand-ins. */
	get env() {
		return Object.fromEntries(
			this.#services.flatMap(({ name, env = {} }) =>
				Object.entries(env).map(([key, value]) => [key, value.replaceAll('{url}', this.#urls.get(name))]),
			),
		);
	}

	/**
	 * Writes the names of the services in place of the addresses of their stand-ins, which are others in every run.
	 *
	 * @param {string} text What a program printed.
	 * @returns {string} The text.
	 */
	nameAddresses(text) {
		return [...this.#urls].reduce((named, [name, url]) => named.replaceAll(url, `[${name}]`), text);
	}

	/** The calls of the services that are found by a variable, which a program can still make after it has answered. */
	get served() {
		return this.calls.filter(({ service }) => this.#urls.has(service));
	}

	/** Stops every server, also while a caller holds a connection open. */
	async stop() {
		await Promise.all(
			this.#servers.map(
				(server) =>
					new Promise((resolve) => {
						server.close(resolve);
						server.closeAllConnections();
					}),
			),
		);
	}

	/** Answers one call over HTTP. */
	async #serve(service, request, response) {
		const chunks = [];
		const call = beginCall(service, { method: request.method, path: request.url, headers: request.headers });

		this.calls.push(call);
		// A caller that stops waiting closes the connection before the answer is sent.
		response.once('close', () => endCall(call));

		try {
			for await (const chunk of request) {
				chunks.push(chunk);
			}
		} catch (error) {
			// The caller went away while it was still sending, which the call says.
			if (error.code !== 'ECONNRESET') {
				throw error;
			}

			return;
		}

		Object.assign(call, describeSent(Buffer.concat(chunks)));

		const answer = this.take(service, request.method, request.url);

		if (!answer) {
			call.isUnknown = true;
			endCall(call, { status: 501, ended: 'answered' });
			response.writeHead(501).end();

			return;
		}

		await sleep(answer.afterMs ?? HOLD_MS);

		if (answer.drops) {
			endCall(call, { ended: 'dropped' });
			request.socket.destroy();

			return;
		}

		if (response.destroyed) {
			return;
		}

		const { bytes, headers } = encode(answer);
		const status = answer.status ?? 200;

		response.writeHead(status, { 'content-length': bytes.length, ...headers });
		response.end(request.method === 'HEAD' ? undefined : bytes);
		endCall(call, { status, ended: 'answered' });
	}

	/**
	 * Answers what a page asks of a service that it calls by the name of a host, and of its own server where an answer is
	 * given for that. What else it asks of its own server goes on, and is written down as well.
	 *
	 * @param {import('playwright-core').Page} page The page, before it opens an address.
	 * @param {string} origin Address of the project's own server.
	 * @param {string[]} [loads] What is written down of that beside its requests for data, by the names of {@link LOADS}.
	 */
	async watch(page, origin, loads = []) {
		const outside = this.#services.filter(({ hosts }) => hosts?.length > 0);
		const own = this.#services.find(({ kind }) => kind === 'own');
		const open = new Map();
		const isCounted = (request) => [...DATA, ...loads].includes(request.resourceType());
		const pathOf = (url) => `${url.pathname}${url.search}`;

		page.on('request', (request) => {
			if (isCounted(request) && request.url().startsWith(`${origin}/`)) {
				const call = beginCall(own?.name ?? OWN_SERVER, describe(request));

				// In the address of data, the same signs can be a date or an id that tells two calls apart.
				if (!DATA.includes(request.resourceType())) {
					call.path = withoutHash(call.path);
				}

				open.set(request, call);
				this.calls.push(call);
			}
		});
		page.on('requestfinished', (request) => {
			const call = open.get(request);

			if (call) {
				endCall(call, { ended: 'answered' });
				void this.#keepFailure(call.service, call.method, call.path, async () => {
					call.status = (await request.response())?.status() ?? 0;
				});
			}
		});
		page.on('requestfailed', (request) => {
			const call = open.get(request);

			if (call) {
				endCall(call, { ended: request.failure()?.errorText === 'net::ERR_ABORTED' ? 'left' : 'dropped' });
			}
		});

		const serviceOf = (url) => outside.find(({ hosts }) => hosts.includes(url.hostname));

		await page.route(
			(url) => Boolean(serviceOf(url)),
			async (route) => {
				const request = route.request();
				const url = new URL(request.url());
				const { name } = serviceOf(url);
				const call = beginCall(name, describe(request));

				this.calls.push(call);

				const answer = this.take(name, request.method(), pathOf(url));

				call.isUnknown = !answer;
				await this.#keepFailure(name, call.method, call.path, () =>
					reply(route, answer ?? { status: 501 }, call),
				);
			},
		);

		if (own) {
			await page.route(
				(url) =>
					url.origin === origin && this.#rules.get(own.name).some(({ fitsPath }) => fitsPath(pathOf(url))),
				async (route) => {
					const request = route.request();
					const answer = this.take(own.name, request.method(), pathOf(new URL(request.url())));

					if (answer) {
						await this.#keepFailure(own.name, request.method(), request.url(), () => reply(route, answer));
					} else {
						await route.fallback();
					}
				},
			);
		}
	}
}

/** What the project's own server is called when the data gives it no name. */
const OWN_SERVER = "The project's own server";

/** What a browser calls a request for data. */
const DATA = ['fetch', 'xhr', 'eventsource'];

/** What a browser calls a request for a part of a page, which can be written down as well. */
export const LOADS = ['document', 'stylesheet', 'script', 'image', 'font', 'media'];

/** Returns whether a project finds a service by a variable. */
const isFoundByVariable = ({ env }) => Object.keys(env ?? {}).length > 0;

/** Leaves out the hash that a build puts in the name of a file, which differs whenever the file does. */
const withoutHash = (path) => path.replace(/^[^?]*/, stableName);

/** Returns what a page asks, as a call is described from. */
function describe(request) {
	const { pathname, search } = new URL(request.url());

	return {
		method: request.method(),
		path: `${pathname}${search}`,
		headers: request.headers(),
		sent: request.postDataBuffer() ?? undefined,
	};
}

/** Lets a page read an answer from another host, as a service that is made for pages does. */
function allowOrigin(request) {
	const { origin } = request.headers();

	return origin ? { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true' } : {};
}

/** Gives an answer to a page, and notes it on the call. */
async function reply(route, answer, call) {
	await sleep(answer.afterMs ?? HOLD_MS);

	const { bytes, headers } = encode(answer);
	const status = answer.status ?? 200;

	if (call) {
		endCall(call, answer.drops ? { ended: 'dropped' } : { status, ended: 'answered' });
	}

	try {
		await (answer.drops
			? route.abort('connectionreset')
			: route.fulfill({
					status,
					body: bytes,
					headers: { ...allowOrigin(route.request()), ...headers },
				}));
	} catch (error) {
		// A page that has moved on or stopped waiting takes no answer.
		if (!/already handled|closed|not found|Invalid InterceptionId/i.test(error.message)) {
			throw error;
		}

		if (call) {
			Object.assign(call, { status: 0, ended: 'left' });
		}
	}
}
