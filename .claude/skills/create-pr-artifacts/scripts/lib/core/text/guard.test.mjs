import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { FAKE_CREDENTIALS, FAKE_SECRET, PRINTED_SECRETS, fakePrivateKey } from '../../../test-support/fake-secret.mjs';
import {
	MAX_HTML_BYTES,
	POLICY,
	cleanOutput,
	pageProblems,
	privateValueProblems,
	redact,
	withoutPort,
} from './guard.mjs';

describe('redact', () => {
	for (const [kind, value] of Object.entries(FAKE_CREDENTIALS)) {
		it(`replaces ${kind}`, () => {
			const { text, found } = redact(`before ${value} after`);

			assert.equal(text, 'before [REDACTED] after');
			assert.deepEqual(found, [kind]);
		});
	}

	it('replaces a private key whole', () => {
		const key = fakePrivateKey('RSA').join('\n');

		assert.equal(redact(`${key}\nnext`).text, '[REDACTED]\nnext');
	});

	it('replaces a private key that is cut off, and keeps code that only names its first line', () => {
		const [first, ...rest] = fakePrivateKey();
		const code = `if (key.startsWith('${first}')) {\n\tread();\n}\n// ${first}\nexport const a = 1;`;

		assert.equal(redact([first, rest[0]].join('\n')).text, '[REDACTED]');
		assert.equal(redact([first, 'Proc-Type: 4,ENCRYPTED', '', rest[0]].join('\n')).text, '[REDACTED]');
		assert.equal(redact(`key = "${first}\\n${rest[0]}`).text, 'key = "[REDACTED]');
		assert.deepEqual(redact(code), { text: code, found: [] });
	});

	for (const [what, before, between] of [
		['a diff', '+', '\n+'],
		['a diff with line numbers', '12 +', '\n13 +'],
		['a quote', '> ', '\n> '],
		['a comment', '# ', '\n# '],
		['strings that are joined', '"', '\\n" +\n\t"'],
	]) {
		it(`replaces a private key that is cut off in ${what}`, () => {
			const [first, line] = fakePrivateKey();

			assert.equal(redact(`${before}${first}${between}${line}\n`).text, `${before}[REDACTED]`);
		});
	}

	it('replaces an assigned secret and keeps its name', () => {
		assert.equal(redact(`const apiKey = "${FAKE_SECRET}";`).text, 'const apiKey = "[REDACTED]";');
	});

	it('keeps code that names a secret without holding one', () => {
		const code = 'const password = process.env.PASSWORD; const secret = "";';

		assert.equal(redact(code).text, code);
	});

	it('replaces real addresses and home folders', () => {
		assert.equal(redact('jo.lee@company.io in /Users/jolee/app').text, '[REDACTED] in [REDACTED]/app');
		assert.equal(redact('C:\\Users\\jolee\\app').text, '[REDACTED]\\app');
	});

	for (const [text, expected] of [
		['_jo.lee@company.io_', '_[REDACTED]_'],
		['-jo.lee@company.io', '-[REDACTED]'],
		['a=%20jo@company.io', 'a=%20[REDACTED]'],
		['josé@company.io and info@müller.de', '[REDACTED] and [REDACTED]'],
		['-git@github.com:o/r.git', '-git@github.com:o/r.git'],
	]) {
		it(`replaces an address with what is around it kept: ${expected}`, () =>
			assert.equal(redact(text).text, expected));
	}

	it('replaces a home folder after an option and in a URL', () => {
		assert.equal(
			redact('cc -I/Users/jolee/include -L/home/bobby/lib', '/Users/jolee').text,
			'cc -I[REDACTED]/include -L[REDACTED]/lib',
		);
		assert.equal(
			redact('?at=%2FUsers%2Fbobby%2Fapp&to=%2Fsrv%2Fjolee%2Fa', '/srv/jolee').text,
			'?at=[REDACTED]%2Fapp&to=[REDACTED]%2Fa',
		);
	});

	it('looks through a long unbroken text in time', () => {
		const started = performance.now();

		for (const part of ['a', '-a', '%20', 'sk-', 'é', '/Users']) {
			redact(part.repeat(100_000));
		}

		assert.ok(performance.now() - started < 2000);
	});

	it('keeps a class of a style sheet that starts like a key', () => {
		const text = '.sk-toggleable__label-arrow { } .sk-estimator-doc-link { }';

		assert.deepEqual(redact(text), { text, found: [] });
	});

	it('keeps a route that names its parameter where a folder of a person could stand', () => {
		const text =
			'get("/Users/{id}"), get("/Users/{id}/roles"), get("/home/{room}/lights"), "/Users/[id]/a" and `/Users/${id}/a`';

		assert.deepEqual(redact(text), { text, found: [] });
	});

	it('replaces the home folder of the person running it, wherever it is', () => {
		assert.equal(
			redact('in /srv/people/jolee and /srv/people/joleen', '/srv/people/jolee').text,
			'in [REDACTED] and /srv/people/joleen',
		);
	});

	it('replaces an address that a URL encodes', () => {
		assert.equal(redact('/login?as=jo%40company.io').text, '/login?as=[REDACTED]');
	});

	it('keeps paths of a repository and addresses of a page that hold the word home or users', () => {
		const text = 'src/home/Hero.tsx ../users/model/a.ts app.get(\'/users/list\') href="/home/list" @/home/Hero/a';

		assert.deepEqual(redact(text), { text, found: [] });
	});

	it('keeps example addresses, image names, package versions and SSH remotes', () => {
		const text = 'a@example.com icon@2x.png @scope/pkg@1.2.3 git@github.com:o/r.git /home/runner/work';

		assert.deepEqual(redact(text), { text, found: [] });
	});
});

