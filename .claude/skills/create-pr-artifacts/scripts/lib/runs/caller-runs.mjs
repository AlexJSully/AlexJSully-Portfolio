// What the contract runs of the code of a caller, and whether a run ended with an error.
import { listOf } from '../pull-request/forms/checker.mjs';

/**
 * What the code of a caller gave.
 *
 * @typedef {{ text: string, exit?: number | null, statuses?: number[] }} Given
 */

/**
 * Returns whether a run ended with an error: the exit code of a command, or an answer that is none or reports one.
 *
 * @param {Given} given What came out.
 * @returns {boolean} Whether it did.
 */
export const endsInError = ({ exit, statuses = [] }) =>
	exit === undefined ? statuses.some((status) => status === 0 || status >= 400) : exit !== 0;

/**
 * Returns what an outcome runs.
 *
 * @param {Record<string, any>} [outcome] The outcome of the form.
 * @returns {{ command?: string, requests?: object[], answers: object[] }[]} The unchanged code, and the edited one.
 */
export const playsOf = (outcome) =>
	[outcome?.unchanged, outcome?.edited].filter(Boolean).map((item) => ({ ...item, answers: listOf(item.answers) }));
