// A filled-in form of each artifact, for one made-up change: a shop whose order total leaves out the gift card.

/** The behaviour that every example shows. */
const COVERS = ['gift'];

const TOTAL = 'src/total.py';

/** The program that sends the records of an example through the project's code. */
const RUN = [
	'import json, pathlib, sys',
	'sys.path.insert(0, "src")',
	'from total import total',
	'orders = [json.loads(p.read_text()) for p in sorted(pathlib.Path("demo/in").glob("*.json"))]',
	'print("stage order:", json.dumps(orders))',
	'print("stage bill:", json.dumps([{"id": o["id"], "total": total(o)} for o in orders]))',
].join('\n');

/** The input of a command: one order with a gift card. */
const GIFT = { path: 'demo/in/gift.json', text: '{"id": "gift", "lines": [{"price": 20}], "gift": 5}' };
const PLAIN = { path: 'demo/in/plain.json', text: '{"id": "plain", "lines": [{"price": 20}]}' };

const shows = { covers: COVERS, change: 'The gift card comes off the total.', files: [TOTAL] };

/** The sources and the term that the examples name. A file of an artifact can hold its own `sources` and `terms`. */
export const SHARED = {
	sources: {
		gift: { file: TOTAL, quote: 'return lines - order.get("gift", 0)' },
		plain: { file: TOTAL, side: 'base', quote: 'return lines' },
		report: { says: 'I paid with a gift card and was charged the full price.', from: 'issue' },
	},
};

const PARTS = {
	before: {
		nodes: [
			{ id: 'page', label: 'Order page', shape: 'screen', kind: 'context' },
			{ id: 'total', label: '`total`', detail: 'Adds up the lines', shape: 'function', kind: 'changed' },
		],
		edges: [{ from: 'page', to: 'total', label: 'asks for the total' }],
	},
	after: {
		nodes: [
			{ id: 'page', label: 'Order page', shape: 'screen', kind: 'context' },
			{
				id: 'total',
				label: '`total`',
				detail: 'Adds up the lines, less the gift card',
				shape: 'function',
				kind: 'changed',
				why: 'A buyer with a gift card was charged the full price.[^report]',
				files: [{ path: TOTAL, lines: [1, 3] }],
			},
		],
		edges: [{ from: 'page', to: 'total', label: 'asks for the total' }],
	},
};

