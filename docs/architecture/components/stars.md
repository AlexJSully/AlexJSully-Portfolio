# Stars Background Component

This document details the StarsBackground component that creates an animated starfield background effect.

## Overview

Location: [`src/components/Stars/StarsBackground.tsx`](../../../src/components/Stars/StarsBackground.tsx)

The StarsBackground component creates a visually appealing animated background with twinkling stars and occasional shooting stars.

## Component Structure

```mermaid
flowchart TD
    accTitle: StarsBackground Component Architecture
    accDescr: StarsBackground creates a sky container with star elements that have random positions, sizes, twinkle animations, and occasional shooting star effects
    StarsBackground[StarsBackground] -->|Creates| Container[Sky Container]
    Container -->|Generates| Stars[Star Elements]
    Stars -->|Random| Position[Random Positions]
    Stars -->|Random| Size[Random Sizes]
    Stars -->|Random| Animation[Twinkle Animation]
    Stars -->|Occasional| Shooting[Shooting Stars]
```

## Key Features

### 1. Dynamic Star Generation

Stars are generated on component mount based on window width:

```typescript
const screenWidth = typeof window !== 'undefined' && window?.innerWidth ? window?.innerWidth : 400;
const maxStars = Math.min(screenWidth, MAX_STARS);
const numberOfStars = Math.floor(Math.random() * (maxStars / 2)) + 10;
```

Each star is a `div` with a random size, position, and twinkle duration; the full generation loop lives in `createStars()` in [`StarsBackground.tsx`](../../../src/components/Stars/StarsBackground.tsx).

**Star Count:** Based on window width (10 to maxStars/2, where maxStars is the screen width capped at 600)

### 2. Star Properties

Each star has:

- **Position:** Random coordinates using viewport units (`vh`, `vw`) for consistent sizing
- **Size:** Random size between 1-6px
- **Animation:** Infinite twinkling with random duration (0-5 seconds)
- **Opacity:** Semi-transparent at 0.5 for a softer appearance
- **Background:** White at about 31% opacity (`#ffffff50`)

The values that differ per star go in its inline `style`. The values all stars share are in `starSx`, which the sky container applies once through its own `sx`. Emotion (the library behind `sx`) inserts a CSS rule for each distinct `sx` value and keeps it for the life of the page, so an `sx` per star would add rules every time the field regenerates.

### 3. Twinkle Animation

`startTwinkle()` runs each star's twinkle through the [Web Animations API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Animations_API), the browser's interface for animating an element from JavaScript. React calls it when it mounts the star, with a random duration (`Math.random() * 5` seconds) and infinite iterations. `TWINKLE_KEYFRAMES` steps opacity from 0.5 at both ends up to 1 at the midpoint, so a star fades in and out rather than blinking.

The twinkle is not a CSS animation because React listens for `animationiteration`, the event a looping CSS animation fires on every repeat. With that listener present, Chrome wakes the page's main thread each time any star's animation repeats, even while nobody is using the page. A Web Animation fires no such event.

### 4. Shooting Stars

Stars can become shooting stars on hover or through automatic triggering:

```typescript
const handleStarAnimation = (e: React.MouseEvent<HTMLElement> | { target: HTMLElement }): void => {
	const target = e.target as HTMLElement;
	const shootingStarSpeed = Math.random() * 4 + 1;

	twinklesRef.current.get(target)?.cancel();
	target.style.animation = `shootAway ${shootingStarSpeed}s forwards`;
	target.style.background = '#fff90050';
	target.style.transform = `scale(${Math.random() * 2 + 1})`;

	const spentTimeout = setTimeout(() => {
		spentTimeoutsRef.current.delete(spentTimeout);
		target.setAttribute('data-star-used', 'true');
	}, shootingStarSpeed * 1000);
	spentTimeoutsRef.current.add(spentTimeout);
};
```

The twinkle is cancelled first because it would otherwise override the opacity that `shootAway` animates. The `shootAway` keyframes live in [globals.scss](../../../src/styles/globals.scss). The component names them as a string, so renaming them in the stylesheet silently stops the effect.

**Automatic Shooting Stars:**

