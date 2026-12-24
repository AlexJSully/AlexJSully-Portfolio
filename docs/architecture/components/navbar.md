# Navbar Component Documentation

This document details the navigation bar component that provides site-wide navigation and smooth scrolling.

## Overview

The Navbar component is a fixed-position navigation bar located in [`src/components/navbar/Navbar.tsx`](../../../src/components/navbar/Navbar.tsx). It provides navigation links with smooth scrolling behavior and analytics tracking.

## Component Structure

```mermaid
flowchart LR
    accTitle: Navbar Navigation Structure
    accDescr {
        Navbar contains Home Button, Projects Link, Publications Link, and Socials Link. Home Button scrolls to Page
        Top, Projects Link to Projects Grid, Publications Link to Publications, and Socials Link to Footer / Socials.
    }
    Navbar[Navbar] -->|Contains| Home[Home Button]
    Navbar -->|Contains| Projects[Projects Link]
    Navbar -->|Contains| Pubs[Publications Link]
    Navbar -->|Contains| Socials[Socials Link]

    Home -->|Scroll to| Top[Page Top]
    Projects -->|Scroll to| ProjectsGrid[Projects Grid]
    Pubs -->|Scroll to| PublicationsList[Publications]
    Socials -->|Scroll to| Footer[Footer / Socials]
```

## Key Features

### 1. Smooth Scrolling Navigation

The section links come from the `SECTION_LINKS` list, each with the name and content of one link; the name picks the section's ID from `SECTION_IDS` and completes the link's label and tooltip. On the home page, each section link calls `goToSection()`, which moves focus to the section and scrolls to it, so the next Tab press continues from there. After a key press, the section shows the site's focus ring:

```tsx
onClick={(event: MouseEvent) => handleClick(event, `navbar_${name}`, () => goToSection(SECTION_IDS[name]))}
```

The scroll is smooth through `scroll-behavior` in [globals.scss](../../../src/styles/globals.scss), which leaves it out for a visitor who prefers reduced motion. The same file sets `scroll-padding-top`, which stops a section or a focused element from landing under the fixed navbar.

### 2. Analytics Integration

`handleClick()` logs each navigation action using Firebase Analytics:

```typescript
logInteraction(eventName, 'click');
```

**Tracked Events:**

- `navbar_home` - Home button click
- `navbar_projects` - Projects link click
- `navbar_publications` - Publications link click
- `navbar_socials` - Socials link click

### 3. Responsive Design

Built with Material-UI AppBar and Toolbar components:

**AppBar Styling:**

- `backgroundColor: colors.page` - Dark background matching site theme
- `transition: 'all 0.5s ease-in-out'` - Smooth transitions for state changes

**Toolbar Styling:**

- `fontSize: '1.25rem'` - Larger text for better readability
- `height: '2rem'` - Compact height for minimal header footprint
- `justifyContent: 'space-between'` - Distributes navigation items evenly
- `transition: 'all 0.5s ease-in-out'` - Smooth transitions
- `zIndex: 10` - Ensures navbar stays above other content

Both components use the MUI `sx` prop for styling with these properties.

### 4. Path-aware Behavior

Uses Next.js `usePathname` hook to determine behavior. On the home page, `handleClick()` stops the navigation and goes to the target instead. On other pages, the link navigates to the home page first:

```typescript
const isHome = usePathname() === ROUTES.home;

if (isHome && !isModifiedClick(event)) {
	event.preventDefault();
	goToTarget();
}
```

A click with a modifier key held, such as Cmd or Ctrl, is left to the browser on every page, so it can open a new tab.

Prefetching is off on the home page, because every navbar link points to the home page and Next.js would download it a second time. On other pages the links keep the default prefetching.

## Navigation Items

### Home Button

**Icon:** `HomeRoundedIcon` from MUI
**Target:** Page top (`#content`)
**Tooltip:** "Home"

```tsx
<Tooltip arrow describeChild title='Home'>
	<IconButton aria-label='Home' component={Link} href={ROUTES.home}>
		<HomeRoundedIcon />
	</IconButton>
</Tooltip>
```

### Projects Link

**Target:** `#projects-grid` section
**Tooltip:** "View projects"
**Text:** "Projects"

### Publications Link

**Target:** `#publications` section
**Tooltip:** "View publications"
**Text:** "Publications"

### Socials Link

