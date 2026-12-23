const React = require('react');

/** Stands in for an SVG file as `@svgr/webpack` compiles it: a function component whose props go onto the `<svg>`. */
module.exports = (props) =>
	React.createElement('svg', { viewBox: '0 0 48 48', ...props }, React.createElement('path', { d: 'M0 0h48v48z' }));