/** An example of each form, by the name of its artifact. */
export const EXAMPLES = {
	'visual-diff': {
		chosen: 'It shows the order page beside itself, where the total of a gift card order differs.',
		states: [
			{
				covers: COVERS,
				title: 'An order paid with a gift card',
				summary: 'The total is less by the gift card.[^gift]',
				path: '/orders/1',
				steps: [{ action: 'click', selector: 'role=button[name="Show total"]' }],
			},
		],
	},
	'code-tour': {
		chosen: 'It leads to the one line that decides what a buyer with a gift card pays.',
		summary: 'A buyer pays the total without the gift card.[^gift]',
		verify: [
			{
				covers: COVERS,
				title: 'A gift card above the total',
				detail: 'Nothing stops the total from going below zero.[^gift]',
				stops: [1],
			},
		],
		flow: null,
		stops: [
			{
				title: 'Where the gift card comes off',
				file: TOTAL,
				lines: [1, 3],
				note: '`order.get` gives 0 for an order without one.',
			},
		],
	},
	architecture: {
		chosen: 'It shows which part takes the gift card off, and that no other part does.',
		covers: COVERS,
		title: 'How an order gets its total',
		summary: 'A buyer pays the total without the gift card.[^gift]',
		...PARTS,
		walk: [
			{
				title: 'The page asks for the total',
				from: 'page',
				to: 'total',
				before: 'The page asks `total`.[^plain]',
				after: 'The page asks `total`.[^plain]',
			},
			{
				title: 'The total comes back',
				from: 'total',
				to: 'page',
				before: 'It is the sum of the lines.[^plain]',
				after: 'It is the sum of the lines, less the gift card.[^gift]',
			},
		],
		data: { skip: 'An order holds the same fields before and after.[^gift]' },
	},
	contract: {
		chosen: 'It tells a shop that took the gift card off by itself what to delete.',
		summary: '`total` now takes the gift card off by itself.[^gift]',
		files: [
			{
				path: 'demo/use_total.py',
				text: 'import sys\nsys.path.insert(0, "src")\nfrom total import total\norder = {"lines": [{"price": 20}], "gift": 5}\nprint(total(order))',
			},
		],
		entries: [
			{
				covers: COVERS,
				where: 'The `total` function',
				notice: 'result',
				impact: 'breaking',
				find: 'total(order)',
				calls: { before: 'order = {"lines": [{"price": 20}], "gift": 5}\ntotal(order)' },
				affects: 'Code that passes `total` an order with a gift card.[^gift]',
				action: 'Delete your own line that takes the gift card off.[^gift]',
				ifNothing: 'The gift card comes off twice.',
				outcome: { unchanged: { command: 'python3 demo/use_total.py' } },
				what: 'Adds up an order.',
				before: { name: 'total', signature: 'def total(order):', file: TOTAL, lines: [1, 3] },
				after: { name: 'total', signature: 'def total(order):', file: TOTAL, lines: [1, 3] },
			},
		],
	},
	performance: {
		chosen: 'It shows whether the extra lookup in each order costs time.',
		note: 'Each order looks up its gift card once more.[^gift]',
		files: [
			{
				path: 'bench/total.py',
				text: 'import sys, time\nsys.path.insert(0, "src")\nfrom total import total\norder = {"lines": [{"price": 20}] * 50, "gift": 5}\nstart = time.perf_counter()\nfor _ in range(20000):\n    total(order)\nprint(f"measure Adding up orders: {(time.perf_counter() - start) * 1000:.1f} ms")',
			},
		],
		timing: [
			{
				covers: COVERS,
				name: 'Adding up orders with a gift card',
				command: 'python3 bench/total.py',
				calls: '`total`, in one process.',
				input: 'One made-up order with many lines and a gift card.',
				synthetic: true,
				perRun: 'Calls it for the same order many times in a row.',
				leavesOut: 'Reading the order from the database.',
			},
		],
	},
	network: {
		chosen: 'It shows that the balance of the gift card is asked for once more after a failure.',
		summary: 'It asks for the balance again after a failure.[^run]',
		services: [
			{
				name: 'Gift cards',
				kind: 'third-party',
				why: '`balance` reads this field.[^balance]',
				env: { GIFT_API: '{url}' },
				answers: [
					{ call: 'GET /balance', status: 503, times: 1 },
					{ call: 'GET /balance', body: { left: 5 } },
				],
			},
		],
		cases: [{ covers: COVERS, title: 'The gift card service fails once', command: 'python3 src/balance.py' }],
	},
	'bug-fix': {
		chosen: 'It plays the order that was charged too much on both commits.',
		title: 'Orders with a gift card were charged in full',
		reported: 'A buyer paid with a gift card and was charged the full price.[^report]',
		cause: { text: 'The lines were added up, and the gift card was never read.', file: TOTAL, lines: [3, 3] },
		fix: { text: 'The gift card comes off the sum.', file: TOTAL, lines: [3, 3] },
		guard: null,
		files: [GIFT],
		cases: [
			{
				covers: COVERS,
				title: 'An order with a gift card',
				command: 'python3 src/total.py demo/in/gift.json',
				data: {
					from: GIFT.path,
					look: '"gift": 5',
					text: 'This is the gift card, which the old code never read.[^plain]',
				},
				expect: { has: '15', why: 'The buyer expects the gift card to count.[^report]' },
			},
		],
	},
	demo: {
		chosen: 'It shows a buyer with a gift card what they now pay.',
		title: 'Pay an order with a gift card',
		summary: 'The gift card comes off the total.[^gift]',
		synthetic: 'The order is synthetic.',
		files: [GIFT],
		scenes: [
			{
				kind: 'input',
				title: 'An order with a gift card',
				path: 'demo/in',
				open: [{ file: 'gift.json', look: '"gift": 5' }],
			},
			{
				kind: 'cli',
				title: 'Add it up with the total tool',
				command: 'python3 src/total.py demo/in/gift.json',
				shows,
			},
		],
		compare: true,
	},
};

/** The `data` of the architecture, filled in. */
export const DATA_EXAMPLE = {
	summary: 'The bill holds the total without the gift card.[^gift]',
	before: {
		nodes: [
			{ id: 'order', label: 'Order', shape: 'document', kind: 'context' },
			{ id: 'bill', label: 'Bill', shape: 'object', kind: 'changed' },
		],
		edges: [{ from: 'order', to: 'bill', label: 'added up' }],
	},
	after: {
		nodes: [
			{ id: 'order', label: 'Order', shape: 'document', kind: 'context' },
			{ id: 'bill', label: 'Bill', shape: 'object', kind: 'changed' },
		],
		edges: [{ from: 'order', to: 'bill', label: 'less the gift card' }],
	},
	walk: [
		{
			title: 'The order becomes a bill',
			from: 'order',
			to: 'bill',
			before: 'The lines are added up.[^plain]',
			after: 'The gift card comes off as well.[^gift]',
		},
	],
	recorded: {
		inputs: [
			{ name: 'gift', ...GIFT, why: 'It has a gift card, so the changed line applies.[^gift]' },
			{ name: 'plain', ...PLAIN, why: 'It has no gift card, so nothing comes off.[^gift]' },
		],
		files: [{ path: 'demo/run.py', text: RUN }],
		command: 'python3 demo/run.py',
		key: 'id',
		stages: [
			{ box: 'order', role: 'source', file: TOTAL, lines: [1, 1] },
			{ box: 'bill', role: 'transform', file: TOTAL, lines: [2, 3] },
		],
	},
};
