// Works out from a commit's files whether the project that a pull request changes is an app for phones.
import { posix } from 'node:path';
import { folderOf, foldersAbove, parseManifest } from './detect-app.mjs';

/** Files that describe a project which can be an app for phones. */
const MANIFESTS = ['package.json', 'pubspec.yaml'];

/** Packages with which the same project is also an application for desktops or a website. */
const OTHER_PLATFORMS = ['react-native-windows', 'react-native-macos', 'electron', 'next', '@tauri-apps/api'];

/** A script that makes files for the web. Expo exports for every platform unless it is told which. */
const EXPORTS_WEB = /\bexpo\s+export(?::web\b|(?![^;&|]*(?:-p|--platform)[\s=]+(?:ios|android)\b))/;

/** Folders that hold the parts of a Flutter app for one platform. */
const PHONE_FOLDERS = ['android', 'ios'];
const OTHER_FOLDERS = ['web', 'macos', 'windows', 'linux'];

/** Returns whether a `package.json` is that of an app for phones alone. */
function isReactNative(text) {
	const { dependencies = {}, devDependencies = {}, scripts = {} } = parseManifest(text);
	const needs = (name) => Object.hasOwn(dependencies, name);

	return (
		(needs('expo') || needs('react-native')) &&
		!OTHER_PLATFORMS.some((name) => needs(name) || Object.hasOwn(devDependencies, name)) &&
		!Object.values(scripts).some((script) => EXPORTS_WEB.test(script))
	);
}

/** Returns whether a `pubspec.yaml` is that of an app for phones alone, from the folders beside it. */
function isFlutter(text, dir, paths) {
	const hasFolder = (name) => paths.some((path) => path.startsWith(`${posix.join(dir, name)}/`));

	return /^\s+sdk:\s*flutter\b/m.test(text ?? '') && PHONE_FOLDERS.some(hasFolder) && !OTHER_FOLDERS.some(hasFolder);
}

/**
 * Decides whether the project that most of the changed files belong to is an app for phones. One that also ships for the
 * web or for desktops is not, and neither is one that leaves a doubt.
 *
 * @param {object} input
 * @param {string[]} input.paths Every file of the head commit.
 * @param {string[]} input.changed Changed files.
 * @param {(path: string) => Promise<string | null>} input.readFile Reads a file of the head commit.
 * @returns {Promise<boolean>} Whether it is.
 */
export async function isMobileApp({ paths, changed, readFile }) {
	const present = new Set(paths);
	const manifestsIn = (dir) => MANIFESTS.map((name) => posix.join(dir, name)).filter((path) => present.has(path));
	const found = changed.flatMap(
		(path) =>
			foldersAbove(folderOf(path))
				.map((dir) => manifestsIn(dir)[0])
				.find(Boolean) ?? [],
	);
	const [most] = Object.entries(Object.groupBy(found, (path) => path)).sort(([, a], [, b]) => b.length - a.length);

	if (!most) {
		return false;
	}

	const [manifest] = most;
	const text = await readFile(manifest);

	return posix.basename(manifest) === 'package.json'
		? isReactNative(text)
		: isFlutter(text, folderOf(manifest), paths);
}
