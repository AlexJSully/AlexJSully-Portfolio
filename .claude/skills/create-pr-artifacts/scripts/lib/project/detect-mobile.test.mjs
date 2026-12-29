import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isMobileApp } from './detect-mobile.mjs';

const EXPO = { dependencies: { expo: '55.0.0', 'react-native': '0.85.0', 'react-native-web': '0.22.0' } };
const FLUTTER = 'name: courier\ndependencies:\n  flutter:\n    sdk: flutter\n';

/** Decides about a repository given as a map of paths to contents, in which an object is JSON. */
const isMobile = (files, changed) =>
	isMobileApp({
		paths: Object.keys(files),
		changed,
		readFile: async (path) => {
			const text = files[path] ?? null;

			return text && typeof text === 'object' ? JSON.stringify(text) : text;
		},
	});

describe('isMobileApp', () => {
	for (const [what, files, expected] of [
		[
			'an Expo app that is only previewed on the web',
			{ 'package.json': { ...EXPO, scripts: { web: 'expo start --web' } } },
			true,
		],
		['a React Native app', { 'package.json': { dependencies: { 'react-native': '0.85.0' } } }, true],
		[
			'an Expo app that is exported for the web',
			{ 'package.json': { ...EXPO, scripts: { build: 'expo export --platform web' } } },
			false,
		],
		[
			'an Expo app for every platform it can',
			{ 'package.json': { ...EXPO, scripts: { build: 'npx expo export' } } },
			false,
		],
		[
			'an Expo app that is exported for phones alone',
			{ 'package.json': { ...EXPO, scripts: { build: 'expo export -p ios' } } },
			true,
		],
		[
			'a React Native app that is also a desktop one',
			{ 'package.json': { dependencies: { 'react-native': '1', 'react-native-windows': '1' } } },
			false,
		],
		[
			'a library for React Native',
			{ 'package.json': { peerDependencies: { 'react-native': '*' }, devDependencies: { 'react-native': '1' } } },
			false,
		],
		['a website', { 'package.json': { dependencies: { next: '16.0.0' } } }, false],
		['a Flutter app for phones', { 'pubspec.yaml': FLUTTER, 'android/build.gradle': '', 'ios/Podfile': '' }, true],
		[
			'a Flutter app with a web page',
			{ 'pubspec.yaml': FLUTTER, 'android/build.gradle': '', 'web/index.html': '' },
			false,
		],
		['a Flutter package', { 'pubspec.yaml': FLUTTER }, false],
		['a project without either file', { 'main.go': '' }, false],
	]) {
		it(`says ${expected ? 'yes' : 'no'} to ${what}`, async () =>
			assert.equal(await isMobile({ 'src/a.tsx': '', ...files }, ['src/a.tsx']), expected));
	}

	it('decides by the project that most of the changed files are in, so that an app beside a website says nothing about it', async () => {
		const files = {
			'package.json': { scripts: { build: 'turbo build' } },
			'apps/phone/package.json': EXPO,
			'apps/phone/a.tsx': '',
			'apps/site/package.json': { dependencies: { next: '16.0.0' } },
			'apps/site/a.tsx': '',
			'apps/site/b.tsx': '',
		};

		assert.equal(await isMobile(files, ['apps/site/a.tsx']), false);
		assert.equal(await isMobile(files, ['apps/phone/a.tsx']), true);
		assert.equal(await isMobile(files, ['apps/phone/a.tsx', 'apps/site/a.tsx', 'apps/site/b.tsx']), false);
	});

	it('gives no answer from a file that is not valid', async () =>
		assert.equal(await isMobile({ 'package.json': '{', 'a.tsx': '' }, ['a.tsx']), false));
});
