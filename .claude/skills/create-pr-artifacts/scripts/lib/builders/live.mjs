// Starts what the artifacts that run the application share: the browser, and a site for each commit.
import { CliError } from '../core/cli-error.mjs';
import { UNWATCHED } from '../core/processes/memory.mjs';
import { clock } from '../core/run-state.mjs';
import { SIDES, servesPage } from '../project/workspace.mjs';

/**
 * What the live artifacts share.
 *
 * @typedef {object} Live
 * @property {Record<string, any>} run The run, with the application's final settings.
 * @property {import('playwright-core').Browser} browser The browser.
 * @property {import('../project/commits.mjs').Commits} commits The code of both commits.
 * @property {(side: string) => Promise<string>} urlOf Address of a commit's site, which starts on first use.
 * @property {(side: string) => string | null} failureOf Why a commit did not build, or `null` when it did.
 * @property {(side: string) => boolean} lacksProject Whether that is because the commit does not have the application.
 * @property {() => boolean} mayContinue Whether there is time for optional work.
 * @property {() => boolean} isStopped Whether everything that runs was stopped because memory ran low.
 * @property {boolean} [usesServiceWorkers] Whether its pages may use service workers.
 * @property {(run: Record<string, any>, side: string) => Promise<import('../project/workspace.mjs').Site>} serve Starts
 *     a site of a commit with the settings of a run.
 * @property {() => Promise<void>} stopShared Stops the sites that the artifacts share, whose next use starts them again.
 * @property {(side: string) => Promise<string>} [sceneUrlOf] Address of a commit's site as the data's `scene` serves
 *     it, when the scene has a `start` of its own.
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
 * Returns the settings of a run whose pages another command serves.
 *
 * @param {Record<string, any>} run The run.
 * @param {string} start The command.
 * @returns {Record<string, any>} The run, for which that command has to work.
 */
export const startedWith = (run, start) => ({ ...run, app: { ...run.app, start }, requiresStart: true });

/**
 * Returns the running application as the data's `scene` serves it.
 *
 * @param {Live} live The running application.
 * @returns {Live} The application, with the sites that every artifact which shows the scene shares.
 */
export const inScene = (live) => (live.sceneUrlOf ? { ...live, urlOf: live.sceneUrlOf } : live);

/**
 * Returns the running application with an address that serves its pages, which can be that of the data's `scene` alone.
 *
 * @param {Live} live The running application.
 * @returns {Live | null} The application, or `null` when nothing serves a page of it.
 */
export function pagesOf(live) {
	if (servesPage(live.run)) {
		return live;
	}

	return live.run.scene?.start ? inScene(live) : null;
}

/**
 * Returns the running application with the settings of a demo, and with sites of its own when the demo changes what a
 * site starts from. Those start once the shared ones have stopped, so that both never fill the memory together.
 *
 * @param {Live} live The running application.
 * @param {Pick<import('./film-demo.mjs').DemoData, 'env' | 'start' | 'files' | 'prepare'>} data The demo.
 * @param {Parameters<typeof stopSites>[0]} sites Receives each site that starts, for the caller to stop.
 * @returns {Live} The application.
 */
export function withOwn(live, { env = {}, start, files = [], prepare = [] }, sites) {
	if (Object.keys(env).length === 0 && !start && files.length === 0 && prepare.length === 0) {
		return inScene(live);
	}

	const { app, scene } = live.run;
	const own = { ...live.run, app: { ...app, env: { ...app.env, ...env } } };
	const command = start ?? scene?.start;
	const run = command ? startedWith(own, command) : own;
	let stopped;
	const serveAlone = async (settings, side) => {
		stopped ??= live.stopShared();
		await stopped;

		return live.serve(settings, side);
	};

	return { ...live, run, urlOf: serveOnce(serveAlone, run, sites), usesServiceWorkers: Boolean(start) };
}

/**
 * Starts what the live artifacts share when the first of them asks for it, and stops it at the end.
 *
 * @param {Record<string, any>} run The run, with the application's final settings.
 * @param {Record<string, any>} services The browser, the two `commits`, how both are prepared and served, and the watch on
 *     `memory`.
 * @returns {{ get: (needed?: string[]) => Promise<Live>, stop: () => Promise<void> }} `get` throws a `CliError` when the
 *     code may not run, there is too little memory, the browser is missing, or one of the `needed` commits, by default
 *     both, did not build.
 */
export function createLive(run, services) {
	const { memory = UNWATCHED } = services;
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

		memory.onLow(() => browser.close());

		return browser;
	};

	const share = () => ({
		app: serveOnce(services.serveSide, run, sites),
		scene: run.scene?.start && serveOnce(services.serveSide, startedWith(run, run.scene.start), sites),
	});
	let served = share();

	return {
		async get(needed = SIDES) {
			memory.require();
			shared ??= start();

			const browser = await shared;
			const sides = await services.ensurePrepared(run, undefined, memory);
			const failureOf = (side) => (sides[side].state === 'failed' ? sides[side].reason : null);
			const failure = needed.map(failureOf).find(Boolean);

			if (failure) {
				throw new CliError(failure);
			}

			return {
				run,
				browser,
				commits: services.commits,
				failureOf,
				lacksProject: (side) => Boolean(sides[side].isMissing),
				mayContinue: () => clock(run).optionalWork,
				isStopped: () => memory.reason() !== null,
				urlOf: (side) => served.app(side),
				sceneUrlOf: served.scene && ((side) => served.scene(side)),
				serve: services.serveSide,
				async stopShared() {
					served = share();
					await stopSites(sites.splice(0));
				},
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
