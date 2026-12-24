/** @jest-environment node */
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const ORIGIN = 'https://site.test';
const RUNTIME_CACHE = 'runtime-cache';
const PRECACHE = 'alexjsully-portfolio';
const source = readFileSync('public/sw.js', 'utf8');

/** The part of an install or fetch event the worker uses. */
interface FakeEvent {
	/** The request being answered, on a fetch event. */
	request?: { method: string; mode: string; url: string };
	/** Takes the answer, on a fetch event. */
	respondWith?: (_response: Promise<Response>) => void;
	/** Takes work the browser keeps the worker alive for. */
	waitUntil: (_work: Promise<unknown>) => void;
}

/** One cache, keyed by absolute URL, which lists its keys in the order they were last stored as browsers do. */
class FakeCache {
	/** The stored responses. */
	readonly entries = new Map<string, Response>();

	/** The network `addAll` fetches from. */
	readonly network: (_request: { url: string }) => Promise<Response>;

	constructor(network: (_request: { url: string }) => Promise<Response>) {
		this.network = network;
	}

	/** Fetches and stores every path. */
	async addAll(paths: string[]) {
		await Promise.all(paths.map(async (path) => this.put(path, await this.network({ url: toUrl(path) }))));
	}

	/** Stores a response, moving an existing key to the end. */
	async put(request: string | { url: string }, response: Response) {
		const url = toUrl(request);
		this.entries.delete(url);
		this.entries.set(url, response);
	}

	/** Lists the stored keys. */
	async keys() {
		return [...this.entries.keys()].map((url) => ({ url }));
	}

	/** Deletes a key. */
	async delete(request: { url: string }) {
		return this.entries.delete(request.url);
	}
}

/** Resolves a request or a path to the absolute URL a cache keys it by. */
function toUrl(request: string | { url: string }): string {
	return typeof request === 'string' ? new URL(request, ORIGIN).href : request.url;
}

/** Runs the worker against in-memory caches, since Node.js has neither Cache Storage nor a worker scope. */
function startWorker(fetch: (_request: { url: string }) => Promise<Response>) {
	const stores = new Map([PRECACHE, RUNTIME_CACHE].map((name) => [name, new FakeCache(fetch)]));
	const listeners = new Map<string, (_event: FakeEvent) => void>();

	const caches = {
		open: async (name: string) => stores.get(name),
		// Searches every cache in the order the caches were created.
		match: async (request: string | { url: string }) =>
			[...stores.values()].map((cache) => cache.entries.get(toUrl(request))).find(Boolean),
	};

	runInNewContext(source, {
		caches,
		fetch,
		self: {
			addEventListener: (type: string, listener: (_event: FakeEvent) => void) => listeners.set(type, listener),
			location: { origin: ORIGIN },
			skipWaiting: async () => undefined,
		},
		URL,
	});

	return {
		precache: stores.get(PRECACHE) as FakeCache,
		runtime: stores.get(RUNTIME_CACHE) as FakeCache,
		/** Installs the worker, as a browser does on first use and on each update. */
		install: async () => {
			let work: Promise<unknown> | undefined;

			listeners.get('install')?.({ waitUntil: (installing) => (work = installing) });
			await work;
		},
		/** Sends a request through the worker, and returns its answer once all background work is done. */
		request: async (path: string, mode = 'no-cors', method = 'GET'): Promise<Response | undefined> => {
			let answer: Promise<Response> | undefined;
			const pending: Promise<unknown>[] = [];

			listeners.get('fetch')?.({
				request: { method, mode, url: toUrl(path) },
				respondWith: (response) => (answer = response),
				waitUntil: (work) => pending.push(work),
			});
			const response = await answer;

			// Background work can add more work, so the list is read until it stops growing.
			for (let i = 0; i < pending.length; i += 1) {
				await pending[i];
			}

			return response;
		},
	};
}

/** A network that answers every request with the same text. */
const online = (text: string) => async () => new Response(text);

/** A network that cannot be reached. */
const offline = async (): Promise<Response> => {
	throw new TypeError('Failed to fetch');
};

