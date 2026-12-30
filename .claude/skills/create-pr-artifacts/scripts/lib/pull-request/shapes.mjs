// The shapes that a box of a diagram can have, each with its name on the page and what it stands for.

/**
 * What each shape stands for.
 *
 * @type {Record<string, { name: string, use: string }>}
 */
export const SHAPES = {
	process: { name: 'Process', use: 'a step of work' },
	function: { name: 'Function', use: 'a function or method' },
	module: { name: 'Module', use: 'a module, package, workspace or component' },
	object: { name: 'Object', use: 'an object, record or message in memory' },
	decision: { name: 'Decision', use: 'a check or a branch' },
	database: { name: 'Database', use: 'a database or another data source' },
	disk: { name: 'Stored data', use: 'data on disk, such as a cache or a folder' },
	document: { name: 'Document', use: 'one file' },
	documents: { name: 'Documents', use: 'several files' },
	queue: { name: 'Queue', use: 'a queue, topic or stream' },
	server: { name: 'Server', use: 'a server or running service' },
	cloud: { name: 'Cloud', use: 'a service that someone else runs' },
	gateway: { name: 'Gateway', use: 'a gateway, proxy or router' },
	screen: { name: 'Screen', use: 'a page or another interface' },
	person: { name: 'Person', use: 'a user or another person' },
};

/** The shapes that hold data. A diagram of the data has no other. */
export const DATA_SHAPES = ['object', 'document', 'documents', 'database', 'disk', 'queue'];
