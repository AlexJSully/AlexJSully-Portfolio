/** Design tokens for the site's single dark appearance, read by the MUI theme and by components needing a value the theme has no key for. */
export const colors = {
	/** Page background behind the starfield. */
	page: '#131518',
	/** Raised surfaces such as cards, dialogs, and the consent banner. */
	surface: '#1e2227',
	/** Controls sitting on a surface, such as project link buttons. */
	raised: '#24272d',
	/** Hover fill for buttons, icon buttons, navbar links, and publication cards. */
	hover: '#2c3443',
	/** Primary call-to-action fill. */
	accent: '#001ca8',
	/** Primary call-to-action fill on hover. */
	accentHover: '#0041b9',
	/** Inline link text; meets WCAG AA contrast on {@link colors.surface}. */
	link: '#8ab4ff',
	/** Hairline borders and dividers on dark surfaces. */
	border: 'rgba(255, 255, 255, 0.12)',
	/** Body text. */
	text: '#fff',
	/** Secondary text on a surface. */
	textMuted: 'rgba(255, 255, 255, 0.72)',
} as const;

/**
 * Keyboard focus outline for scroll regions, for links through `ThemeRegistry`, and for MUI buttons and switches
 * through the theme.
 */
export const focusRing = {
	outlineColor: colors.link,
	outlineOffset: '2px',
	outlineStyle: 'solid',
	outlineWidth: '2px',
} as const;

/** Style of a link within text on a surface. */
export const inlineLinkSx = { color: colors.link, '&:hover': { color: colors.text } } as const;

/** Style of a link that reads as plain text, usable as `sx` or as `style`. */
export const plainLinkStyle = { color: 'inherit', textDecoration: 'none' } as const;

/** Outline of a raised panel, such as the policy dialog or the consent banner. */
export const panelOutlineSx = { border: `1px solid ${colors.border}`, borderRadius: '16px' } as const;

/** Size of the heading over each of the home page's sections. */
export const sectionTitleSx = { fontSize: 'clamp(1.5rem, 2.5vw, 2.5rem)' } as const;

/** Hides an element visually while leaving it in the accessibility tree, for screen-reader-only text. */
export const visuallyHiddenSx = {
	border: 0,
	clip: 'rect(0 0 0 0)',
	height: '1px',
	margin: '-1px',
	overflow: 'hidden',
	padding: 0,
	position: 'absolute',
	whiteSpace: 'nowrap',
	width: '1px',
} as const;
