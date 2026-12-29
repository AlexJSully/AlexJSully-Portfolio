#!/usr/bin/env node
// Scans the packages that a skill installs on the computers of its users: their signatures, their known problems, what
// they run when they are installed, their licences and their age. The maintainer runs it before a version ships, and no
// command of a skill does. It asks npm, installs into a temporary folder and runs none of the packages.
//
// Run with no arguments. It changes nothing in the repository: after a clean scan, write its date into the list.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { LIST, checkThirdParty, lockedPackages } from './third-party.mjs';

/** The least age of a version, so that a harmful one had time to be found. */
export const LEAST_DAYS = 14;

/** What npm runs on its own when it installs a package. */
const INSTALL_SCRIPTS = ['preinstall', 'install', 'postinstall'];

const DAY_MS = 86_400_000;

/**
 * Judges one installed package.
 *
 * @param {object} entry Its entry in the list.
 * @param {{ manifest: Record<string, any>, published: string }} found Its own manifest, and when it was published.
 * @param {Date} now The time of the scan.
 * @returns {string[]} What is wrong with it.
 */
export function judge({ name, version, licence }, { manifest, published }, now) {
	const scripts = INSTALL_SCRIPTS.filter((script) => manifest.scripts?.[script]);
	const days = Math.floor((now - new Date(published)) / DAY_MS);

	return [
		...(manifest.version === version ? [] : [`${name} is ${manifest.version}, and the list says ${version}`]),
		...(manifest.license === licence ? [] : [`${name} has the licence ${manifest.license}, not ${licence}`]),
		...(scripts.length > 0 ? [`${name} runs ${scripts.join(' and ')} when it is installed`] : []),
		...(days >= LEAST_DAYS ? [] : [`${name} ${version} is ${days} days old, and ${LEAST_DAYS} are the least`]),
	];
}

/**
 * Judges the answers of npm about all packages at once.
 *
 * @param {number} count How many packages are installed.
 * @param {{ invalid?: object[], missing?: object[], verified?: object[] }} signatures What `npm audit signatures` says.
 * @param {{ metadata: { vulnerabilities: { total: number } }, vulnerabilities: object }} audit What `npm audit` says.
 * @returns {string[]} What is wrong.
 */
export function judgeAll(count, { invalid = [], missing = [] }, { metadata, vulnerabilities }) {
	const names = (packages) => packages.map(({ name }) => name).join(', ');

	return [
		...(count > 0 ? [] : ['no package was installed, so none was scanned']),
		...(invalid.length > 0 ? [`the signature of ${names(invalid)} is not valid`] : []),
		...(missing.length > 0 ? [`${names(missing)} has no signature`] : []),
		...(metadata.vulnerabilities.total > 0
			? [`${Object.keys(vulnerabilities).join(', ')} has known problems; run npm audit there to read them`]
			: []),
	];
}

/** Runs npm and returns the JSON that it prints. It exits with 1 where an audit finds something, and prints that too. */
function askNpm(cwd, ...args) {
	const { stdout, stderr, error } = spawnSync('npm', [...args, '--json'], { cwd, encoding: 'utf8' });

	if (error || !stdout.trim()) {
		throw new Error(`npm ${args.join(' ')} gave no answer: ${error?.message ?? stderr.trim()}`);
	}

	const answer = JSON.parse(stdout);

	if (answer.error) {
		throw new Error(`npm ${args.join(' ')} failed: ${answer.error.summary ?? JSON.stringify(answer.error)}`);
	}

	return answer;
}

/** Installs the packages of a skill into a temporary folder, scans them, and returns what is wrong. */
function scan(root) {
	const source = join(root, dirname(LIST));
	const list = JSON.parse(readFileSync(join(root, LIST), 'utf8'));
	const packages = lockedPackages(JSON.parse(readFileSync(join(source, 'package-lock.json'), 'utf8')));
	const dir = mkdtempSync(join(tmpdir(), 'scan-packages-'));

	try {
		['package.json', 'package-lock.json'].forEach((file) => copyFileSync(join(source, file), join(dir, file)));

		const { status, stderr } = spawnSync('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], {
			cwd: dir,
			encoding: 'utf8',
		});

		if (status !== 0) {
			throw new Error(`npm ci failed:\n${stderr.trim()}`);
		}

		return [
			...checkThirdParty(root),
			...judgeAll(packages.length, askNpm(dir, 'audit', 'signatures'), askNpm(dir, 'audit')),
			...packages.flatMap(({ name, version }) => {
				const manifest = JSON.parse(readFileSync(join(dir, 'node_modules', name, 'package.json'), 'utf8'));
				const entry = list.find((each) => each.name === name);

				return entry
					? judge(entry, { manifest, published: askNpm(dir, 'view', name, 'time')[version] }, new Date())
					: [];
			}),
		];
	} finally {
		rmSync(dir, { recursive: true });
	}
}

/** Scans every skill that installs something, and prints what came out. */
function main() {
	const skills = resolve(import.meta.dirname, '..', 'skills');

	for (const name of readdirSync(skills).filter((skill) => existsSync(join(skills, skill, LIST)))) {
		const problems = scan(join(skills, name));

		console.log(
			problems.length > 0
				? `FAIL ${name}\n- ${problems.join('\n- ')}`
				: `ok   ${name}: nothing found. Write today's date into "scan" of each package in ${LIST}.`,
		);
		process.exitCode = problems.length > 0 ? 1 : process.exitCode;
	}
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
	main();
}
