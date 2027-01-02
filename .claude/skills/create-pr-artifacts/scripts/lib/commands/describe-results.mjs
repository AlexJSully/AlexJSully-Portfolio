// Says how each artifact of a run went, and what to do next.
import { statSync } from 'node:fs';
import { basename } from 'node:path';
import { describeWaiting } from '../audit/audit.mjs';
import { describeMemory } from '../core/processes/heavy-work.mjs';
import { SAFETY, clock } from '../core/run-state.mjs';
import { settle } from '../pull-request/applicability.mjs';
import { describeScreen } from '../pull-request/screen.mjs';

/** Says which artifacts show each behaviour of the change, so that one which nobody sees stands out. */
function describeCoverage({ change, results }) {
	const all = Object.entries(results);

	// Until everything is built, a behaviour without an artifact says nothing.
	if (all.some(([, { status }]) => status === 'stopped')) {
		return [];
	}

	const lines = change.behaviours.map(({ id }) => {
		const shownBy = all.filter(([, { covers = [] }]) => covers.includes(id)).map(([name]) => name);

		return `- ${id}: ${shownBy.join(', ') || 'no artifact shows it. Add it to one, or tell the user why none can'}`;
	});

	return ['', 'What shows each behaviour:', ...lines];
}

/** Says that an architecture which could have shown the change is not there, since a reader of a large change misses it most. */
function describeMissingArchitecture({ verdicts, results }) {
	const { status, reason } = results.architecture ?? {};

	return verdicts.architecture?.applies && ['skipped', 'failed'].includes(status)
		? [`Begin your final message with this: there is no architecture artifact, because: ${reason}`, '']
		: [];
}

/** Lists the artifacts that were never offered, each with its reason. */
function describeNotOffered({ verdicts, results, change, measuredCalls }) {
	const lines = Object.entries(settle(verdicts, change, measuredCalls))
		.filter(([name, { applies, ruledOut }]) => !applies && !ruledOut && !results[name])
		.map(([name, { reason }]) => `- ${name}: ${reason}`);

	return lines.length > 0 ? ['', 'Not offered:', ...lines] : [];
}

/** Says how the finished artifacts get to the pull request, which takes a yes from the user right before. */
function describePublishing({ dir, publish }) {
	const wish = publish ? 'The user wants these on the pull request. ' : '';
	const after = publish ? ' Then give them the links, and go on with the rest of what they asked for.' : '';

	return `${wish}Once every picture is right, and nothing above has to be corrected, run: publish --run "${dir}"\nIt changes nothing yet, and prints what to ask the user.${after}`;
}

/** Returns the line that names a result and why it ended so. */
function listReason([name, { reason }]) {
	return `- ${name}: ${reason}`;
}

/**
 * Describes the results for a person.
 *
 * @param {Record<string, any>} run The run.
 * @returns {string} One line per artifact, then what to do next.
 */
export function describeResults(run) {
	const minutes = (clock(run).ms / 60_000).toFixed(1);
	const all = Object.entries(run.results);
	const size = (file) => `${Math.ceil(statSync(file).size / 1000)} kB`;
	const of = (status) => all.filter(([, result]) => result.status === status);
	const isAsked = ([name]) => run.verdicts[name]?.asked;
	const others = (status) => of(status).filter((entry) => !isAsked(entry));
	const skipped = Object.groupBy(others('skipped'), ([, { chosen }]) => (chosen ? 'chosen' : 'unable'));
	const ruledOut = Object.keys(run.verdicts).filter((name) => run.verdicts[name].ruledOut);
	const lines = [];

	for (const [name, { file, video, reason }] of of('ready')) {
		const attached = video ? `, with ${basename(video)} (${size(video)})` : '';

		lines.push(`- ${name}: ${file} (${size(file)}${attached})${reason ? `; ${reason}` : ''}`);
	}

	const waiting = describeWaiting(run);
	const sections = [
		...describeMissingArchitecture(run),
		...waiting,
		...(waiting.length > 0 ? [''] : []),
		`Ready (${lines.length}):`,
		...(lines.length > 0 ? lines : ['- nothing']),
	];

	for (const [results, heading] of [
		[[...of('skipped'), ...of('failed')].filter(isAsked), 'You asked for this, but it was not made:'],
		[skipped.chosen ?? [], 'Skipped, as the data says:'],
		[skipped.unable ?? [], 'Could not be made:'],
		[others('failed'), 'Failed, which is a fault in this skill:'],
	]) {
		const entries = results.map(listReason);

		sections.push(...(entries.length > 0 ? ['', heading, ...entries] : []));
	}

	if (of('stopped').length > 0) {
		sections.push(
			'',
			'Stopped, because memory is low:',
			...of('stopped').map(listReason),
			'What is ready stays ready. Tell the user, and ask them to close programs that they do not need. Run build again only once they say so.',
		);
	}

	const failures = all.flatMap(([name, result]) => (result.failures ?? []).map((failure) => `- ${name}: ${failure}`));

	if (failures.length > 0) {
		sections.push('', 'Not measured, with all that was printed:', ...failures);
	}

	sections.push(...describeNotOffered(run));

	if (ruledOut.length > 0) {
		sections.push('', `Left out, as you asked: ${ruledOut.join(', ')}.`);
	}

	sections.push(...describeCoverage(run));

	if (run.screen) {
		sections.push('', describeScreen(run.screen));
	}

	if (run.look) {
		sections.push('', run.look);
	}

	if (run.questions?.length > 0) {
		sections.push('', 'Answer these once, for yourself:', ...run.questions.map((question) => `- ${question}`));
	}

	const pictures = all.flatMap(([, { review, reused, isRedrawn }]) =>
		review && !reused && !isRedrawn ? review : [],
	);

	if (pictures.length > 0) {
		sections.push('', 'Look at each of these once:', ...pictures.map((file) => `- ${file}`));
	}

	if (of('ready').length > 0 && waiting.length === 0 && of('stopped').length === 0) {
		sections.push('', describePublishing(run));
	}

	return [
		...sections,
		'',
		`Time worked since collect, without waiting for the user: ${minutes} minutes.`,
		...(run.memory ? [describeMemory(run.memory)] : []),
		'',
		SAFETY,
	].join('\n');
}
