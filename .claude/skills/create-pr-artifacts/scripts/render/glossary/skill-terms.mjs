// The words that the scripts themselves use on a page and that not every reader knows. Each has the same parts as a term
// that comes with the data, and its definition rests on official documentation.

/** The day on which the words below stood on the pages that they are quoted from. */
const READ_ON = '2026-12-29';

/** Returns a source on a page of documentation. */
const page = (owner, name, url, quote) => ({
	kind: 'docs',
	name,
	url,
	quote,
	about: `Documentation of ${owner}. These words stood there on ${READ_ON}.`,
});

/**
 * What proves the definitions, by the name in their marks.
 *
 * @type {Record<string, import('../page/sources.mjs').Source>}
 */
export const SKILL_SOURCES = {
	'skill-commit': page(
		'Git',
		'Git - gitglossary Documentation: commit object',
		'https://git-scm.com/docs/gitglossary#def_commit_object',
		'An object which contains the information about a particular revision, such as parents, committer, author, date and the tree object which corresponds to the top directory of the stored revision.',
	),
	'skill-commit-name': page(
		'Git',
		'Git - gitglossary Documentation: object name',
		'https://git-scm.com/docs/gitglossary#def_object_name',
		'The unique identifier of an object. The object name is usually represented by a 40 character hexadecimal string.',
	),
	'skill-merge-base': page(
		'Git',
		'Git - git-merge-base Documentation',
		'https://git-scm.com/docs/git-merge-base',
		'A common ancestor that does not have any better common ancestor is a best common ancestor, i.e. a merge base.',
	),
	'skill-median': page(
		'NIST',
		'1.3.5.1. Measures of Location',
		'https://www.itl.nist.gov/div898/handbook/eda/section3/eda351.htm',
		'the median is the value of the point which has half the data smaller than that point and half the data larger than that point.',
	),
	'skill-median-even': page(
		'Python',
		'statistics: Mathematical statistics functions',
		'https://docs.python.org/3/library/statistics.html#statistics.median',
		'When the number of data points is even, the median is interpolated by taking the average of the two middle values',
	),
	'skill-stub': page(
		'Microsoft',
		'Best practices for writing unit tests - .NET | Microsoft Learn',
		'https://learn.microsoft.com/en-us/dotnet/core/testing/unit-testing-best-practices',
		'A stub is a controllable replacement for an existing dependency (or collaborator) in the system.',
	),
	'skill-signature': page(
		'MDN',
		'Signature (functions) - Glossary | MDN',
		'https://developer.mozilla.org/en-US/docs/Glossary/Signature/Function',
		'A function signature (or type signature, or method signature) defines input and output of functions or methods.',
	),
	'skill-frame-rate': page(
		'MDN',
		'Frame rate (FPS) - Glossary | MDN',
		'https://developer.mozilla.org/en-US/docs/Glossary/FPS',
		'The frames per second, or fps, is how many frames can be repainted in one second.',
	),
};

/** @type {import('./glossary.mjs').Term[]} */
export const SKILL_TERMS = [
	{
		term: 'commit',
		simple: 'A saved snapshot of all the files of a project, with a note about what is new in it. Like a save point in a game, anyone can go back to it.',
		technical:
			'An object in Git that holds one revision of a project: the commits before it, who made it and when, and the folder of files as it was then.[^skill-commit] Its full name usually has 40 characters.[^skill-commit-name]',
		example: '`3f2a91c` is the short name of a commit: the first characters of its full name.',
		madeUp: true,
	},
	{
		term: 'merge base',
		simple: 'The last point that two versions of a project have in common, before each went its own way. Like the place where a road forks.',
		technical: 'The best common ancestor of two commits, as `git merge-base` finds it.[^skill-merge-base]',
		example:
			'A branch leaves `main` on Monday, and `main` moves on by itself on Tuesday. The merge base is where `main` was on Monday.',
		madeUp: true,
		diagram: {
			title: 'Two versions of a project that share a past',
			nodes: [
				{ id: 'older', label: 'Older commit', shape: 'process', group: 'main' },
				{ id: 'base', label: 'Merge base', shape: 'process', group: 'main' },
				{ id: 'newer', label: 'Newer work on main', shape: 'process', group: 'main' },
				{ id: 'branch', label: 'Work on the branch', shape: 'process', group: 'branch' },
			],
			edges: [
				{ from: 'older', to: 'base' },
				{ from: 'base', to: 'newer' },
				{ from: 'base', to: 'branch' },
			],
			groups: [
				{ id: 'main', label: 'main' },
				{ id: 'branch', label: 'Branch' },
			],
			steps: [
				{ text: 'Both versions have the same past, up to the merge base.', boxes: ['older', 'base'] },
				{ text: 'From there, the branch goes its own way.', boxes: ['base', 'branch'] },
				{ text: 'Others add work to `main` in the meantime.', boxes: ['base', 'newer'] },
				{
					text: 'Compared with the merge base, the branch shows its own work alone, without the newer work on `main`.',
					boxes: ['base', 'branch'],
				},
			],
		},
	},
	{
		term: 'median',
		simple: 'The number in the middle when some numbers stand in a row from the smallest to the largest. One very large number hardly moves it.',
		technical:
			'The value that has half of the data below it and half of it above.[^skill-median] When the count of values is even, it is the average of the two in the middle.[^skill-median-even]',
		example: 'Of 3, 4 and 90, the median is 4. Their mean is about 32.',
		madeUp: true,
	},
	{
		term: 'stand-in',
		simple: 'Something that plays the part of the real thing, so that a try does not need the real thing. Like a practice doll in a first aid course.',
		technical:
			'A replacement for something that a program depends on, whose answers are under control. Tests call it a stub.[^skill-stub]',
		example: '`http://localhost:4010/rates` gives the same price every time, in place of a real price service.',
		madeUp: true,
	},
	{
		term: 'signature',
		simple: 'The part of a piece of code that says its name, what it needs and what it gives back. Like the label on a machine.',
		technical:
			'What defines the input and the output of a function, such as its parameters with their types and the type of its result.[^skill-signature]',
		example: '`add(a: number, b: number): number` needs two numbers and gives back a number.',
		madeUp: true,
	},
	{
		term: 'frame rate',
		simple: 'How many pictures the screen shows each second. More pictures make a movement look smoother.',
		technical:
			'How many frames a browser can paint in one second, given in frames per second, or fps.[^skill-frame-rate]',
		example: 'At 60 frames in a second, each one has about 17 ms to be ready.',
		madeUp: true,
	},
];