describe('service worker', () => {
	it('keeps the 60 responses stored last', async () => {
		const worker = startWorker(online('page'));

		for (let visit = 0; visit < 62; visit += 1) {
			await worker.request(`/?visit=${visit}`, 'navigate');
		}

		const urls = [...worker.runtime.entries.keys()];
		expect(urls).toHaveLength(60);
		expect(urls[0]).toBe(`${ORIGIN}/?visit=2`);
		expect(urls.at(-1)).toBe(`${ORIGIN}/?visit=61`);
	});

	describe('home page shown offline', () => {
		/** A worker whose network can be swapped between requests. */
		const startSwappable = () => {
			let network: () => Promise<Response> = offline;

			return {
				worker: startWorker(() => network()),
				goTo: (next: () => Promise<Response>) => (network = next),
			};
		};

		it('is the one from the last visit when that is newer than the install', async () => {
			const { worker, goTo } = startSwappable();
			goTo(online('install-time page'));
			await worker.install();
			goTo(online('visited page'));
			await worker.request('/', 'navigate');
			goTo(offline);

			expect(await (await worker.request('/', 'navigate'))?.text()).toBe('visited page');
		});

		it('is the one from an updated worker when that is newer than the last visit', async () => {
			const { worker, goTo } = startSwappable();
			goTo(online('visited page'));
			await worker.install();
			await worker.request('/', 'navigate');
			goTo(online('updated page'));
			await worker.install();
			goTo(offline);

			expect(await (await worker.request('/', 'navigate'))?.text()).toBe('updated page');
		});

		it('is still the one from the last visit after 60 other responses are saved', async () => {
			const { worker, goTo } = startSwappable();
			goTo(online('install-time page'));
			await worker.install();
			goTo(online('visited page'));
			await worker.request('/', 'navigate');
			for (let asset = 0; asset < 60; asset += 1) {
				await worker.request(`/images/${asset}.webp`);
			}
			goTo(offline);

			expect(await (await worker.request('/', 'navigate'))?.text()).toBe('visited page');
		});
	});

	it('falls back to the home page for an unsaved page when offline', async () => {
		const worker = startWorker(offline);
		await worker.precache.put('/', new Response('home page'));

		const response = await worker.request('/unsaved', 'navigate');

		expect(await response?.text()).toBe('home page');
	});

	it('answers a navigation from the network even when the page is saved', async () => {
		const worker = startWorker(online('live page'));
		await worker.runtime.put('/', new Response('saved page'));

		const response = await worker.request('/', 'navigate');

		expect(await response?.text()).toBe('live page');
	});

	it('answers an asset from the cache, then refreshes the saved copy', async () => {
		const worker = startWorker(online('new icon'));
		await worker.runtime.put('/images/icon.webp', new Response('old icon'));

		const response = await worker.request('/images/icon.webp');

		expect(await response?.text()).toBe('old icon');
		expect(await worker.runtime.entries.get(`${ORIGIN}/images/icon.webp`)?.text()).toBe('new icon');
	});

	it('saves an optimized image, so a thumbnail still shows offline', async () => {
		const worker = startWorker(online('thumbnail'));

		const response = await worker.request('/_next/image?url=%2Fthumbnail.webp&w=640&q=75');

		expect(await response?.text()).toBe('thumbnail');
		expect(worker.runtime.entries.size).toBe(1);
	});

	it('saves no failed response', async () => {
		const worker = startWorker(async () => new Response('missing', { status: 404 }));

		const response = await worker.request('/missing.webp');

		expect(response?.status).toBe(404);
		expect(worker.runtime.entries.size).toBe(0);
	});

	it.each([
		{ kind: 'a build asset', path: '/_next/static/chunk.js', method: 'GET' },
		{ kind: 'an API call', path: '/api/data', method: 'GET' },
		{ kind: 'a cross-origin request', path: 'https://other.test/script.js', method: 'GET' },
		{
			kind: "a request to a host whose name starts with this site's",
			path: `${ORIGIN}.other.test/script.js`,
			method: 'GET',
		},
		{ kind: 'a POST request', path: '/', method: 'POST' },
	])('leaves $kind to the browser', async ({ path, method }) => {
		const worker = startWorker(online('unused'));

		expect(await worker.request(path, 'no-cors', method)).toBeUndefined();
	});
});
