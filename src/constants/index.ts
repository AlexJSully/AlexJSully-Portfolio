/** Time delays (in milliseconds) */
export const DELAYS = {
	/** Debounce delay for console logo */
	CONSOLE_LOGO_DEBOUNCE: 1000,
	/** How long a card must be hovered or hold keyboard focus, with the page not scrolling, before its video shows */
	PROJECT_HOVER_VIDEO: 1000,
	/** Delay for avatar sneeze debounce */
	AVATAR_SNEEZE_DEBOUNCE: 100,
	/** Initial delay for force star animation */
	STAR_ANIMATION_INITIAL: 1000,
} as const;

/** Trigger thresholds */
export const THRESHOLDS = {
	/** Number of hovers before triggering sneeze */
	SNEEZE_TRIGGER_INTERVAL: 5,
	/** Total sneezes before triggering aaaahhhh */
	AAAAHHHH_TRIGGER_COUNT: 6,
	/** Minimum number of stars before forcing animation */
	MIN_STARS_FOR_ANIMATION: 15,
} as const;

/** Network performance thresholds */
export const NETWORK = {
	/** Network types considered slow */
	SLOW_NETWORK_TYPES: ['slow-2g', '2g', '3g'] as const,
} as const;

/** Animation durations (in milliseconds) */
export const ANIMATIONS = {
	/** How long the avatar holds the first sneeze frame before advancing to the second */
	SNEEZE_STAGE_1: 500,
	/** How long the avatar holds the second sneeze frame before advancing to the third */
	SNEEZE_STAGE_2: 300,
	/** How long the avatar holds the third sneeze frame before returning to the default image */
	SNEEZE_STAGE_3: 1000,
} as const;

/** The maximum number of stars to render in the background */
export const MAX_STARS = 600;

/** The privacy and cookie policy's title, kept out of `@data/policy` so that naming the policy does not load its text. */
export const POLICY_TITLE = 'Privacy & cookie policy';

/** Message shown and announced once the visitor's consent choices are stored. */
export const CHOICES_SAVED_MESSAGE = 'Choices saved.';

/** Path of the drawn profile picture, the avatar's resting image and the navbar's logo. */
export const PROFILE_PICTURE = '/images/drawn/profile_pic_drawn.webp';

/** Attributes of a link that opens in a new tab, without handing the new page a reference to this one. */
export const NEW_TAB_PROPS = { rel: 'noopener noreferrer', target: '_blank' } as const;

/** Media query matching a visitor who prefers reduced motion. */
export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/** ID of the starry background, whose image the aaaahhhh easter egg replaces. */
export const SKY_ID = 'sky';