describe('cleanOutput', () => {
	it('drops colours and private values, and shortens folders in either spelling', () => {
		const folder = mkdtempSync(join(tmpdir(), 'guard-'));

		try {
			const { text, found } = cleanOutput(
				`\u001b[32m${folder}/a ${realpathSync(folder)}/b\u001b[0m jo@company.io`,
				{ [folder]: '.' },
			);

			assert.equal(text, './a ./b [REDACTED]');
			assert.deepEqual(found, ['an email address']);
		} finally {
			rmSync(folder, { recursive: true, force: true });
		}
	});
});

describe('cleanOutput, around private values', () => {
	for (const [printed, expected] of PRINTED_SECRETS) {
		it(`hides a secret that is printed without the quotes of code: ${expected}`, () => {
			assert.equal(cleanOutput(printed, {}).text, expected);
			assert.equal(redact(printed).text, printed, 'source code keeps the narrower rule');
		});
	}

	it('keeps output that names a secret without printing one', () => {
		const text =
			'max_tokens=1234567 Password: required TOKEN_URL=https://a.example/x PASSWORD=$OTHER secret=undefined token: valid';

		assert.deepEqual(cleanOutput(text, {}), { text, found: [] });
	});

	it('finds a credential that touches a colour code', () => {
		const { text, found } = cleanOutput(`\u001b[32m${FAKE_CREDENTIALS['a GitHub token']}\u001b[0m`, {});

		assert.deepEqual([text, found], ['[REDACTED]', ['a GitHub token']]);
	});

	it('hides the value of a secret variable wherever it is printed, and keeps that of any other', () => {
		const env = { DB_TOKEN: FAKE_SECRET, MODE: 'production' };

		assert.deepEqual(cleanOutput(`production, connected with ${FAKE_SECRET}`, {}, env), {
			text: 'production, connected with [REDACTED]',
			found: ['a secret value'],
		});
	});

	for (const name of [
		'STRIPE_KEY',
		'ENCRYPTION_KEYS',
		'AWS_ACCESS_KEY_ID',
		'APIKEY',
		'JWT_SECRET',
		'AUTH_TOKENS',
		'DB_PASS',
		'DB_PWD',
		'SMTP_PASSWORD',
		'LOGIN_PIN',
		'GITHUB_PAT',
		'NPM_AUTH',
		'SENTRY_DSN',
		'stripeKey',
	]) {
		it(`hides a value of any length in ${name}`, () => {
			for (const value of ['x7', 'q9z', FAKE_SECRET]) {
				assert.equal(cleanOutput(`with ${value}, ok`, {}, { [name]: value }).text, 'with [REDACTED], ok');
			}
		});
	}

	for (const [name, value] of [
		['MODE', 'production'],
		['KEYBOARD', 'qwerty'],
		['AUTH_PROVIDER', 'google'],
		['MAX_TOKENS', '4096'],
		['TOKEN_URL', 'https://a.example/x'],
		['KEY_PATH', 'certs/a.pem'],
		['USE_TOKEN', 'true'],
		['USE_KEY', '1'],
		['API_KEY', ''],
		['API_KEY', ' '],
	]) {
		it(`keeps what is no secret: ${name}=${JSON.stringify(value)}`, () => {
			const text = `is ${value} here`;

			assert.deepEqual(cleanOutput(text, {}, { [name]: value }), { text, found: [] });
		});
	}

	it('hides a short secret where it stands alone, and keeps longer words that hold it', () => {
		const env = { DB_PASS: 'test' };

		assert.equal(
			cleanOutput('12 tests as app:test@db, pass_test', {}, env).text,
			'12 tests as app:[REDACTED]@db, pass_[REDACTED]',
		);
	});

	it('hides a secret that holds characters of a pattern, and one that is printed without its line break', () => {
		const [marks, short] = [
			['a.b*', 'c$&(d'],
			['q9', 'z'],
		].map((pieces) => pieces.join(''));
		const env = { DB_PASS: marks, API_KEY: `${short}\n` };

		assert.equal(cleanOutput(`${marks} and ${short}`, {}, env).text, '[REDACTED] and [REDACTED]');
	});

	it('hides a secret variable whole when it holds the value of another one', () => {
		const env = { API_KEY: FAKE_SECRET, DB_TOKEN: `${FAKE_SECRET}-more` };

		assert.equal(cleanOutput(`with ${env.DB_TOKEN}`, {}, env).text, 'with [REDACTED]');
	});

	it('drops window titles and links of a terminal', () => {
		assert.equal(cleanOutput('\u001b]0;jo\u0007a \u001b]8;;https://x.example\u001b\\b', {}).text, 'a b');
	});

	it('replaces the account name of the person running it, but not a common one', () => {
		const line = '-rw-r--r-- jolee staff jolee-app';

		assert.deepEqual(cleanOutput(line, {}, {}, '/Users/jolee'), {
			text: '-rw-r--r-- [REDACTED] staff jolee-app',
			found: ['an account name'],
		});
		assert.equal(cleanOutput('run by runner', {}, {}, '/home/runner').text, 'run by runner');
	});

	it('replaces the name and the network addresses of this computer', () => {
		const machine = ['Jo-Lees-Mac.local', 'Jo-Lees-Mac', '192.0.2.15'];
		const line =
			'host_name: jo-lees-mac.local (Jo-Lees-Mac) Network: http://192.0.2.15:3000/ http://127.0.0.1:3000/';

		assert.deepEqual(cleanOutput(line, {}, {}, '/home/runner', machine), {
			text: 'host_name: [REDACTED] ([REDACTED]) Network: http://[REDACTED]:3000/ http://127.0.0.1:3000/',
			found: ['a name or address of this computer'],
		});
	});

	it('looks up the network addresses of this computer itself', () => {
		const own = Object.values(networkInterfaces())
			.flat()
			.filter(({ internal }) => !internal);

		for (const { address } of own) {
			assert.equal(cleanOutput(`at ${address} now`, {}).text, 'at [REDACTED] now');
		}
	});
});