`handleForceStarAnimation()` in [StarsBackground.tsx](../../../src/components/Stars/StarsBackground.tsx) drives the unattended loop. It collects every star that has not already been shot, by filtering the `data-star-used` attribute the hover handler stamps, then branches on how many are left:

- **Above `THRESHOLDS.MIN_STARS_FOR_ANIMATION`** (15): it shoots one star chosen at random, then schedules itself again after a random 1.5 to 6.5 seconds. It clears the previous timeout handle before storing the new one, so the recursion does not leak a timer per iteration.
- **At or below the threshold**: it calls `createStars()` instead, discarding the spent field and generating a fresh one, which schedules the next forced shot after `DELAYS.STAR_ANIMATION_INITIAL` as on first mount.

The pool has to stay larger than the threshold for the random pick to keep finding unused stars without repeating, so the field is replaced and the loop carries on with it. Each generation keys its stars afresh (`star-<generation>-<index>`), so React mounts new elements rather than reusing the spent ones, whose `data-star-used` attribute and inline `shootAway` style are set outside React. Because the generated count starts at 10, a regenerated field can still contain 15 or fewer stars; each such field is replaced again after `DELAYS.STAR_ANIMATION_INITIAL`.

```mermaid
flowchart TD
    accTitle: Automatic Shooting Star Regeneration Cycle
    accDescr: Each forced-animation timeout checks the unused stars. More than 15 unused stars leads to shooting one random star and scheduling another check after 1.5 to 6.5 seconds. Fifteen or fewer unused stars leads to creating a fresh field and scheduling another check after the initial delay. Both paths return to the check, which continues until unmount.
    Timeout[Forced animation timeout fires] --> Check{More than 15 unused stars?}
    Check -->|Yes| Shoot[Shoot one random star]
    Shoot --> RandomWait[Schedule another check after 1.5 to 6.5 seconds]
    RandomWait --> Timeout
    Check -->|No| Regenerate[Create a fresh star field]
    Regenerate --> InitialWait[Schedule another check after the initial delay]
    InitialWait --> Timeout
```

### 5. Reduced Motion

For a visitor whose system asks for reduced motion (`prefers-reduced-motion: reduce`), the stars are drawn but hold still: no twinkle starts, no automatic shot is scheduled, and hovering a star does nothing. The component reads the setting with MUI's `useMediaQuery` and draws a new field when it changes.

## Rendering Flow

```mermaid
sequenceDiagram
    accTitle: StarsBackground Mount and Rendering Sequence
    accDescr {
        Component mounts and asks State to calculate a count from the capped viewport width and generate star properties.
        State returns the star array to Component. Component renders the star elements in DOM and starts a twinkle on each
        one through the Web Animations API, which animates the stars in DOM.
    }
    participant Component
    participant State
    participant DOM
    participant Animations as Web Animations API

    Component->>Component: Mount
    Component->>State: Calculate 10 plus a random value below half the capped width
    Component->>State: Generate star properties
    State-->>Component: Update stars array
    Component->>DOM: Render star elements
    Component->>Animations: Start a twinkle on each star
    Animations->>DOM: Animate star opacity
```

## Accessibility

The component uses proper ARIA attributes for screen readers:

- `id='sky'` - Unique identifier for the container
- `aria-label='Starry background'` - Descriptive label for assistive technologies
- `component='div'` - Renders as a div element
- `role='img'` - Identifies as an image for screen readers
- `sx` prop contains the container's styling and the styles its stars share

**Note:** Unlike decorative backgrounds that use `aria-hidden='true'`, this component uses `role='img'` with an `aria-label` because it's a significant visual element of the user experience.

## Performance Considerations

1. **Fixed Position:** Uses `position: fixed` to avoid reflow
2. **Controlled Overflow:** `overflow: hidden` prevents scrollbars
3. **Idle Main Thread:** The twinkle animates only opacity and fires no iteration events, so the browser runs it without waking the page's main thread
4. **Single Generation:** Stars generated once on mount, not on every render
5. **Dynamic Count:** Star count based on viewport width for responsive performance
6. **Memory Cleanup:** Every forced-animation timeout, including the first one `createStars()` schedules, is held in `forceAnimationTimeoutRef`, which the effect clears on unmount. The timeouts that mark shot stars spent are held in `spentTimeoutsRef` and cleared the same way, and each star's twinkle is cancelled when React removes the star
7. **Fade Effect:** Uses MUI Fade component for smooth appearance
8. **Analytics Throttling:** First hover tracked, subsequent hovers don't spam analytics

