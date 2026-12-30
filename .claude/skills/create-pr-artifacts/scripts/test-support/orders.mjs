// A small project that takes orders, and synthetic orders to send through it, for the tests of how data flows. The commit
// after the change refuses an order without an address.

/** The code of the project on each commit. */
export const PROJECT = {
	base: 'exports.accept = (order) => ({ ...order });\n',
	head: `exports.accept = (order) => {
	if (!order.address) throw new Error('this order has no address');
	return { ...order };
};
`,
};

/** The program that sends the orders through the project, and prints what it gives. */
export const RUN_ORDERS = `const { readFileSync } = require('node:fs');
const names = (process.env.ORDERS ?? 'a1 b2').split(' ');
const { accept } = require('../orders.cjs');
const print = (stage, records, word = 'stage') => console.log(word + ' ' + stage + ': ' + JSON.stringify(records));
const orders = names.map((name) => JSON.parse(readFileSync('demo/' + name + '.json', 'utf8')));
const accepted = [];
const refused = {};
for (const order of orders) {
	try {
		accepted.push(accept(order));
	} catch (error) {
		refused[order.id] = error.message;
	}
}
print('received', orders);
print('accepted', accepted);
print('accepted', refused, 'refused');
`;

const order = (id, fields) => ({
	name: id,
	path: `demo/${id}.json`,
	text: `${JSON.stringify({ id, ...fields }, null, 2)}\n`,
	why: 'The code reads this form.[^menu]',
});

/** One order that both commits accept, and one that only the commit before accepts. */
export const ORDERS = [
	order('a1', { total: 12, address: '1 Example Street' }),
	{ ...order('b2', { total: 12 }), lacks: ['address'] },
];

/** The record of each order: {@link GOOD} has an address, and {@link BAD} has none. */
export const [GOOD, BAD] = ORDERS.map(({ text }) => JSON.parse(text));

const GRAPH = {
	nodes: [
		{ id: 'received', label: 'Received orders', shape: 'documents', kind: 'context' },
		{ id: 'accepted', label: 'Accepted orders', shape: 'database', kind: 'context' },
	],
	edges: [{ from: 'received', to: 'accepted', label: 'accept' }],
};

/** How the orders flow, as the data of an architecture form. */
export const ORDER_FLOW = {
	summary: 'An order needs an address.[^menu]',
	before: GRAPH,
	after: {
		...GRAPH,
		nodes: GRAPH.nodes.map((node) => (node.id === 'accepted' ? { ...node, kind: 'changed' } : node)),
	},
	records: [],
	walk: [
		{
			title: 'Accept each order',
			from: 'received',
			to: 'accepted',
			before: 'Takes every order.[^menu]',
			after: 'Needs an address.[^menu]',
		},
	],
	recorded: {
		inputs: ORDERS,
		files: [{ path: 'demo/run.cjs', text: RUN_ORDERS }],
		command: 'node demo/run.cjs',
		key: 'id',
		stages: [
			{ box: 'received', role: 'source', file: 'orders.cjs', lines: [1, 1] },
			{ box: 'accepted', role: 'check', file: 'orders.cjs', lines: [1, 1] },
		],
	},
};
