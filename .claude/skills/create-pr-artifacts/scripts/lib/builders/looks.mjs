// Decides which look each artifact takes: that of the application on screen, or that of the project that changes.
import { combineLooks, readPageLook } from '../browser/read-look.mjs';
import { CliError } from '../core/cli-error.mjs';
import { servesPage } from '../project/workspace.mjs';
import { runsCode } from '../pull-request/applicability.mjs';

/** Returns whether an artifact shows the running application, and not only its code or its figures. */
const showsApp = (name, { page, timing = [], cases = [] }) =>
	['visual-diff', 'demo'].includes(name) ||
	(name === 'performance' && Boolean(page || timing.length === 0)) ||
	cases.some((item) => item.page);

/** Reads the look of the running application once, and keeps it on the run for a second build. */
async function readOnce(run, settings, live, report) {
	const { app, trusted } = settings;
	const from = JSON.stringify([app.dir, app.start, app.path, app.env]);

	if (run.looks.page?.from === from) {
		return run.looks.page.look;
	}

	if (!trusted || app.kind === 'none') {
		return null;
	}

	try {
		const shared = await live.get(['head']);
		const look = servesPage(settings)
			? await readPageLook(shared.browser, new URL(app.path, await shared.urlOf('head')).href)
			: null;

		run.looks.page = { from, look };

		return look;
	} catch (error) {
		if (!(error instanceof CliError)) {
			throw error;
		}

		report(`The look of the running page was not read: ${error.message.split('\n')[0]}`);

		return null;
	}
}

/**
 * Finds the look of each artifact.
 *
 * @param {Record<string, any>} run The run, on which the look of the running page is kept.
 * @param {Record<string, any>} settings The run, with the application's final settings.
 * @param {Record<string, any>} data The data file.
 * @param {ReturnType<typeof import('./live.mjs').createLive>} live The running application, which starts only when an
 *     artifact is made from it.
 * @param {(line: string) => void} report Receives progress.
 * @returns {Promise<(name: string) => import('../project/find-look.mjs').Look | null>} Returns the look of an artifact, or
 *     `null` for the standard one.
 */
export async function findArtifactLooks(run, settings, data, live, report) {
	if (!run.looks || data.look?.skip) {
		return () => null;
	}

	const { app, change } = run.looks;
	const { dir } = settings.app;
	const isRunning = Object.keys(data).some((name) => runsCode(name, data[name]));
	const files = app?.dir === dir ? app : null;
	const onScreen = combineLooks(isRunning ? await readOnce(run, settings, live, report) : null, files, dir);

	return (name) => {
		if (!data[name] || data[name].skip) {
			return null;
		}

		if (showsApp(name, data[name])) {
			return onScreen;
		}

		return (run.looks.changeDir === dir ? onScreen : null) ?? change;
	};
}

/**
 * Says which artifacts have the look of a project.
 *
 * @param {Record<string, import('../project/find-look.mjs').Look | null>} looks The look of each artifact.
 * @returns {string | null} One line, or `null` when all have the standard look.
 */
export function describeLooks(looks) {
	const found = Object.entries(looks).filter(([, look]) => look);
	const parts = Map.groupBy(found, ([, look]) => nameLook(look));

	return parts.size > 0
		? `Look: ${[...parts].map(([look, entries]) => `${look} for ${entries.map(([name]) => name).join(', ')}`).join('; ')}. If a design is wrong, add "look":{"skip":"the reason"} to the data.`
		: null;
}

/**
 * Says whose look it is and where it is from, in a few words.
 *
 * @param {import('../project/find-look.mjs').Look} look The look.
 * @returns {string} The words.
 */
export function nameLook({ name, dir, source }) {
	return `that of ${name ?? (dir ? `\`${dir}\`` : 'the project')} (${source ? `colours from ${source}` : 'only its icon'})`;
}