**Cleanup Logic:**

```typescript
useEffect(() => {
	createStars();

	const spentTimeouts = spentTimeoutsRef.current;

	// Cleanup timeouts on unmount to prevent memory leaks
	return () => {
		if (forceAnimationTimeoutRef.current) {
			clearTimeout(forceAnimationTimeoutRef.current);
		}

		spentTimeouts.forEach((timeout) => clearTimeout(timeout));
		spentTimeouts.clear();
	};
}, []);
```

## Integration

[`GeneralLayout`](../../../src/layouts/GeneralLayout.tsx) renders StarsBackground inside its `<main>` element, as a sibling of the page children and the PolicyDialogGate; the ConsentBanner sits outside `<main>`, before the navbar. Placement there rather than at the layout root keeps the starfield inside the flex item that grows to fill the viewport; its own `position: fixed` then takes it out of flow, so it paints behind the content regardless of where the page is scrolled. See [Layouts](../layouts.md) for the surrounding structure.

## Testing

Test file: [`src/components/Stars/StarsBackground.test.tsx`](../../../src/components/Stars/StarsBackground.test.tsx)

**Test Coverage:**

- Stars render inside the `role='img'` container named "Starry background", whose `sky` ID the aaaahhhh helper looks up
- The generated count uses the viewport width capped at `MAX_STARS`, with `Math.random` held fixed
- Hovering stars logs the `stars-triggered` analytics event once, however many are hovered
- Once every star is spent, the field regenerates with fresh stars and the forced shooting resumes
- Regenerating the field adds no CSS rules
- The aaaahhhh easter egg leaves unshot stars without a background image
- Each star runs one Web Animation, cancelled when the star is shot or unmounted
- Unmounting leaves no pending timer, whether before the first forced shooting star or while a star is shooting

## Customization

To customize the background:

1. **Star Count:** Adjust `Math.floor(Math.random() * (maxStars / 2)) + 10` in `createStars()`
2. **Star Size:** Modify `Math.random() * 5 + 1` (currently 1-6px)
3. **Animation Speed:** Change `Math.random() * 5` for twinkle duration
4. **Shooting Star Speed:** Adjust `Math.random() * 4 + 1` in `handleStarAnimation`
5. **Background Color:** Inherited from global `body` background (`#131518`)
6. **Star Color:** Modify `background: '#ffffff50'` in `starSx`
7. **Auto-trigger Threshold:** Change `THRESHOLDS.MIN_STARS_FOR_ANIMATION` in [src/constants/index.ts](../../../src/constants/index.ts) to control how small the unused pool may get before the field regenerates
8. **Initial Trigger Delay:** Change `DELAYS.STAR_ANIMATION_INITIAL` in [src/constants/index.ts](../../../src/constants/index.ts) to control the pause between the first render and the first forced shooting star
9. **Star Cap:** Change `MAX_STARS` in [src/constants/index.ts](../../../src/constants/index.ts) to raise or lower the 600-pixel width cap used to generate the random star count

## Visual Effect

```mermaid
stateDiagram-v2
    accTitle: Star Twinkle Animation Life Cycle
    accDescr {
        The cycle starts at Visible with opacity 1, moves to Fading for a random duration, then Dim with opacity 0.5,
        then Brightening for a random duration, and returns to Visible. The cycle has no terminal state.
    }
    [*] --> Visible: opacity 1
    Visible --> Fading: random duration
    Fading --> Dim: opacity 0.5
    Dim --> Brightening: random duration
    Brightening --> Visible: opacity 1
```

## Related Documentation

- [GeneralLayout](../layouts.md)
- [Components Overview](./index.md)
- [Global Styles](../../../src/styles/globals.scss)

---

💡 **Tip:** The starfield creates depth and visual interest without distracting from content. Keep star count reasonable for performance.
