import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createLive, inScene, pagesOf, stopSites, withOwn } from './live.mjs';

const RUN = { trusted: true, author: 'sam', workedMs: 0, lastActiveAt: Date.now() };
const READY = { base: { state: 'ready' }, head: { state: 'ready' } };

/** Replaces the browser and the sites, and records what was started and stopped. */
function fakeServices(events, overrides = {}) {
	return {
		openBrowser: async () => ({ close: async () => events.push('browser closed') }),
		ensurePrepared: async () => READY,
		serveSide: async (_run, side) => {
			events.push(`${side} started`);

			return { url: `http://localhost/${side}`, stop: async () => events.push(`${side} stopped`) };
		},
		...overrides,
	};
}

describe('createLive', () => {
	it('starts each site once, on first use, and stops everything', async () => {
		const events = [];
		const live = createLive(RUN, fakeServices(events));
		const first = await live.get();
		const second = await live.get();

		assert.deepEqual(events, []);
		assert.equal(await first.urlOf('head'), await second.urlOf('head'));
		assert.deepEqual(events, ['head started']);
		await live.stop();
		assert.deepEqual(events.toSorted(), ['browser closed', 'head started', 'head stopped']);
	});

	it('starts nothing with too little memory, and closes the browser when memory runs low', async () => {
		const events = [];
		const stops = [];
		let hasRoom = false;
		const memory = {
			require: () => {
				if (!hasRoom) {
					throw new Error('too little memory');
				}
			},
			onLow: (stop) => stops.push(stop),
		};
		const live = createLive(RUN, { ...fakeServices(events), memory });

		await assert.rejects(live.get(), /too little memory/);
		assert.deepEqual(stops, []);

		hasRoom = true;
		await live.get();
		await Promise.all(stops.map((stop) => stop()));
		assert.deepEqual(events, ['browser closed']);
	});

	it('stops the servers that artifacts share before a demo starts its own, and starts them again when asked', async () => {
		const events = [];
		const live = createLive({ ...RUN, app: { start: 'serve', env: {} } }, fakeServices(events));
		const shared = await live.get();
		const sites = [];
		const own = withOwn(shared, { start: 'host' }, sites);

		await Promise.all([shared.urlOf('base'), shared.urlOf('head')]);
		assert.equal(events.filter((event) => event.endsWith('stopped')).length, 0);
		await Promise.all([own.urlOf('base'), own.urlOf('head')]);
		assert.deepEqual(
			events.slice(2).map((event) => event.split(' ')[1]),
			['stopped', 'stopped', 'started', 'started'],
		);
		await stopSites(sites);
		await shared.urlOf('head');
		assert.equal(events.at(-1), 'head started');
		await live.stop();
		assert.equal(events.filter((event) => event.endsWith('stopped')).length, 5);
	});

	it('serves a demo with settings of its own, and leaves those of the application as they are', async () => {
		const events = [];
		const seen = [];
		const services = fakeServices(events);
		const run = { ...RUN, app: { start: 'serve', env: { A: '1' } } };
		const live = createLive(run, {
			...services,
			serveSide: (settings, side) => {
				seen.push([settings.app, settings.requiresStart]);

				return services.serveSide(settings, side);
			},
		});
		const shared = await live.get();
		const sites = [];
		const own = withOwn(shared, { env: { B: '2' }, start: 'host' }, sites);

		await shared.urlOf('head');
		await own.urlOf('head');
		await own.urlOf('head');
		assert.deepEqual(seen, [
			[run.app, undefined],
			[{ start: 'host', env: { A: '1', B: '2' } }, true],
		]);
		assert.equal(own.usesServiceWorkers, true);
		assert.deepEqual([shared.run.app, shared.usesServiceWorkers], [run.app, undefined]);
		await stopSites(sites);
		await live.stop();
		assert.equal(events.filter((event) => event === 'head stopped').length, 2);
	});

	it('starts another server for a demo that adds or prepares something, with the command of the application', async () => {
		const events = [];
		const live = createLive({ ...RUN, app: { start: 'serve', env: {} } }, fakeServices(events));
		const shared = await live.get();
		const sites = [];

		assert.equal(withOwn(shared, {}, sites), shared);
		await shared.urlOf('head');

		for (const data of [{ env: { B: '2' } }, { prepare: ['seed'] }, { files: [{ path: 'a', text: 'a' }] }]) {
			const own = withOwn(shared, data, sites);

			await own.urlOf('head');
			assert.deepEqual([own.run.app.start, own.usesServiceWorkers], ['serve', false]);
		}

		assert.equal(events.filter((event) => event === 'head started').length, 4);
		await stopSites(sites);
		await live.stop();
	});

	it('serves the scene with a command of its own once for every artifact, and the application as usual', async () => {
		const events = [];
		const seen = [];
		const services = fakeServices(events);
		const run = { ...RUN, app: { start: 'serve', env: {} }, scene: { about: 'x', start: 'serve --hooks' } };
		const live = createLive(run, {
			...services,
			serveSide: (settings, side) => {
				seen.push(settings.app.start);

				return services.serveSide(settings, side);
			},
		});
		const shared = await live.get();
		const sites = [];

		await shared.urlOf('head');
		await inScene(shared).urlOf('head');
		await withOwn(shared, {}, sites).urlOf('head');
		await withOwn(shared, { prepare: ['seed'] }, sites).urlOf('head');
		assert.deepEqual(seen, ['serve', 'serve --hooks', 'serve --hooks']);
		await stopSites(sites);
		await live.stop();
		assert.equal(events.filter((event) => event === 'head stopped').length, 3);
	});

	it('finds what serves a page: the application, else the scene, else nothing', async () => {
		const liveWith = (start, scene) => {
			const run = { ...RUN, dir: '/nowhere', app: { kind: 'node', dir: '', start, env: {} }, scene };

			return createLive(run, fakeServices([])).get();
		};
		const scene = { about: 'x', start: 'serve --hooks' };
		const both = await liveWith('serve', scene);
		const sceneOnly = await liveWith(null, scene);

		assert.equal(pagesOf(both), both);
		assert.equal(pagesOf(sceneOnly).urlOf, sceneOnly.sceneUrlOf);
		assert.equal(pagesOf(await liveWith(null, { about: 'x' })), null);
	});

	it('needs only the commits that an artifact shows', async () => {
		const failed = { state: 'failed', reason: 'base did not build' };
		const live = createLive(RUN, fakeServices([], { ensurePrepared: async () => ({ ...READY, base: failed }) }));

		const { urlOf, failureOf, lacksProject } = await live.get(['head']);

		assert.equal(await urlOf('head'), 'http://localhost/head');
		assert.deepEqual([failureOf('base'), failureOf('head')], ['base did not build', null]);
		assert.deepEqual([lacksProject('base'), lacksProject('head')], [false, false]);
		await assert.rejects(live.get(), /base did not build/);
		await live.stop();
	});

	it('tells a commit without the project from one that did not build', async () => {
		const missing = { state: 'failed', reason: 'the base commit has no folder app', isMissing: true };
		const live = createLive(RUN, fakeServices([], { ensurePrepared: async () => ({ ...READY, base: missing }) }));

		assert.equal((await live.get(['head'])).lacksProject('base'), true);
		await live.stop();
	});

	it('starts nothing without approval, a browser, or a build that worked', async () => {
		const never = () => assert.fail('this must not run');
		const reasons = [
			[{ ...RUN, trusted: false }, { openBrowser: never }, /has not approved running code by sam/],
			[RUN, { openBrowser: async () => null, ensurePrepared: never }, /browser is not installed/],
			[
				RUN,
				{ ensurePrepared: async () => ({ ...READY, head: { state: 'failed', reason: 'no' } }) },
				/^CliError: no$/,
			],
		];

		for (const [run, overrides, message] of reasons) {
			const live = createLive(run, fakeServices([], { ...overrides, serveSide: never }));

			await assert.rejects(live.get(), message);
			await live.stop();
		}
	});
});
