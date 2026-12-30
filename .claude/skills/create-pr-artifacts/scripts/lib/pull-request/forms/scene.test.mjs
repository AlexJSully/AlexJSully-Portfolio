import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SHOWS, STATE, demoOf, problemsOf } from '../../../test-support/forms.mjs';
import { DRAG, THINGS } from '../../../test-support/map-page.mjs';
import { thingsOf } from './scene.mjs';

const scene = {
	about: 'A town with one depot',
	synthetic: true,
	store: { seen: '1' },
	set: 'game.look(0)',
	things: THINGS,
};
const states = (...steps) => ({ 'visual-diff': { states: [{ ...STATE, steps }] } });

describe('scene', () => {
	it('takes a scene, and steps that name its things', async () => {
		assert.deepEqual(
			await problemsOf({ scene, ...states(DRAG, { action: 'hold', selector: 'the home', value: '400' }) }),
			[],
		);
		assert.deepEqual(thingsOf(scene), ['the depot', 'the home']);
		assert.deepEqual(thingsOf(undefined), []);
	});

	it('refuses a name that it does not have, wherever a step uses it', async () => {
		assert.deepEqual(await problemsOf({ scene, ...states({ ...DRAG, selector: 'the shop', value: 'the hom' }) }), [
			'visual-diff.states[0].steps[0].selector: "the shop" is not one of the `things` of `scene`, which are: the depot, the home',
			'visual-diff.states[0].steps[0].value: "the hom" is not one of the `things` of `scene`, which are: the depot, the home',
		]);
		assert.match((await problemsOf(states(DRAG))).join(), /"the depot" is not one of the .* which are: none/);
	});

	it('refuses a thing where a step needs an element', async () => {
		assert.match(
			(await problemsOf({ scene, ...states({ action: 'fill', selector: 'the home', value: 'x' }) })).join(),
			/steps\[0\]\.action: works on an element, and "the home" is a place; use click/,
		);
	});

	it('refuses a scene that says nothing, puts nothing in place, or names a thing as a selector', async () => {
		assert.deepEqual(await problemsOf({ scene: { about: '', synthetic: true } }), [
			'scene.about: needs text',
			'scene: puts nothing in place; give it `store`, `set` or `things`, or leave it out',
		]);
		assert.match(
			(await problemsOf({ scene: { ...scene, things: { '#depot': 'x' } } })).join(),
			/things\.#depot: must be named as a reader would say it/,
		);
		assert.match((await problemsOf({ scene: { ...scene, start: 'git push' } })).join(), /scene\.start: may only/);
	});

	it('has a demo say that what the scene puts in place is synthetic', async () => {
		const open = { kind: 'ui', title: 'Drag', path: '/', steps: [DRAG], shows: SHOWS };
		const { demo } = demoOf(open);

		assert.match(
			(await problemsOf({ scene, demo: { ...demo, files: [], synthetic: undefined } })).join(),
			/demo\.synthetic: is missing/,
		);
	});
});