describe('withoutPort', () => {
	it('leaves out the port of this computer, with or without a protocol, and keeps that of another', () => {
		assert.equal(
			withoutPort('http://localhost:4173/a, localhost:9, 127.0.0.1:80 and db.example.com:5432'),
			'http://localhost/a, localhost, 127.0.0.1 and db.example.com:5432',
		);
	});
});

describe('pageProblems', () => {
	const problemsOf = (html) => pageProblems(`<meta http-equiv="Content-Security-Policy" content="${POLICY}">${html}`);

	it('accepts what GitHub renders: styles, data images, links and inline handlers', () => {
		const html = `<style>a{color:red;background:url(data:image/png;base64,AAAA)}</style>
			<img src="data:image/webp;base64,AAAA"><a href="https://github.com/o/r/blob/abc/f#L1">f</a>
			<style>b{background:url( "data:image/png;base64,AAAA" )}</style>
			<button onclick="this.hidden=true; const action = 'a'; part.open=true">x</button><svg><use href="#a"/></svg>`;

		assert.deepEqual(problemsOf(html), []);
	});

	it('accepts escaped code that mentions a script or an outside file', () => {
		assert.deepEqual(problemsOf('<pre>&lt;script src="https://cdn.example.com/a.js"&gt; url(https://x)</pre>'), []);
	});

	it('accepts text in an attribute that looks like another attribute', () => {
		assert.deepEqual(problemsOf('<b title="set src=https://x.example or onclick=fetch()">x</b>'), []);
	});

	for (const [label, html, expected] of [
		['a script', '<script>alert(1)</script>', /<script>, which GitHub does not run/],
		['a stylesheet link', '<link rel="stylesheet" href="a.css">', /<link>/],
		['an outside image', '<img alt="" src="https://example.com/a.png">', /loads an outside file/],
		['an outside font', '<style>@import "https://x.example/a.css";</style>', /from its styles/],
		['an outside background', '<p style="background:url(//x.example/a.png)">', /from its styles/],
		['a request in a handler', '<b onclick="fetch(\'/a\')">', /a handler that uses fetch/],
		['an escaped request in a handler', '<b onclick="&#102;etch(&quot;/a&quot;)">', /a handler that uses fetch/],
		['a cookie in a handler', '<b onfocus="x=document.cookie">', /a handler that uses cookie/],
		['storage in a handler without quotes', '<b onblur=localStorage.clear()>', /a handler that uses localStorage/],
		['a request in a handler behind a slash', '<svg/onload="fetch(\'/a\')">', /a handler that uses fetch/],
		[
			'a request in a handler that touches a value',
			'<b id="a"onclick="fetch(\'/a\')">',
			/a handler that uses fetch/,
		],
		['a request in a handler after a value with a sign', '<b title="a > b" onclick="fetch()">', /uses fetch/],
		['an outside picture behind a slash', '<img/src="https://x.example/a.png">', /loads an outside file/],
		['an outside background in single quotes', "<p style='background:url(//x.example/a.png)'>", /from its styles/],
		['another page in a handler', "<b onclick='open(&quot;//x.example&quot;)'>", /a handler that uses open\(\)/],
		['code that is loaded', '<b onclick="import(\'a\')">', /a handler that uses import\(\)/],
		['a handler on the body', '<body class="a" onclick="a.open=true">', /a handler on <body>, which GitHub drops/],
		['a handler on the document', '<HTML ONKEYDOWN="a.open=true">', /a handler on <html>, which GitHub drops/],
		['a private value', '<p>jo@company.io</p>', /contains an email address/],
		['a secret in escaped quotes', `<p>apiKey = &quot;${FAKE_SECRET}&quot;</p>`, /contains a secret value/],
		['too many bytes', 'x'.repeat(MAX_HTML_BYTES + 1), /over the limit/],
	]) {
		it(`reports ${label}`, () => {
			const problems = problemsOf(html);

			assert.equal(problems.length, 1, problems.join('\n'));
			assert.match(problems[0], expected);
		});
	}

	it('reports a private key that is cut off, with its lines in elements of their own', () => {
		const [first, ...rest] = fakePrivateKey();
		const lines = [first, ...rest.slice(0, 2).map((line) => line.repeat(8))];

		for (const html of [lines.join('<br>'), lines.map((line) => `<span>${line}</span>`).join('\n')]) {
			assert.deepEqual(problemsOf(html), ['contains a private key'], html);
		}
	});

	it('reports a page without the rule that keeps it from the network, or with another one', () => {
		const expected = ['has no rule that keeps it from the network'];

		assert.deepEqual(pageProblems('<p>Text</p>'), expected);
		assert.deepEqual(pageProblems('<meta http-equiv="Content-Security-Policy" content="default-src *">'), expected);
	});
});

describe('privateValueProblems', () => {
	it('does not read an encoded image as text', () => {
		assert.deepEqual(privateValueProblems(`data:image/png;base64,${FAKE_CREDENTIALS['an AWS access key']}`), []);
		assert.deepEqual(privateValueProblems(FAKE_CREDENTIALS['an AWS access key']), ['contains an AWS access key']);
	});
});
