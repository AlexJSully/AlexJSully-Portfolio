// Lets one process at a time do something, among all processes of this computer.
import { randomUUID } from 'node:crypto';
import { linkSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { SELF, isAlive } from './process-table.mjs';

/** How long to wait before looking again whether a lock is free. */
const POLL_MS = 250;

/**
 * Who holds a lock, with what it said about itself.
 *
 * @typedef {import('./process-table.mjs').Identity & Record<string, any>} Holder
 */

/**
 * Waits for a lock. The holder is in a numbered file, and the lock of one that died is taken over.
 *
 * @param {string} path Path of the lock, whose folder exists.
 * @param {{ about?: Record<string, any>, onHeld?: (holder: Holder) => void }} [options] What to say about this holder, and
 *     what to do each time that another one still holds the lock. Throwing there gives up.
 * @returns {Promise<() => void>} How to give the lock up.
 */
export async function lock(path, { about = {}, onHeld = () => {} } = {}) {
	const own = `${path}-${process.pid}-${randomUUID()}`;

	writeFileSync(own, JSON.stringify({ ...about, ...SELF }));

	try {
		for (;;) {
			const { number, holder } = lookAt(path);

			if (holder) {
				onHeld(holder);
			} else if (number !== null && createLink(own, `${path}.${number + 1}`)) {
				return () => rmSync(`${path}.${number + 1}`);
			}

			await sleep(POLL_MS);
		}
	} finally {
		rmSync(own);
	}
}

/**
 * Returns who holds a lock.
 *
 * @param {string} path Path of the lock, whose folder exists.
 * @returns {Holder | null} The holder, or `null` when the lock is free.
 */
export const holderOf = (path) => lookAt(path).holder;

/** Returns the last number of a lock, `null` while it is being given up, and its holder, `null` once that has died. */
function lookAt(path) {
	const prefix = `${basename(path)}.`;
	const numbers = readdirSync(dirname(path))
		.filter((name) => name.startsWith(prefix))
		.map((name) => Number(name.slice(prefix.length)));
	const last = Math.max(-1, ...numbers);

	if (last === -1) {
		return { number: last, holder: null };
	}

	try {
		const holder = JSON.parse(readFileSync(`${path}.${last}`, 'utf8'));

		return { number: last, holder: isAlive(holder) ? holder : null };
	} catch (error) {
		if (error.code === 'ENOENT') {
			return { number: null, holder: null };
		}

		throw error;
	}
}

/** Gives a file a second name, which makes it appear there whole, or returns false when the name is taken. */
function createLink(file, name) {
	try {
		linkSync(file, name);

		return true;
	} catch (error) {
		if (error.code === 'EEXIST') {
			return false;
		}

		throw error;
	}
}