**Icon:** Profile picture (drawn avatar)
**Target:** `#socials` section (Footer)
**Tooltip:** "View socials"
**Behavior:** Displays a small profile image that links to the social media links in the footer

```tsx
<Tooltip arrow describeChild title='View socials'>
	<Box aria-label='See socials' component={Link} href='/#socials'>
		<Image alt='Logo' height={24} src={PROFILE_PICTURE} width={24} />
	</Box>
</Tooltip>
```

## Interaction Flow

```mermaid
sequenceDiagram
    accTitle: Navbar Navigation Interaction Sequence
    accDescr {
        User clicks Projects, then Socials. For each click, Navbar logs an event to Analytics and checks pathname with
        Router. On the home page, Navbar asks DOM for the matching section, moves focus to it, and scrolls to it. On another
        page, Navbar navigates Router to the matching home-page hash and Router scrolls DOM to that section.
    }
    participant User
    participant Navbar
    participant Router
    participant Analytics
    participant DOM

    User->>Navbar: Click Projects
    Navbar->>Analytics: Log event
    Navbar->>Router: Check pathname

    alt On Home Page
        Navbar->>DOM: getElementById('projects-grid')
        Navbar->>DOM: Focus the section and scroll to it
    else On Other Page
        Navbar->>Router: Navigate to /#projects-grid
        Router->>DOM: Scroll to section
    end

    User->>Navbar: Click Socials
    Navbar->>Analytics: Log event
    Navbar->>Router: Check pathname

    alt On Home Page
        Navbar->>DOM: getElementById('socials')
        Navbar->>DOM: Focus the section and scroll to it
    else On Other Page
        Navbar->>Router: Navigate to /#socials
        Router->>DOM: Scroll to section
    end
```

## Accessibility Features

1. **ARIA Labels:** All links have descriptive `aria-label` attributes
2. **Tooltips:** Every link has one, shown on hover and keyboard focus and exposed as the link's accessible description
3. **Keyboard Navigation:** Fully keyboard accessible
4. **Focus Management:** A section link moves focus to its section, through [`focusWithoutTabStop()`](../../../src/util/focus/focusWithoutTabStop.ts)
5. **Semantic HTML:** The toolbar is a `<nav>` named "Main", holding `<Link>` and `<IconButton>` components

## Styling

**Colors:**

- Background: `#131518` (dark gray)
- Text: Inherited from theme
- Hover: `colors.hover`, a fill behind the link that is lighter than the bar

**Transitions:**

- All transitions: `0.5s ease-in-out`
- Height: `2rem`
- z-index: `10` (ensures navbar stays on top)

## Testing

Test file: [`src/components/navbar/Navbar.test.tsx`](../../../src/components/navbar/Navbar.test.tsx)

**Test Coverage:**

- The navigation links render with their accessible names
- Each link is described by its tooltip
- On the homepage, each link logs its analytics event and scrolls to its section
- On the homepage, each section link moves focus to its section
- The links sit in the navigation landmark
- Off the homepage, the Home link logs its analytics event without calling `scrollIntoView`
- On the homepage, a modified click on any link is left to the browser
- The links prefetch off the homepage and not on it

## Usage Example

```tsx
import Navbar from '@components/navbar/Navbar';

// In layout or page
<Navbar />;
```

## Integration with Layout

[`GeneralLayout`](../../../src/layouts/GeneralLayout.tsx) renders the Navbar inside its root `<div id='content'>`, after the consent banner and ahead of the `<main>` element and the footer. That root element is also the Home button's scroll target, so the button returns the reader to the top of the whole layout rather than to the top of the page content. See [Layouts](../layouts.md) for the surrounding structure.

## Scroll Target IDs

The component relies on the following element IDs:

- `content` - Page container (`PAGE_ID`)
- `projects-grid` - Projects section
- `publications` - Publications section
- `socials` - Socials section (Footer)

They are named in [routes.ts](../../../src/constants/routes.ts), which the elements carrying them also read.

## Performance Considerations

- **Client Component:** Uses `'use client'` for browser APIs
- **Lightweight:** Minimal re-renders
- **Fixed Position:** Always visible during scroll
- **Analytics Batching:** Firebase handles event batching

## Related Documentation

- [GeneralLayout](../layouts.md)
- [Firebase Analytics](../configs.md#firebase-configuration-and-usage)
- [Components Overview](./index.md)

---

💡 **Tip:** Use descriptive `aria-label` and `id` attributes for smooth scrolling to work correctly.
