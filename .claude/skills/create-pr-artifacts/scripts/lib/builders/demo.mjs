// Builds the demo: one video of a page or a terminal, with the text beside it.
import { copyFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderDemo } from '../../render/demo.mjs';
import { describeStep, describeStored } from '../browser/capture.mjs';
import {
	FULL,
	PANE,
	drawFrames,
	joinRecordings,
	recordCommand,
	recordPage,
	replayTerminals,
	toPublishedVideo,
} from '../browser/record-demo.mjs';
import { CliError } from '../core/cli-error.mjs';
import { SIDES, isolatedEnv, sideDir } from '../project/workspace.mjs';

/** Returns the step that a recording could not do, if there is one. */
function failedStep({ steps }) {
	return steps.find(({ status }) => status === 'failed');
}

/** Throws when head could not follow the steps, since there is then nothing to show. */
function requireSteps(recording) {
	const failed = failedStep(recording);

	if (failed) {
		throw new CliError(`head could not do \`${failed.title}\`: ${failed.actual}`);
	}

	return recording;
}

/** Records the page on both commits and joins the recordings, or returns the step that base could not do. */
async function recordBoth({ run, browser, urlOf }, { title, path, steps }, file) {
	const [base, head] = await Promise.all(
		SIDES.map(async (side) =>
			recordPage(browser, `${await urlOf(side)}${path}`, steps, join(run.dir, 'media', `${side}.webm`), PANE),
		),
	);

	requireSteps(head);

	const missing = failedStep(base)?.title;

	if (missing) {
		return { missing };
	}

	const sides = [
		{ label: 'Before', file: base.file },
		{ label: 'After', file: head.file },
	];

	return { seconds: await joinRecordings(browser, title, sides, file), emails: head.emails };
}

/** Records the page on head alone, or beside base when the data asks to compare them. */
async function recordInterface(live, data, file) {
	const { browser, urlOf } = live;
	const both = data.compare ? await recordBoth(live, data, file) : null;
	const compared = both !== null && !both.missing;
	const { seconds, emails } = compared
		? both
		: requireSteps(await recordPage(browser, `${await urlOf('head')}${data.path}`, data.steps, file, FULL));
	const stored = describeStored(data.steps);

	return {
		seconds,
		compared,
		steps: data.steps
			.filter(({ action }) => !['store', 'wait'].includes(action))
			.map((step) => `\`${describeStep(step).replaceAll('`', "'")}\``),
		notes: [
			'The clicks and typing are automated, in a headless browser, against a local copy of the code.',
			...(both?.missing
				? [`The code before the pull request is not shown, because it could not do \`${both.missing}\`.`]
				: []),
			...(emails > 0 ? ['Email addresses are covered with dots.'] : []),
			...(stored ? [stored] : []),
		],
	};
}

/** Runs the command on head, or on both commits, and replays what it printed. */
async function recordTerminal({ run, browser }, { title, command, compare = false }, file) {
	const sides = [];

	for (const side of compare ? SIDES : ['head']) {
		const recording = await recordCommand(command, {
			cwd: join(sideDir(run.dir, side), run.app.dir),
			env: isolatedEnv(run.dir, run.app.env),
			runDir: run.dir,
		});

		sides.push({ label: side === 'base' ? 'Before' : 'After', recording });
	}

	if (sides.every(({ recording }) => recording.pieces.length === 0)) {
		throw new CliError(`\`${command}\` printed nothing`);
	}

	const { seconds, shortened } = await replayTerminals(browser, title, sides, file);
	const hidden = [...new Set(sides.flatMap(({ recording }) => recording.redacted))];
	const codes = sides.map(({ label, recording }) =>
		compare ? `${recording.status} ${label.toLowerCase()}` : recording.status,
	);

	return {
		seconds,
		compared: compare,
		steps: [`\`${command.replaceAll('`', "'")}\` exits with code ${codes.join(' and ')}.`],
		notes: [
			'The command ran, and the video replays the output it printed.',
			...(shortened ? ['Pauses longer than one second are shortened.'] : []),
			...(hidden.length > 0 ? [`Hidden from the output: ${hidden.join(', ')}.`] : []),
		],
	};
}

/**
 * Builds the demo.
 *
 * @param {import('./live.mjs').Live} live The running application.
 * @param {{ title: string, summary: string, kind: 'ui' | 'cli', path?: string, steps?: import('../browser/capture.mjs').Step[], command?: string, compare?: boolean }} data What to show, and
 *     whether base plays beside head.
 * @returns {Promise<{ markdown: string, video: string, review: string, note: string | null }>} The text, the video's
 *     path, a picture of its frames for a person to review, and why it is not an MP4.
 */
export async function buildDemo(live, data) {
	const recording = join(live.run.dir, 'media', 'demo.webm');
	const record = data.kind === 'ui' ? recordInterface : recordTerminal;
	const { seconds, compared, steps, notes } = await record(live, data, recording);
	const out = join(live.run.dir, 'out');
	const review = join(live.run.dir, 'review', 'demo.jpg');
	const { file, note } = await toPublishedVideo(recording, out);
	const name = note ? 'demo.webm' : 'demo.mp4';
	const video = join(out, name);

	writeFileSync(review, await drawFrames(live.browser, recording, seconds));

	if (file !== video) {
		copyFileSync(file, video);
	}

	notes.push(
		`The video is ${Math.round(seconds)} seconds long, silent, and ${Math.ceil(statSync(video).size / 1000)} kB.`,
	);

	const markdown = renderDemo(live.run, {
		title: data.title,
		summary: data.summary,
		compared,
		steps,
		notes,
		video: name,
	});

	return { markdown, video, review, note };
}
