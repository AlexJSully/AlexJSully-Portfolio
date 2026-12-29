import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PULL } from '../test-support/pull-request.mjs';
import { describeOrigin } from './origin.mjs';

const PLAIN = { link: (text, url) => `${text} <${url}>`, text: (value) => value };

/** Describes how a code tour was made with the given model. */
const made = (madeWith, format = PLAIN) => describeOrigin({ ...PULL, madeWith }, 'Code tour', format);

describe('describeOrigin', () => {
	it('names the skill, the model, its effort, the pull request and both commits', () => {
		const how = made({ model: 'Model 5', tool: 'Codex', effort: 'high' });

		assert.match(how, /create-pr-artifacts <https:\/\/github\.com\/AlexJSully\/AlexJSully-Portfolio\/tree\/main\//);
		assert.match(how, /using Model 5 in Codex \(high thinking effort\)\. This code tour covers pull request/);
		assert.match(how, /octo\/app #7 <https:\/\/github\.com\/octo\/app\/pull\/7>/);
		assert.match(how, /commit aaaaaaa to bbbbbbb <.*compare\/a{40}\.\.\.b{40}>/);
	});

	it('leaves out a tool and an effort that are not known, and says when the model is not', () => {
		assert.match(made({ model: 'Some model' }), /using Some model\. This/);
		assert.match(made({ model: 'Unknown' }), /using an AI model that did not give its name\./);
		assert.match(made(undefined), /using an AI model that did not give its name\./);
	});

	it('says of what runs the code who made up its input', () => {
		const about = (kind) => describeOrigin(PULL, kind, PLAIN);

		assert.match(about('Network calls'), /This network comparison .* wrote the text and any made-up data/);
		assert.match(about('Bug fix'), /This bug fix .* checked what came out/);
	});

	it('escapes the name for the artifact it is written in', () => {
		assert.match(made({ model: 'x' }, { ...PLAIN, text: (value) => `[${value}]` }), /using \[x\]\./);
	});
});
