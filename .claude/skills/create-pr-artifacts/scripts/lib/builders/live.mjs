// Starts what the artifacts that run the application share: the browser, and a site for each commit.
import { CliError } from '../core/cli-error.mjs';
import { clock } from '../core/run-state.mjs';
import { SIDES } from '../project/workspace.mjs';

/**
 * What the live artifacts share.
 *
 * @typedef {object} Live
 * @property {Record<string, any>} run The run, with the application's final settings.
 * @property {import('playwright-core').Browser} browser The browser.
 * @property {(side: string) => Promise<string>} urlOf Address of a commit's site, which starts on first use.
 * @property {(side: string) => string | null} failureOf Why a commit did not build, or `null` when it did.
 * @property {(side: string) => boolean} lacksProject Whether that is because the commit does not have the application.
 * @property {() => boolean} mayContinue Whether there is time for optional work.
 * @property {boolean} [usesServiceWorkers] Whether its pages may use service workers.
 * @property {(run: Record<string, any>, side: string) => Promise<import('../project/workspace.mjs').Site>} serve Starts
 *     a site of a commit with the settings of a run.
 */

/** Returns how to find the address of a commit's site, which starts on first use and is then added to `sites`. */
function serveOnce(serve, run, sites) {
	const started = new Map();

	return async (side) => {
		if (!started.has(side)) {
			started.set(side, serve(run, side));
			sites.push(started.get(side));
		}

		return (await started.get(side)).url;
	};
}

/**
 * Stops sites. One that never started was already reported by the artifact that needed it.
 *
 * @param {(import('../project/workspace.mjs').Site | Promise<import('../project/workspace.mjs').Site>)[]} sites The sites.
 */
export async function stopSites(sites) {
	const started = await Promise.allSettled(sites);

	await Promise.all(started.filter(({ status }) => status === 'fulfilled').map(({ value }) => value.stop()));
}

/**
 * Returns the running application with the settings of a demo, and with sites of its own when the demo changes what a
 * site starts from.
 *
 * @param {Live} live The running application.
 * @param {Pick<import('./film-demo.mjs').DemoData, 'env' | 'start' | 'files' | 'prepare'>} data The demo.
 * @param {Parameters<typeof stopSites>[0]} sites Receives each site that starts, for the caller to stop.
 * @returns {Live} The application.
 */
export function withOwn(live, { env = {}, start, files = [], prepare = [] }, sites) {
	if (Object.keys(env).length === 0 && !start && files.length === 0 && prepare.length === 0) {
		return live;
	}

	const { app } = live.run;
	const run = {
		...live.run,
		app: { ...app, env: { ...app.env, ...env }, start: start ?? app.start },
		requiresStart: Boolean(start),
	};

	return { ...live, run, urlOf: serveOnce(live.serve, run, sites), usesServiceWorkers: Boolean(start) };
}

/**
 * Starts what the live artifacts share when the first of them asks for it, and stops it at the end.
 *
 * @param {Record<string, any>} run The run, with the application's final settings.
 * @param {Record<string, any>} services The browser, and how both commits are prepared and served.
 * @returns {{ get: (needed?: string[]) => Promise<Live>, stop: () => Promise<void> }} `get` throws a `CliError` when the
 *     code may not run, the browser is missing, or one of the `needed` commits, by default both, did not build.
 */
export function createLive(run, services) {
	const sites = [];
	let shared;

	const start = async () => {
		if (!run.trusted) {
			throw new CliError(`the user has not approved running code by ${run.author}`);
		}

		const browser = await services.openBrowser();

		if (!browser) {
			throw new CliError('the headless browser is not installed (`setup --yes`)');
		}

		return browser;
	};

	const urlOf = serveOnce(services.serveSide, run, sites);

	return {
		async get(needed = SIDES) {
			shared ??= start();

			const browser = await shared;
			const sides = await services.ensurePrepared(run);
			const failureOf = (side) => (sides[side].state === 'failed' ? sides[side].reason : null);
			const failure = needed.map(failureOf).find(Boolean);

			if (failure) {
				throw new CliError(failure);
			}

			return {
				run,
				browser,
				failureOf,
				lacksProject: (side) => Boolean(sides[side].isMissing),
				mayContinue: () => clock(run).optionalWork,
				urlOf,
				serve: services.serveSide,
			};
		},
		async stop() {
			await stopSites(sites);

			// A browser that never started was already reported by the artifact that needed it.
			const [browser] = await Promise.allSettled([shared]);

			await browser.value?.close();
		},
	};
}
