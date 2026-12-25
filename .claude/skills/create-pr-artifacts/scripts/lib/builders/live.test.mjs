import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createLive } from './live.mjs';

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

	it('serves a demo with settings of its own, beside the application, and stops both', async () => {
		const events = [];
		const seen = [];
		const services = fakeServices(events);
		const run = { ...RUN, app: { start: 'serve', env: { A: '1' } } };
		const live = createLive(run, {
			...services,
			serveSide: (settings, side) => {
				seen.push(settings.app);

				return services.serveSide(settings, side);
			},
		});
		const shared = await live.get();
		const own = shared.withOwn({ env: { B: '2' }, start: 'host' });

		assert.equal(shared.withOwn({}), shared);
		await shared.urlOf('head');
		await own.urlOf('head');
		assert.deepEqual(seen, [run.app, { start: 'host', env: { A: '1', B: '2' } }]);
		assert.deepEqual([own.run.app, own.usesServiceWorkers], [seen[1], true]);
		assert.deepEqual([shared.run.app, shared.usesServiceWorkers], [run.app, undefined]);
		assert.equal(shared.withOwn({ env: { B: '2' } }).usesServiceWorkers, false);
		assert.equal(shared.withOwn({ env: { B: '2' } }).run.app.start, 'serve');
		await live.stop();
		assert.equal(events.filter((event) => event === 'head stopped').length, 2);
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
