# Projects Documentation

## Overview

This document explains how the projects grid is displayed and how to add new projects to the codebase.

## Projects Grid Display

The projects grid is displayed using the `ProjectsGrid` component located in [ProjectsGrid.tsx](../../../src/components/projects/ProjectsGrid.tsx). It is a Server Component that renders one [`ProjectCard`](../../../src/components/projects/card/ProjectCard.tsx) per project, so the project data and the project-only icons stay out of the browser's JavaScript.

Three client components hold the interactive parts, and receive server-rendered elements as props:

- [`ProjectsView`](../../../src/components/projects/view/ProjectsView.tsx): the heading, the grid, and the "View more projects" button
- [`ProjectCardFrame`](../../../src/components/projects/card/frame/ProjectCardFrame.tsx): a card's layout, thumbnail link, and preview video
- [`ProjectLinkButton`](../../../src/components/projects/card/link-button/ProjectLinkButton.tsx): one of a card's link buttons, with its tooltip

### Key Elements

- **State Management:** `ProjectsView` holds whether every project is shown, and each `ProjectCardFrame` holds whether its video shows, through [`useVideoPreview()`](../../../src/util/useVideoPreview.ts). Both take their content as rendered elements, so showing the video re-renders one frame but not the thumbnail, text, or links inside it.
- **Grid Layout:** Responsive grid via MUI `Grid`/`Stack` and CSS-in-JS styles.
- **Project Colour:** `ProjectCardFrame` sets the project's `color` as the `--project-color` CSS custom property, and its styles read that property. Every card and link button therefore shares one CSS class, instead of repeating the full style once per colour in the page's HTML.
- **Project Cards:** Thumbnail, name, title, employer, resource links. `ProjectsGrid` imports the project data from `src/data/projects.ts`.
- **Analytics:** The client components call [`logInteraction()`](../../../src/util/logInteraction.ts) for user interactions (e.g., clicking a project link or viewing details).
- **Network-Aware:** Uses `isNetworkFast()` utility to conditionally enable video autoplay, which is also off for a visitor who prefers reduced motion.
- **Consent-Gated Video:** The preview video renders only when the visitor has allowed Embedded videos (`media` in the stored consent); see [Consent](../consent.md).
- **Employer Link Icon:** The employer link carries a [`LinkIcon`](../../../src/components/link-icon/LinkIcon.tsx).
- **Thumbnail:** Rendered with `next/image`; see [Adding Thumbnail Images](#adding-thumbnail-images). The first showcased project's thumbnail loads at once and at high priority, because on a phone it is the Largest Contentful Paint (LCP), the largest text or image painted while the page loads. Every other thumbnail loads lazily.
- **Preview Delay:** On a card with a video the visitor allows, the video shows once the card has been hovered or has held keyboard focus, with the page not scrolling, for `DELAYS.PROJECT_HOVER_VIDEO` (1000ms). Each scroll restarts the wait, because starting the YouTube player while the page is moving makes the scroll jump. The video covers the thumbnail instead of replacing it, because removing the element under the pointer can lose the `mouseleave` event that stops the video. Where the video would not autoplay, only a hover shows it, because the keyboard cannot reach the player to start it.
- **Closing the Video:** The card returns to its thumbnail when the pointer leaves, when focus moves out of a card that is not hovered, or on Escape, after which it stays closed while focus moves within the card. The video is not a tab stop, because key presses inside the player, Escape among them, never reach the page.
- **Memory Management:** `useVideoPreview()` cancels the pending video and removes its scroll listener when the video shows, when the preview closes, and when the card unmounts.
- **Headings:** The section is named by its `h2`, and each project name is an `h3` below it.

### Flowchart

```mermaid
flowchart LR
    accTitle: Projects Grid Data Flow
    accDescr: ProjectsGrid component imports projects data and maps each project to a ProjectCard inside ProjectsView. ProjectCard renders the thumbnail image, name, title/employer, and action links, and passes them to ProjectCardFrame, which adds the network-aware preview video
    A[ProjectsGrid Component] -->|Imports| B[Projects Data]
    B --> C[Maps Projects to Cards]
    C -->|Inside ProjectsView| D[ProjectCard Component]
    D --> E[Project Thumbnail]
    D --> F[Project Name]
    D --> G[Project Title - Employer]
    D --> I[Links]
    E --> J[Thumbnail Image]
    I --> K[Link Buttons]
    D -->|Passes content to| M[ProjectCardFrame Component]
    M --> L[YouTube Video]
```

### Showing all projects

Every project is rendered into the grid, but a card whose `showcase` is not `true` is laid out with `display: 'none'` until the reader presses "View more projects". `ProjectsView` states the view in the grid's `data-view` attribute, and each card's own style reads it, so switching re-renders no card. The heading tracks the same state, reading "Featured Projects" or "All Projects". Toggling also scrolls the grid back into view, but only when the grid title has left the viewport, so pressing the button while the heading is already on screen does not move the page.

## Adding a project

Add an object to the `projects` array in [projects.ts](../../../src/data/projects.ts). The `Projects` interface in that same file is the authority on the shape; each field carries its own documentation comment there. Six fields are required:

- `name`, the display name on the card
- `id`, unique, and reused as the thumbnail directory name
- `title`, the role or subtitle shown beneath the name
- `url`, where the card links
- `urls`, the array of buttons, each with `text`, `tooltip`, `icon`, and `url`
- `color`, a hex string the card tints its background and border with

The rest are optional: `description`, `employer` (a `name` and a `url`, since the employer renders as a link), `publication`, `type`, `dates`, `showcase`, `objectFit` (defaults to `cover`), and `youtubeURL`.

Supply `youtubeURL` as an embed URL to give the card a preview video, which plays only once the visitor allows Embedded videos. Autoplay is not part of the stored value: [`useVideoPreview()`](../../../src/util/useVideoPreview.ts) appends `&autoplay=1` at render time, and only when [`isNetworkFast()`](../../../src/util/isNetworkFast.ts) reports a fast connection and the visitor does not prefer reduced motion.

### Adding Thumbnail Images

The card builds its image path from the project ID, as `/images/projects/{id}/thumbnail.webp`, so the directory name and the file name are both fixed by the code rather than configurable:

1. **Create a new directory** under the projects image directory, named exactly the project's `id`.
2. **Add the thumbnail image** to that directory, named `thumbnail.webp` and at most 1280 pixels wide, which [ProjectsGrid.test.tsx](../../../src/components/projects/ProjectsGrid.test.tsx) checks.

`next/image` serves the file in several widths, and `getThumbnailSizes()` in [ProjectCard.tsx](../../../src/components/projects/card/ProjectCard.tsx) tells the browser which one each breakpoint needs. It asks for the card's own width. A thumbnail wider than the card's 4:3 frame is scaled up to fill it and then cropped, so the function asks for proportionally more, unless `objectFit` is `contain`, which shows the whole thumbnail inside the frame. The home page reads each thumbnail's shape from its file at build time, through [getThumbnailRatios.ts](../../../src/util/getThumbnailRatios.ts). Update the widths in `getThumbnailSizes()` when the grid's column counts or `maxWidth` change.

A missing thumbnail or a mismatched directory name fails the build, since `getThumbnailRatios()` opens every project's thumbnail.

## Related Docs

- [Component Overview](./index.md)
- [Data Architecture](../data.md) - The `Projects` interface and how data reaches components
- [Images & Icons](../images.md) - Thumbnail conventions and the icon system
- [System Architecture](../index.md)
