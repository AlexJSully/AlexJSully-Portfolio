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
 * @property {(own: { env?: Record<string, string>, start?: string }) => Live} withOwn Returns the same with more
 *     variables and another command that serves, and with sites of its own when either is given.
 */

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

	/** Returns how to find the address of a commit's site, which starts with these settings on first use. */
	const serveWith = (settings) => {
		const own = new Map();

		return async (side) => {
			if (!own.has(side)) {
				own.set(side, services.serveSide(settings, side));
				sites.push(own.get(side));
			}

			return (await own.get(side)).url;
		};
	};
	const urlOf = serveWith(run);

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

			const live = {
				run,
				browser,
				failureOf,
				lacksProject: (side) => Boolean(sides[side].isMissing),
				mayContinue: () => clock(run).optionalWork,
				urlOf,
				withOwn({ env = {}, start: command }) {
					if (Object.keys(env).length === 0 && !command) {
						return live;
					}

					const app = { ...run.app, env: { ...run.app.env, ...env }, start: command ?? run.app.start };
					const settings = { ...run, app };

					return { ...live, run: settings, urlOf: serveWith(settings), usesServiceWorkers: Boolean(command) };
				},
			};

			return live;
		},
		async stop() {
			// A site or browser that never started was already reported by the artifact that needed it.
			const started = await Promise.allSettled(sites);

			await Promise.all(started.filter(({ status }) => status === 'fulfilled').map(({ value }) => value.stop()));

			const [browser] = await Promise.allSettled([shared]);

			await browser.value?.close();
		},
	};
}
