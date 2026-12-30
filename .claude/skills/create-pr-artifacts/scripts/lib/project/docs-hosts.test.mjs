import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addressesAbove, ownerOf } from './docs-hosts.mjs';

describe('ownerOf', () => {
	it('names who writes the documentation of a site, and of a site below it', () => {
		assert.equal(ownerOf('https://git-scm.com/docs/git-merge-base'), 'Git');
		assert.equal(ownerOf('https://parquet.apache.org/docs/'), 'the Apache Software Foundation');
	});

	it('names nobody for a site that only looks like one of them', () => {
		for (const address of [
			'https://notgit-scm.com/docs',
			'https://git-scm.com.example.com/docs',
			'https://git-scm.com@example.com/docs',
			'https://example.com/git-scm.com',
		]) {
			assert.equal(ownerOf(address), undefined, address);
		}
	});
});

describe('ownerOf, for the parts of a site on which everybody writes', () => {
	it('names nobody for a forum, a mailing list or a list of issues', () => {
		for (const address of [
			'https://learn.microsoft.com/en-us/answers/questions/1234/why',
			'https://support.google.com/analytics/thread/1234',
			'https://developer.apple.com/forums/thread/1234',
			'https://www.postgresql.org/message-id/1234',
			'https://lists.w3.org/Archives/Public/www-style/1.html',
			'https://issues.apache.org/jira/browse/KAFKA-1',
			'https://bz.apache.org/bugzilla/show_bug.cgi',
			'https://people.apache.org/~somebody/notes.html',
			'https://home.apache.org/~somebody/notes.html',
			'https://mail-archives.apache.org/mod_mbox/kafka-dev/',
			'https://www.postgresql.org/list/pgsql-hackers/',
			'https://svelte.dev/playground/hello-world',
			'https://pkg.go.dev/github.com/somebody/queue',
			'https://discussions.apple.com/thread/1234',
			'https://www.ietf.org/archive/id/draft-somebody-thing-00.html',
			'https://datatracker.ietf.org/doc/html/draft-somebody-thing-00',
			'https://www.w3.org/wiki/Page',
			'https://confluence.hl7.org/pages/1',
		]) {
			assert.equal(ownerOf(address), undefined, address);
		}
	});

	it('still names who writes a page whose address only resembles one', () => {
		assert.equal(ownerOf('https://support.google.com/analytics/answer/12159447'), 'Google');
		assert.equal(ownerOf('https://nodejs.org/api/worker_threads.html'), 'Node.js');
		assert.equal(ownerOf('https://doc.rust-lang.org/std/thread/fn.spawn.html'), 'Rust');
		assert.equal(ownerOf('https://developer.android.com/reference/java/lang/Thread'), 'Android');
		assert.equal(ownerOf('https://datatracker.ietf.org/doc/html/rfc9110'), 'the IETF');
		assert.equal(ownerOf('https://docs.github.com/en/discussions/quickstart'), 'GitHub');
		assert.equal(ownerOf('https://developer.hashicorp.com/terraform/cli/commands/state/list'), 'HashiCorp');
		assert.equal(ownerOf('https://pkg.go.dev/net/http'), 'Go');
		assert.equal(ownerOf('https://pkg.go.dev/golang.org/x/sync/errgroup'), 'Go');
	});
});

describe('addressesAbove', () => {
	it('goes up to the site', () => {
		assert.deepEqual(addressesAbove('https://docs.example.com/v2/retry/#limits'), [
			'https://docs.example.com/v2/retry',
			'https://docs.example.com/v2',
			'https://docs.example.com',
		]);
	});

	it('goes nowhere from a page of a repository on which strangers write', () => {
		for (const address of [
			'https://github.com/octo/app/issues/3',
			'https://github.com/octo/app/pull/3#issuecomment-1',
			'https://github.com/octo/app/discussions/3',
			'https://gitlab.com/octo/group/app/-/issues/3',
		]) {
			assert.deepEqual(addressesAbove(address), [], address);
		}

		assert.equal(addressesAbove('https://github.com/octo/app/blob/main/docs/issues/a.md').length, 6);
	});

	it('stops below the account on a site where everybody writes', () => {
		assert.deepEqual(addressesAbove('https://github.com/octo/app/tree/main'), [
			'https://github.com/octo/app/tree/main',
			'https://github.com/octo/app/tree',
			'https://github.com/octo/app',
		]);
	});

	it('stops at the wiki of a repository, which others can write in', () => {
		assert.deepEqual(addressesAbove('https://github.com/octo/app/wiki/Setup'), [
			'https://github.com/octo/app/wiki/Setup',
			'https://github.com/octo/app/wiki',
		]);
		assert.deepEqual(addressesAbove('https://gitlab.com/octo/group/app/-/wikis/home'), [
			'https://gitlab.com/octo/group/app/-/wikis/home',
			'https://gitlab.com/octo/group/app/-/wikis',
		]);
	});
});
