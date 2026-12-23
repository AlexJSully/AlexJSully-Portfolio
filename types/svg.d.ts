// SVG files are transformed into React components by `@svgr/webpack`
// (see the `turbopack.rules` entry in next.config.js), so the default
// export of an .svg import is the component itself: a function that
// returns the `<svg>` element.
declare module '*.svg' {
	import type { ReactElement, SVGProps } from 'react';

	const ReactComponent: (
		_props: SVGProps<SVGSVGElement>,
	) => ReactElement<Pick<SVGProps<SVGSVGElement>, 'children' | 'viewBox'>>;

	export default ReactComponent;
}
