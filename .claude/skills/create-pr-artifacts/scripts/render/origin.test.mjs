import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { describeOrigin } from './origin.mjs';

const PR = { repo: 'octo/app', number: 7, baseSha: 'a'.repeat(40), headSha: 'b'.repeat(40) };
const PLAIN = { link: (text, url) => `${text} <${url}>`, text: (value) => value };

/** Describes how a code tour was made with the given model. */
const made = (madeWith, format = PLAIN) => describeOrigin({ ...PR, madeWith }, 'Code tour', format);

describe('describeOrigin', () => {
	it('names the skill, the model, its effort, the pull request and both commits', () => {
		const [how, commit] = made({ model: 'Model 5', tool: 'Codex', effort: 'high' });

		assert.match(how, /create-pr-artifacts <https:\/\/github\.com\/AlexJSully\/AlexJSully-Portfolio\/tree\/main\//);
		assert.match(how, /using Model 5 in Codex \(high thinking effort\)\. This code tour covers pull request/);
		assert.match(how, /octo\/app #7 <https:\/\/github\.com\/octo\/app\/pull\/7>/);
		assert.match(how, /commit aaaaaaa to bbbbbbb <.*compare\/a{40}\.\.\.b{40}>/);
		assert.equal(commit, `Made for commit ${PR.headSha}. A later push needs a new one.`);
	});

	it('leaves out a tool and an effort that are not known, and says when the model is not', () => {
		assert.match(made({ model: 'Some model' })[0], /using Some model\. This/);
		assert.match(made({ model: 'Unknown' })[0], /using an AI model that did not give its name\./);
		assert.match(made(undefined)[0], /using an AI model that did not give its name\./);
	});

	it('says of what runs the code who made up its input', () => {
		const about = (kind) => describeOrigin(PR, kind, PLAIN)[0];

		assert.match(about('Network calls'), /This network comparison .* made up the answers of the services/);
		assert.match(about('Bug fix'), /This bug fix .* checked what came out/);
		assert.match(about('Data flow'), /This data flow .* made up the records/);
	});

	it('escapes the name for the artifact it is written in', () => {
		assert.match(made({ model: 'x' }, { ...PLAIN, text: (value) => `[${value}]` })[0], /using \[x\]\./);
	});
});
