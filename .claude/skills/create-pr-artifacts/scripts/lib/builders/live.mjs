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
	const sites = new Map();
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
				urlOf: async (side) => {
					if (!sites.has(side)) {
						sites.set(side, services.serveSide(run, side));
					}

					return (await sites.get(side)).url;
				},
			};
		},
		async stop() {
			// A site or browser that never started was already reported by the artifact that needed it.
			const started = await Promise.allSettled([...sites.values()]);

			await Promise.all(started.filter(({ status }) => status === 'fulfilled').map(({ value }) => value.stop()));

			const [browser] = await Promise.allSettled([shared]);

			await browser.value?.close();
		},
	};
}
