// Lists the artifacts of a run in the order in which they are made, each with what it takes from the run and how it is
// measured.
import { describeTools } from '../measure/measure-sizes.mjs';
import { limitsOf } from '../project/confine.mjs';
import { SIDES, appDir, isolatedEnv, servedFolder } from '../project/workspace.mjs';
import { opensPage, runsCode } from '../pull-request/applicability.mjs';
import { namedSources } from '../records/keys.mjs';
import { measureArchitecture } from './architecture.mjs';
import { measureBugFix } from './bug-fix.mjs';
import { measureCodeTour } from './code-tour.mjs';
import { measureContract } from './contract.mjs';
import { measureDemo } from './demo.mjs';
import { measureNetwork } from './network.mjs';
import { measurePerformance } from './performance.mjs';
import { measureVisualDiff } from './visual-diff.mjs';

/**
 * What came of an artifact's work, before a page is drawn from it.
 *
 * @typedef {object} Measured
 * @property {any} measured What a record keeps.
 * @property {string} [versions] The programs that ran, with their versions.
 * @property {string | null} [served] The folder that was served as plain files.
 * @property {string} [summary] What it comes to, or what to know about it.
 * @property {string | string[]} [review] A picture, or several, for a person to review.
 * @property {string} [video] The path of a video.
 * @property {string | null} [note] Why the video is not an MP4.
 * @property {string[]} [covers] The behaviours that it shows, where these are not all that the form names.
 * @property {boolean} [isPartial] Whether another try could add something.
 * @property {string[]} [failures] What the project printed when something could not be measured.
 */

/**
 * One artifact to make.
 *
 * @typedef {object} Step
 * @property {string} name The artifact.
 * @property {Record<string, any>} form Its form.
 * @property {Record<string, any>} run The run, with what this artifact takes in place of what the others do.
 * @property {() => Promise<Measured>} measure Does its work.
 * @property {boolean} isRun Whether it runs the code of the pull request.
 */

/** What measures each artifact. One that runs code gets a function that prepares the commits. */
const MEASURE = {
	'visual-diff': async ({ form, running }) => measureVisualDiff(await running(), form),
	'code-tour': ({ run, form, getFile }) => measureCodeTour(run, form, getFile),
	architecture: ({ form, running }) => measureArchitecture(form, running),
	contract: ({ run, form, running }) => measureContract(run, form, running),
	performance: async ({ form, running }) => measurePerformance(await running(), form),
	network: async ({ form, running }) => measureNetwork(await running(), form),
	'bug-fix': async ({ form, running, getFile }) => measureBugFix(await running(), form, getFile),
	demo: async ({ form, running }) => measureDemo(await running(form.compare ? SIDES : ['head']), form),
};

/** The order in which artifacts of the same kind are made. */
const ORDER = ['code-tour', 'architecture', 'contract', 'bug-fix', 'network', 'visual-diff', 'performance', 'demo'];

/** Returns the project's own site, when a look has its icon. */
function siteOf(homepage, look) {
	const address = URL.canParse(homepage ?? '') ? new URL(homepage) : null;

	return look?.icon && address?.protocol === 'https:' ? { host: address.hostname, icon: look.icon } : null;
}

/** Returns every `command` that a form holds, at any depth. */
function commandsOf(value, isCommand = false) {
	if (typeof value === 'string') {
		return isCommand ? [value] : [];
	}

	return Object.entries(value ?? {}).flatMap(([key, inner]) => commandsOf(inner, isCommand || key === 'command'));
}

/**
 * Names the programs that ran an artifact. The browser counts only where a reader sees a page or a drawing of it.
 *
 * @param {string} name The artifact.
 * @param {Record<string, any>} form Its form.
 * @param {import('./live.mjs').Live} live The running application.
 * @returns {Promise<string>} The names with their versions.
 */
async function versionsOf(name, form, { browser, run }) {
	const { app, scene } = run;
	const tools = await describeTools(
		[app.build, scene?.start, form.start, app.start, form.prepare, commandsOf(form)].flat(),
		{
			cwd: appDir(run, 'head'),
			env: isolatedEnv(run.dir, app.env),
			limits: limitsOf(run),
		},
	);

	return [
		...(opensPage(name, form) || name === 'demo' ? [`headless Chromium ${browser.version()}`] : []),
		`Node.js ${process.versions.node}`,
		...tools,
	].join(', ');
}

/**
 * Plans the artifacts of a run, those that run no code first.
 *
 * @param {Record<string, any>} settings The run, with the application's final settings, the screen, the scene, the terms and
 *     the sources.
 * @param {Record<string, any>} data The data.
 * @param {object} services
 * @param {(side: string, path: string) => Promise<string | null>} services.getFile Reads a file of a commit.
 * @param {ReturnType<typeof import('./live.mjs').createLive>} services.live The running application.
 * @param {(name: string) => import('../project/find-look.mjs').Look | null} services.lookFor Returns an artifact's look.
 * @returns {Step[]} The artifacts.
 */
export function planArtifacts(settings, data, { getFile, live, lookFor }) {
	const steps = ORDER.filter((name) => data[name]).map((name) => {
		const form = data[name];
		const isRun = runsCode(name, form);
		const look = lookFor(name);
		const scene = isRun ? settings.scene : undefined;
		const run = {
			...settings,
			look,
			site: siteOf(settings.homepage, look),
			app: isRun ? settings.app : null,
			// The files that any artifact adds are in both commits, so each one that runs them can be another with them.
			added: isRun ? settings.added : [],
			screen: isRun ? { ...settings.screen, reason: null } : null,
			scene,
			sources: namedSources([form, scene, settings.terms], settings.sources),
		};
		const measure = async () => {
			let used;
			const running = async (needed) => {
				used = { ...(await live.get(needed)), run };

				return used;
			};
			const made = await MEASURE[name]({ run, form, getFile, running });

			return {
				...made,
				...(used && { versions: await versionsOf(name, form, used), served: servedFolder(run, 'head') }),
			};
		};

		return { name, form, run, measure, isRun };
	});

	return steps.toSorted((one, other) => one.isRun - other.isRun);
}
