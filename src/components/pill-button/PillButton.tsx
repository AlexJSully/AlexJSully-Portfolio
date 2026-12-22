import { Button, type ButtonProps, type SxProps, type Theme, Typography } from '@mui/material';
import { colors } from '@styles/tokens';
import type { ElementType, ReactElement, ReactNode } from 'react';

/** Accent fill and border for a primary call to action; pass it in `sx`. */
export const accentFillSx = {
	backgroundColor: colors.accent,
	border: `3px solid ${colors.accent}`,
	'&:hover': {
		backgroundColor: colors.accentHover,
		border: `3px solid ${colors.accentHover}`,
	},
};

/** The site's button shape: a fixed pill whose fill alone changes on hover. */
const pillSx: SxProps<Theme> = {
	borderRadius: '32px',
	lineHeight: '2rem',
	textTransform: 'none',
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
		<Button {...props} size={size} sx={[pillSx, ...(Array.isArray(sx) ? sx : [sx])]} variant='contained'>
			<Typography
				component='span'
				sx={{ color: 'inherit', textDecoration: 'none' }}
				variant={size === 'small' ? 'body2' : 'body1'}
			>
				{children}
			</Typography>
		</Button>
	);
}
