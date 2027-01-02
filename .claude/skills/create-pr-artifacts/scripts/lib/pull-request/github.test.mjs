import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	changeGitHub,
	checkRequirements,
	currentHead,
	fetchPullRequest,
	readBytesAt,
	readFileAt,
	resolvePullRequest,
	runGh,
} from './github.mjs';

/** Returns a stand-in for `gh` that answers the first rule whose text the arguments contain. */
function fakeGh(rules) {
	const calls = [];
	const gh = async (args) => {
		const line = args.join(' ');

		calls.push(line);

		const rule = rules.find(([text]) => line.includes(text));

		assert.ok(rule, `unexpected gh ${line}`);

		return { status: 0, stdout: '', stderr: '', missing: false, ...rule[1] };
	};

	return Object.assign(gh, { calls });
}

describe('runGh and changeGitHub', () => {
	it('starts no command that can change GitHub from what reads it', async () => {
		await assert.rejects(runGh(['pr', 'edit', '7', '--title', 'x']), /can change GitHub/);
		await assert.rejects(runGh(['api', 'repos/o/r/issues', '-f', 'title=x']), /can change GitHub/);
		await assert.rejects(runGh(['auth', 'login']), /can change GitHub/);
	});

	it('changes nothing but the artifacts and the description of a pull request', async () => {
		await assert.rejects(changeGitHub(['pr', 'close', '7']), /not a change that this skill makes/);
		await assert.rejects(changeGitHub(['issue', 'create']), /not a change that this skill makes/);
	});
});

describe('checkRequirements', () => {
	const signedIn = ['auth status', {}];
	const extended = ['extension list', { stdout: 'gh pr-artifact\tgithub/gh-pr-artifact\tv0.5.1' }];

	it('passes when everything is in place', async () => {
		await checkRequirements(fakeGh([signedIn, extended]), '22.0.0');
	});

	it('asks about the sign-in on github.com alone', async () => {
		const gh = fakeGh([signedIn, extended]);

		await checkRequirements(gh, '22.0.0');
		assert.ok(gh.calls.includes('auth status --hostname github.com'));
	});

	for (const [label, rules, node, expected] of [
		['an old Node.js', [signedIn, extended], '20.11.0', /Node\.js 22 or later is needed, and this is 20\.11\.0/],
		['no gh', [['', { status: null, missing: true }]], '24.0.0', /cli\.github\.com/],
		['no sign-in', [['auth status', { status: 1 }], extended], '24.0.0', /gh auth login/],
		['no extension', [signedIn, ['extension list', {}]], '24.0.0', /gh extension install github\/gh-pr-artifact/],
	]) {
		it(`names the fix for ${label}`, async () => {
			await assert.rejects(checkRequirements(fakeGh(rules), node), (error) => {
				assert.match(error.message, expected);
				assert.equal(error.exitCode, 3);

				return true;
			});
		});
	}
});

describe('resolvePullRequest', () => {
	const nowhere = fakeGh([]);

	it('reads a URL, with or without a trailing path', async () => {
		const expected = { repo: 'octo/my.app', number: 12 };

		assert.deepEqual(
			await resolvePullRequest('https://github.com/octo/my.app/pull/12', undefined, nowhere),
			expected,
		);
		assert.deepEqual(
			await resolvePullRequest('https://github.com/octo/my.app/pull/12/files#diff', undefined, nowhere),
			expected,
		);
	});

	it('reads a number in the current repository or the one named', async () => {
		const here = fakeGh([['repo view', { stdout: 'octo/app\n' }]]);

		assert.deepEqual(await resolvePullRequest('#12', undefined, here), { repo: 'octo/app', number: 12 });
		assert.deepEqual(await resolvePullRequest('12', 'octo/other', nowhere), { repo: 'octo/other', number: 12 });
	});

	it('refuses anything else', async () => {
		await assert.rejects(resolvePullRequest(undefined, undefined, nowhere), /Give a pull request number or URL/);
		await assert.rejects(
			resolvePullRequest('https://ghe.example/o/r/pull/1', undefined, nowhere),
			/github\.com only/,
		);
	});
});

