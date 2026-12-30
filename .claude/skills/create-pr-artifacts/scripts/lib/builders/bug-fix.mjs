// Plays a fault on both commits, refuses to call it repaired unless the base commit has it and the head commit does not,
// and draws the page.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderBugFix } from '../../render/bug-fix.mjs';
import { VIEWPORTS } from '../browser/capture.mjs';
import { drawContactSheet, toWebp } from '../browser/compare-images.mjs';
import { CliError } from '../core/cli-error.mjs';
import { excerptOf, sharedStretch } from '../pull-request/excerpts.mjs';
import { sizeOf } from '../pull-request/screen.mjs';
import { compareRuns } from '../runs/compare-runs.mjs';
import { judgeRuns, selectorsOf } from '../runs/judge-run.mjs';
import { runCase, toRecord } from '../runs/run-case.mjs';
import { requireTaken } from '../runs/stand-in.mjs';

/** Quality of the pictures, of which there are at most two in each situation. */
const QUALITY = 0.8;

/** The most characters of what came out that a refusal quotes. */
const MOST_QUOTED = 600;

/** Says what a run did not meet. */
function describeWrong({ checks, outcome }) {
	const unmet = checks.filter(({ isMet }) => !isMet).map(({ say }) => say);

	return `Not met: ${unmet.join('; ')}. It came to:\n${outcome.text.slice(0, MOST_QUOTED)}`;
}

/** Refuses a situation that does not prove what it is there for. */
function requireProof({ title, control }, { base, head }) {
	if (head.wrong > 0) {
		throw new CliError(
			`"${title}" is wrong on the head commit in ${head.wrong} of ${head.runs} runs. Correct \`expect\`, or tell the user that the change does not repair it. ${describeWrong(head)}`,
		);
	}

	if (control && base.wrong > 0) {
		throw new CliError(
			`"${title}" is a \`control\`, and was wrong on the base commit. Give it \`covers\` in place of \`control\`, or correct it. ${describeWrong(base)}`,
		);
	}

	if (!control && base.wrong === 0) {
		throw new CliError(
			`"${title}" is right on the base commit too, so it does not show the fault. Play what the person did who met it. It came to:\n${base.outcome.text.slice(0, MOST_QUOTED)}`,
		);
	}
}

/** Plays one situation, and returns what both commits did. */
async function playCase(live, item, services, taken) {
	const outcomes = await runCase(live, item, services, selectorsOf(item.expect), taken);
	const sides = {
		base: judgeRuns(outcomes.base, item.expect),
		head: judgeRuns(outcomes.head, item.expect),
	};

	requireProof(item, sides);

	return { ...sides, compared: services.length > 0 ? toRecord(compareRuns(outcomes)) : null };
}

/** Turns the screenshots of a situation into pictures for the page, and saves one of both for a person to review. */
async function drawPictures({ run, browser }, title, sides, number) {
	const size = sizeOf(run.screen);
	const [base, head] = [sides.base.outcome.png, sides.head.outcome.png];
	const review = join(run.dir, 'review', `bug-fix-${number}.jpg`);
	const canvas = await browser.newPage();

	try {
		const pictures = { base: await toWebp(canvas, base, QUALITY), head: await toWebp(canvas, head, QUALITY) };

		writeFileSync(
			review,
			await drawContactSheet(browser, title, [{ size, base, head, regions: [], width: VIEWPORTS[size].width }]),
		);

		return { pictures: { ...pictures, width: VIEWPORTS[size].width }, review };
	} finally {
		await canvas.close();
	}
}

/**
 * Plays every situation, and reads the code of the cause, the fix and the test.
 *
 * @param {import('./live.mjs').Live} live The running application.
 * @param {Record<string, any>} form The filled-in form.
 * @param {(side: string, path: string) => Promise<string>} getFile Reads a file of a commit.
 * @returns {Promise<{ measured: { code: Record<'cause' | 'fix' | 'guard', string | null>, isOneStretch: boolean, cases: object[] }, review: string[], summary: string }>}
 *     What a record keeps, the pictures for a person to review, and what was proved.
 * @throws {CliError} When a situation cannot be played, or does not prove what it is there for.
 */
export async function measureBugFix(live, { services = [], cases, cause, fix, guard }, getFile) {
	const quote = async (place, side) =>
		excerptOf(await getFile(side, place.file), place.lines, new Set())
			.rows.map(({ text }) => text)
			.join('\n');
	const code = {
		cause: await quote(cause, 'base'),
		fix: await quote(fix, 'head'),
		guard: guard ? await quote(guard, 'head') : null,
	};
	const played = [];
	const review = [];
	const taken = new Set();

	for (const [index, item] of cases.entries()) {
		const { title } = item;
		const sides = await playCase(live, item, services, taken);
		const drawn = sides.head.outcome.png ? await drawPictures(live, title, sides, index + 1) : null;

		if (drawn) {
			review.push(drawn.review);
		}

		played.push({ title, ...toRecord(sides), pictures: drawn?.pictures ?? null });
	}

	requireTaken([...services, ...cases], taken);

	return {
		measured: {
			code,
			isOneStretch:
				cause.file === fix.file && sharedStretch(live.run.files, fix.file, cause.lines, fix.lines) !== null,
			cases: played,
		},
		review,
		summary: played
			.map(({ title, base, head }, index) =>
				cases[index].control
					? `"${title}": right on both commits`
					: `"${title}": wrong in ${base.wrong} of ${base.runs} runs before, right in all ${head.runs} after`,
			)
			.join('; '),
	};
}

/**
 * Draws the page.
 *
 * @param {Record<string, any>} pr What the page needs to know about the pull request.
 * @param {Record<string, any>} form The filled-in form.
 * @param {Awaited<ReturnType<typeof measureBugFix>>['measured']} measured What the record kept.
 * @returns {string} HTML.
 */
export function drawBugFix(
	pr,
	{ files = [], services = [], cause, fix, guard, ...form },
	{ code, isOneStretch, cases },
) {
	return renderBugFix(pr, {
		...form,
		files,
		services,
		isOneStretch,
		cause: { ...cause, side: 'base', code: code.cause },
		fix: { ...fix, side: 'head', code: code.fix },
		guard: guard && { ...guard, side: 'head', code: code.guard },
		cases: form.cases.map((item, index) => ({ ...item, ...cases[index] })),
	});
}
