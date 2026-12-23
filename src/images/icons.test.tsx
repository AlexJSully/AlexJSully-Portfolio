import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import * as Icons from './icons';

const icons = Object.entries(Icons).map(([name, Icon]) => ({ name, Icon }));

describe('Icon exports', () => {
	it.each(icons)('$name forwards props to an SVG', ({ Icon }) => {
		const { container } = render(<Icon data-custom='foo' />);
		const svg = container.querySelector('svg');

		expect(svg).toBeInTheDocument();
		expect(svg).toHaveAttribute('data-custom', 'foo');
	});

	it.each(icons)("$name draws the file's paths in the file's own view box", ({ Icon }) => {
		const { container } = render(<Icon />);

		expect(container.querySelector('svg')).toHaveAttribute('viewBox', '0 0 48 48');
		expect(container.querySelector('svg > path')).toBeInTheDocument();
	});

	// React refuses to pass a function from a Server Component to a client one, which `SvgIcon` is.
	it.each(icons)('$name passes no function to SvgIcon, so a Server Component can render it', ({ Icon }) => {
		const { props } = Icon({}) as ReactElement<Record<string, unknown>>;

		expect(Object.values(props).filter((value) => typeof value === 'function')).toEqual([]);
	});
});