describe('fetchPullRequest', () => {
	const view = {
		title: 'Add search',
		body: '',
		author: { login: 'octocat' },
		state: 'OPEN',
		url: 'https://github.com/octo/app/pull/12',
		baseRefName: 'main',
		baseRefOid: 'tip',
		headRefName: 'search',
		headRefOid: 'head',
		isCrossRepository: false,
		commits: [],
		closingIssuesReferences: [],
	};
	const rules = [
		['pr view', { stdout: JSON.stringify(view) }],
		[
			'/files?',
			{
				stdout: JSON.stringify([
					[{ filename: 'a.ts', status: 'added', additions: 1, deletions: 0, patch: '+a' }],
					[
						{ filename: 'logo.png', status: 'modified', additions: 0, deletions: 0 },
						{
							filename: 'b.ts',
							previous_filename: 'old/b.ts',
							status: 'renamed',
							additions: 0,
							deletions: 0,
						},
						{ filename: 'c.ts', previous_filename: 'a.ts', status: 'copied', additions: 0, deletions: 0 },
					],
				]),
			},
		],
		['repo view', { stdout: '{"viewerPermission":"WRITE","homepageUrl":""}' }],
		['compare/tip...head', { stdout: 'fork-point\n' }],
	];

	it('compares against the merge base and joins every page of files', async () => {
		const pr = await fetchPullRequest('octo/app', 12, fakeGh([['api user', { stdout: 'octocat\n' }], ...rules]));

		assert.equal(pr.baseSha, 'fork-point');
		assert.equal(pr.headSha, 'head');
		assert.equal(pr.viewer, 'octocat');
		assert.deepEqual(
			pr.files.map(({ path, patch }) => [path, patch]),
			[
				['a.ts', '+a'],
				['logo.png', ''],
				['b.ts', ''],
				['c.ts', ''],
			],
		);
		// A copied file leaves the one that it is from where it was.
		assert.deepEqual(
			pr.files.map(({ previousPath }) => previousPath),
			[undefined, undefined, 'old/b.ts', undefined],
		);
	});

	it('knows the site that the repository names, if it names one', async () => {
		const homepageOf = async (homepageUrl) => {
			const about = ['repo view', { stdout: JSON.stringify({ viewerPermission: 'READ', homepageUrl }) }];

			return (await fetchPullRequest('octo/app', 12, fakeGh([['api user', {}], about, ...rules]))).homepage;
		};

		assert.equal(await homepageOf('https://app.example.com'), 'https://app.example.com');
		assert.equal(await homepageOf(''), null);
	});

	it('hides private values in the title and the description', async () => {
		const written = { ...view, title: 'Write to jo@company.io', body: 'In /Users/jolee/app' };
		const answers = [['pr view', { stdout: JSON.stringify(written) }], ['api user', {}], ...rules.slice(1)];
		const { title, body } = await fetchPullRequest('octo/app', 12, fakeGh(answers));

		assert.deepEqual([title, body], ['Write to [REDACTED]', 'In [REDACTED]/app']);
	});

	it('reads the commits and the issues that it closes, also in another repository, without private values', async () => {
		const linked = (number, name) => ({
			number,
			url: `https://github.com/octo/${name}/issues/${number}`,
			repository: { name, owner: { login: 'octo' } },
		});
		const written = {
			...view,
			commits: [{ messageHeadline: 'Search', messageBody: 'By jo@company.io' }],
			closingIssuesReferences: [linked(3, 'app'), linked(4, 'plans')],
		};
		const gh = fakeGh([
			['pr view', { stdout: JSON.stringify(written) }],
			[
				'issue view 3 --repo octo/app',
				{ stdout: JSON.stringify({ title: 'Find', body: 'In /Users/jolee/app' }) },
			],
			['issue view 4 --repo octo/plans', { status: 1, stderr: 'GraphQL: Could not resolve' }],
			['api user', {}],
			...rules.slice(1),
		]);
		const { commits, issues } = await fetchPullRequest('octo/app', 12, gh);

		assert.deepEqual(commits, [{ title: 'Search', body: 'By [REDACTED]' }]);
		assert.deepEqual(issues, [
			{ name: 'octo/app#3', title: 'Find', body: 'In [REDACTED]/app' },
			{ name: 'octo/plans#4', problem: 'GraphQL: Could not resolve' },
		]);
	});

	it('leaves the viewer unknown when the token has no user', async () => {
		const pr = await fetchPullRequest('octo/app', 12, fakeGh([['api user', { status: 1 }], ...rules]));

		assert.equal(pr.viewer, null);
	});

	it('repeats what GitHub answered, without the hints gh adds', async () => {
		const failing = ['pr view', { status: 1, stderr: 'hint: wait\nCould not resolve to a PullRequest' }];

		await assert.rejects(
			fetchPullRequest('octo/app', 12, fakeGh([failing, ['api user', {}], ...rules])),
			/octo\/app#12: Could not resolve to a PullRequest/,
		);
	});

	it('gives the address for authorizing single sign-on', async () => {
		const stderr =
			'GraphQL: Resource protected by organization SAML enforcement.\nAuthorize in your web browser:  https://github.com/orgs/octo/sso?x=1';

		await assert.rejects(
			fetchPullRequest('octo/app', 12, fakeGh([['pr view', { status: 1, stderr }], ['api user', {}], ...rules])),
			/SAML enforcement\. Authorize in your web browser: +https:\/\/github\.com\/orgs\/octo\/sso\?x=1/,
		);
	});
});

describe('readFileAt', () => {
	it('escapes the path and keeps its folders', async () => {
		const gh = fakeGh([['contents/', { stdout: 'text' }]]);

		assert.equal(await readFileAt('o/r', 'app/[id]/a b.ts', 'abc', gh), 'text');
		assert.match(gh.calls[0], /contents\/app\/%5Bid%5D\/a%20b\.ts\?ref=abc/);
	});

	it('returns null only when the file does not exist', async () => {
		const answer = (stderr) => fakeGh([['contents/', { status: 1, stderr }]]);

		assert.equal(await readFileAt('o/r', 'a', 'abc', answer('gh: Not Found (HTTP 404)')), null);
		await assert.rejects(readFileAt('o/r', 'a', 'abc', answer('gh: Server Error (HTTP 502)')), /HTTP 502/);
	});
});

describe('readBytesAt', () => {
	it('decodes the lines that GitHub answers with, and returns null without a file', async () => {
		const gh = fakeGh([['contents/', { stdout: 'iVBO\nRw0K\n' }]]);
		const none = fakeGh([['contents/', { status: 1, stderr: 'gh: Not Found (HTTP 404)' }]]);

		assert.equal((await readBytesAt('o/r', 'a.png', 'abc', gh)).toString('hex'), '89504e470d0a');
		assert.equal(await readBytesAt('o/r', 'a.png', 'abc', none), null);
	});
});

describe('currentHead', () => {
	it('returns the SHA alone', async () => {
		assert.equal(await currentHead('o/r', 1, fakeGh([['pr view', { stdout: 'abc\n' }]])), 'abc');
	});
});
