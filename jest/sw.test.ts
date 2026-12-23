/** @jest-environment node */
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const ORIGIN = 'https://site.test';
const RUNTIME_CACHE = 'runtime-cache';
const PRECACHE = 'alexjsully-portfolio';
const source = readFileSync('public/sw.js', 'utf8');

/** The part of a fetch event the worker uses. */
interface FakeFetchEvent {
	/** The request being answered. */
	request: { method: string; mode: string; url: string };
	/** Takes the answer. */
	respondWith: (_response: Promise<Response>) => void;
	/** Takes work the browser keeps the worker alive for. */
	waitUntil: (_work: Promise<unknown>) => void;
}

/** One cache, keyed by absolute URL, which lists its keys in the order they were last stored as browsers do. */
class FakeCache {
	/** The stored responses. */
	readonly entries = new Map<string, Response>();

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
	const stores = new Map([PRECACHE, RUNTIME_CACHE].map((name) => [name, new FakeCache()]));
	const listeners = new Map<string, (_event: FakeFetchEvent) => void>();

	const caches = {
		open: async (name: string) => stores.get(name),
		// Searches every cache in the order the caches were created, unless one is named.
		match: async (request: string | { url: string }, options?: { cacheName?: string }) =>
			[...stores]
				.filter(([name]) => !options?.cacheName || name === options.cacheName)
				.map(([, cache]) => cache.entries.get(toUrl(request)))
				.find(Boolean),
	};

	runInNewContext(source, {
		caches,
		fetch,
		self: {
			addEventListener: (type: string, listener: (_event: FakeFetchEvent) => void) =>
				listeners.set(type, listener),
			location: { origin: ORIGIN },
		},
		URL,
	});

	return {
		precache: stores.get(PRECACHE) as FakeCache,
		runtime: stores.get(RUNTIME_CACHE) as FakeCache,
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

	it('shows the page saved last rather than the one saved at install when offline', async () => {
		const worker = startWorker(offline);
		await worker.precache.put('/', new Response('install-time page'));
		await worker.runtime.put('/', new Response('newer page'));

		const response = await worker.request('/', 'navigate');

		expect(await response?.text()).toBe('newer page');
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
		await worker.precache.put('/icon/favicon.ico', new Response('old icon'));

		const response = await worker.request('/icon/favicon.ico');

		expect(await response?.text()).toBe('old icon');
		expect(await worker.runtime.entries.get(`${ORIGIN}/icon/favicon.ico`)?.text()).toBe('new icon');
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
		{ kind: 'a POST request', path: '/', method: 'POST' },
	])('leaves $kind to the browser', async ({ path, method }) => {
		const worker = startWorker(online('unused'));

		expect(await worker.request(path, 'no-cors', method)).toBeUndefined();
	});
});
