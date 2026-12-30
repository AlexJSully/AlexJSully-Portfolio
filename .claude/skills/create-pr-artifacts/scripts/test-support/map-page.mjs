// A synthetic game on a canvas: a depot and a home that a camera shows, for the tests of steps that aim at a picture.

/**
 * Returns the page of the game.
 *
 * @param {object} [options]
 * @param {number} [options.camera] How far to the right the camera draws everything at the start.
 * @param {boolean} [options.builds] Whether a drag from the depot builds a road. Without it, every drag moves the map.
 * @param {string} [options.label] A label over the map, which has nothing to do with it.
 * @param {boolean} [options.hasHome] Whether the map has a home.
 * @returns {string} HTML.
 */
export function mapPage({ camera = 0, builds = false, label = '', hasHome = true } = {}) {
	return `<!doctype html><meta name="viewport" content="width=device-width"><style>body{margin:0;overflow:hidden}
		canvas{display:block;touch-action:none}b{position:fixed;right:0;bottom:0;font:20px sans-serif}</style>
		<canvas id="game"></canvas><b>${label}</b><script>
		const canvas = document.querySelector('canvas');
		const context = canvas.getContext('2d');
		const places = { depot: { x: 90, y: 120 }${hasHome ? ', home: { x: 250, y: 420 }' : ''} };
		const seen = [];
		let camera = { x: ${camera}, y: 0 };
		let road = false;
		let from = null;
		const onScreen = ({ x, y }) => ({ x: x + camera.x, y: y + camera.y });
		const draw = () => {
			canvas.width = innerWidth;
			canvas.height = innerHeight;
			context.fillStyle = '#dfe8d8';
			context.fillRect(0, 0, canvas.width, canvas.height);

			if (road) {
				const [start, end] = [places.depot, places.home].map(onScreen);

				context.lineWidth = 12;
				context.beginPath();
				context.moveTo(start.x, start.y);
				context.lineTo(end.x, end.y);
				context.stroke();
			}

			for (const [name, colour] of [['depot', 'orange'], ['home', 'navy']]) {
				if (places[name]) {
					const { x, y } = onScreen(places[name]);

					context.fillStyle = colour;
					context.fillRect(x - 24, y - 24, 48, 48);
				}
			}
		};
		const isOn = (name, x, y) => {
			const at = places[name] && onScreen(places[name]);

			return at && Math.abs(at.x - x) < 30 && Math.abs(at.y - y) < 30;
		};
		const start = (x, y) => { from = { x, y, isDepot: isOn('depot', x, y) }; };
		const move = (x, y) => {
			if (from && !(${builds} && from.isDepot)) {
				camera = { x: camera.x + x - from.x, y: camera.y + y - from.y };
				from = { ...from, x, y };
				draw();
			}
		};
		const end = (x, y) => {
			road ||= Boolean(from?.isDepot && ${builds} && isOn('home', x, y));
			from = null;
			draw();
		};
		const add = (type, act) => canvas.addEventListener(type, (event) => {
			const { clientX, clientY } = event.changedTouches?.[0] ?? event;

			seen.push(type);
			act(clientX, clientY);
		});

		add('mousedown', start), add('mousemove', move), add('mouseup', end);
		add('touchstart', start), add('touchmove', move), add('touchend', end);
		draw();
		window.game = {
			seen,
			hasRoad: () => road,
			at: (name) => places[name] && onScreen(places[name]),
			look: (x) => { camera = { x, y: 0 }; draw(); },
		};
		</script>`;
}

/** The things of the map, by the names that steps give them. */
export const THINGS = { 'the depot': "game.at('depot')", 'the home': "game.at('home')" };

/** A drag between two things, as the data file has it. */
export const DRAG = { action: 'drag', selector: 'the depot', value: 'the home' };

/** The same drag as shares of a phone's screen, which holds only for the camera that it was read from. */
export const DRAG_BY_SHARE = { action: 'drag', selector: 'canvas', value: '23.1%,14.2% > 64.1%,49.8%' };
