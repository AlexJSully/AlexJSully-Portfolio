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
		]) {
			assert.equal(ownerOf(address), undefined, address);
		}
	});

	it('still names who writes a page whose address only resembles one', () => {
		assert.equal(ownerOf('https://support.google.com/analytics/answer/12159447'), 'Google');
		assert.equal(ownerOf('https://nodejs.org/api/worker_threads.html'), 'Node.js');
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

	it('stops below the account on a site where everybody writes', () => {
		assert.deepEqual(addressesAbove('https://github.com/octo/app/wiki'), [
			'https://github.com/octo/app/wiki',
			'https://github.com/octo/app',
		]);
	});
});
