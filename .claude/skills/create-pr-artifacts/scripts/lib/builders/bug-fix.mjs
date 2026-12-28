// Builds the page of a bug fix: plays the fault on both commits, and refuses to call it repaired unless the base commit
// has it and the head commit does not.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderBugFix } from '../../render/bug-fix.mjs';
import { VIEWPORTS } from '../browser/capture.mjs';
import { drawContactSheet, toWebp } from '../browser/compare-images.mjs';
import { CliError } from '../core/cli-error.mjs';
import { excerptOf } from '../pull-request/excerpts.mjs';
import { sizeOf } from '../pull-request/screen.mjs';
import { compareRuns } from '../runs/compare-runs.mjs';
import { judgeRuns, selectorsOf } from '../runs/judge-run.mjs';
import { runCase } from '../runs/run-case.mjs';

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

/** Plays one situation, and returns it with what both commits did. */
async function playCase(live, item, services) {
	const outcomes = await runCase(live, item, services, selectorsOf(item.expect));
	const sides = {
		base: judgeRuns(outcomes.base, item.expect, !item.control),
		head: judgeRuns(outcomes.head, item.expect, true),
	};

	requireProof(item, sides);

	return { ...item, ...sides, compared: services.length > 0 ? compareRuns(outcomes) : null };
}

/** Turns the screenshots of a situation into pictures for the page, and saves one of both for a person to review. */
async function drawPictures({ run, browser }, item, number) {
	const size = sizeOf(run.screen);
	const [base, head] = [item.base.outcome.png, item.head.outcome.png];
	const review = join(run.dir, 'review', `bug-fix-${number}.jpg`);
	const canvas = await browser.newPage();

	try {
		const pictures = { base: await toWebp(canvas, base, QUALITY), head: await toWebp(canvas, head, QUALITY) };

		writeFileSync(
			review,
			await drawContactSheet(browser, item.title, [
				{ size, base, head, regions: [], width: VIEWPORTS[size].width },
			]),
		);

		return { pictures: { ...pictures, width: VIEWPORTS[size].width }, review };
	} finally {
		await canvas.close();
	}
}

/**
 * Builds the page.
 *
 * @param {import('./live.mjs').Live} live The running application.
 * @param {Record<string, any>} data The filled-in form.
 * @param {(side: string, path: string) => Promise<string>} getFile Reads a file of a commit.
 * @returns {Promise<{ html: string, review: string[], summary: string }>} The page, the pictures for a person to review, and
 *     what was proved.
 * @throws {CliError} When the base commit does not have the fault, or the head commit still does.
 */
export async function buildBugFix(live, { files = [], services = [], cases, cause, fix, guard, ...texts }, getFile) {
	const { run } = live;
	const quote = async (place, side) => {
		const { rows } = excerptOf(await getFile(side, place.file), place.lines, new Set());

		return { ...place, side, code: rows.map(({ text }) => text).join('\n') };
	};
	const code = {
		cause: await quote(cause, 'base'),
		fix: await quote(fix, 'head'),
		guard: guard && (await quote(guard, 'head')),
	};
	const played = [];
	const review = [];

	for (const [index, item] of cases.entries()) {
		const shown = await playCase(live, item, services);

		if (shown.head.outcome.png) {
			const drawn = await drawPictures(live, shown, index + 1);

			review.push(drawn.review);
			shown.pictures = drawn.pictures;
		}

		played.push(shown);
	}

	return {
		html: renderBugFix(run, { ...texts, ...code, files, services, cases: played }),
		review,
		summary: played
			.map(({ title, control, base, head }) =>
				control
					? `"${title}": right on both commits`
					: `"${title}": wrong in ${base.wrong} of ${base.runs} runs before, right in all ${head.runs} after`,
			)
			.join('; '),
	};
}
