import { Button, type ButtonProps, type SxProps, type Theme, Typography } from '@mui/material';
import { colors, plainLinkStyle } from '@styles/tokens';
import type { ElementType, ReactElement, ReactNode } from 'react';

/** Accent fill for a primary call to action; pass it in `sx`. */
export const accentFillSx = {
	backgroundColor: colors.accent,
	'&:hover': { backgroundColor: colors.accentHover },
};

/** The site's button shape: a fixed pill whose fill alone changes on hover. */
const pillSx: SxProps<Theme> = {
	// The fill shows through the border, which only adds to the pill's size.
	border: '3px solid transparent',
	borderRadius: '32px',
	lineHeight: '2rem',
};

/** A small pill reaches a 44px touch target on phones and keeps its compact height on wider screens. */
const smallPillSx: SxProps<Theme> = {
	minHeight: { xs: 44, sm: 'auto' },
};

/** Props of the pill, plus those of the element or component it renders as. */
type PillButtonProps<RootComponent extends ElementType> = Omit<
	ButtonProps<RootComponent, { component?: RootComponent }>,
	'children' | 'variant'
> & {
	/** The button label. */
	children: ReactNode;
};

/**
 * Renders a contained button in the site's pill shape, with a smaller label at `size='small'`. Further `sx` is applied
 * after the shape, so it can add a fill such as {@link accentFillSx}. Pass a link as `component` for a pill that navigates.
 */
export default function PillButton<RootComponent extends ElementType = 'button'>({
	children,
	size,
	sx,
	...props
}: Readonly<PillButtonProps<RootComponent>>): ReactElement {
	return (
		<Button
			{...props}
			size={size}
			sx={[pillSx, size === 'small' && smallPillSx, ...(Array.isArray(sx) ? sx : [sx])]}
			variant='contained'
		>
			<Typography component='span' sx={plainLinkStyle} variant={size === 'small' ? 'body2' : 'body1'}>
				{children}
			</Typography>
		</Button>
	);
}
