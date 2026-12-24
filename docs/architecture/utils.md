# Utils Module Documentation

This document describes the utility functions in the Alexander Sullivan's Portfolio project, their technical details, and integration patterns.

## Purpose

Utils provide general-purpose functions for network checks, cookie consent, and other logic not specific to UI or data. They help keep business logic clean and reusable.

## Structure

**Location:** [src/util/](../../src/util/isNetworkFast.ts)

### Available Utilities

- [`isNetworkFast.ts`](../../src/util/isNetworkFast.ts) - Detects network speed to decide whether to autoplay project preview videos
- [`useVideoPreview.ts`](../../src/util/useVideoPreview.ts) - Decides when a project card shows its preview video, from hover, keyboard focus, scrolling, and Escape
- [`logInteraction.ts`](../../src/util/logInteraction.ts) - Logs a visitor's click or hover to analytics; see [Firebase configuration and usage](./configs.md#firebase-configuration-and-usage)
- [`consent/`](../../src/util/consent/consentStore.ts) - Stores the visitor's consent choices, reads them in React, clears what a refused purpose stored, and chooses which end of the window the banner sits at; see [Consent](./consent.md) and [Consent Banner](./components/consent-banner.md)
- [`locationHash.ts`](../../src/util/url/locationHash.ts) - Reads the URL fragment in React and clears it
- [`linkIcon.ts`](../../src/util/linkIcon.ts) - Chooses the mark for a link and builds the generated globe, so [`LinkIcon`](../../src/components/link-icon/LinkIcon.tsx) stays a thin renderer
- [`panelState.ts`](../../src/util/panelState.ts) - Opens and closes panels such as the policy dialog, either on request without changing the URL or from a redirect's fragment
- [`runWhenIdle.ts`](../../src/util/runWhenIdle.ts) - Runs work once the browser is idle, falling back to the next macrotask where `requestIdleCallback` is missing
- [`focusMainContent.ts`](../../src/util/focus/focusMainContent.ts) - Moves focus to the `<main>` element when a closing overlay has nowhere better to return it, used by the consent banner and the policy dialog
- [`focusWithoutTabStop.ts`](../../src/util/focus/focusWithoutTabStop.ts) - Moves focus to an element that is not a control, such as a page section, without leaving a tab stop on it, used by the navbar and `focusMainContent()`
- [`useFocusReturn.ts`](../../src/util/focus/useFocusReturn.ts) - Remembers where focus was before it entered the consent banner, and returns it there when the banner closes
- [`isModifiedClick.ts`](../../src/util/isModifiedClick.ts) - Tells whether a modifier key was held during a click, so the navbar, [`PanelLink`](../../src/components/panel-link/PanelLink.tsx), and [`GoHomeLink`](../../src/components/go-home-link/GoHomeLink.tsx) leave a click that opens a new tab to the browser
- [`getThumbnailRatios.ts`](../../src/util/getThumbnailRatios.ts) - Reads each project thumbnail's width over its height from the file on the server, so [`ProjectCard`](../../src/components/projects/card/ProjectCard.tsx) asks for the width it shows
- [`absoluteUrl.ts`](../../src/util/url/absoluteUrl.ts) - Resolves a site path against the canonical site URL from [`profile.ts`](../../src/data/profile.ts)
- [`doiUrl.ts`](../../src/util/url/doiUrl.ts) - Builds the `https://doi.org/` address of a publication from its Digital Object Identifier (DOI)
- [`negotiateContentType.ts`](../../src/util/negotiateContentType.ts) - Chooses HTML, Markdown, or 406 from an `Accept` header
- [`markdown/`](../../src/util/markdown/homeMarkdown.ts) - Builds the Markdown home page, the policy, the Markdown 404 body, and `llms.txt` from the data modules, and wraps Markdown in a response with the negotiation headers

`negotiateContentType.ts` and `markdown/` serve agents; see [Agent Readiness](./agent-readiness.md).

## Network Detection Utility

The `isNetworkFast()` function checks the user's network connection speed using the [Network Information API](https://developer.mozilla.org/en-US/docs/Web/API/Network_Information_API) and helps decide whether to autoplay the project preview video by appending `&autoplay=1` to its YouTube embed URL.

### Usage

[`useVideoPreview()`](../../src/util/useVideoPreview.ts) builds the preview video's embed URL, appending autoplay only on a fast network and only for a visitor who does not prefer reduced motion:

```tsx
import { REDUCED_MOTION_QUERY } from '@constants/index';
import { isNetworkFast } from '@util/isNetworkFast';

function canAutoplay(): boolean {
	return isNetworkFast() && !window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

function getEmbedURL(videoURL: string): string {
	return canAutoplay() ? `${videoURL}&autoplay=1` : videoURL;
}
```

### How It Works

The function checks two network characteristics:

```mermaid
flowchart TD
    accTitle: Network Speed Detection Decision Tree
    accDescr: Decision tree showing how isNetworkFast checks Connection API availability, save data mode, and the effective connection type to determine if the network is fast enough for video autoplay
    A["isNetworkFast() called"] --> B{"Connection API<br/>available?"}
    B -->|No| C["Assume fast<br/>(return true)"]
    B -->|Yes| D{"Save Data<br/>mode?"}
    D -->|Yes| E["Return false"]
    D -->|No| F{"Effective type"}
    F -->|2g, 3g, slow-2g| G["Return false"]
    F -->|4g or absent| H["Return true"]
```

### Detection Criteria

The function returns `false` (slow network) if either of these conditions is true:

| Condition      | Threshold             | Type            |
| -------------- | --------------------- | --------------- |
| Save Data mode | Enabled               | Boolean flag    |
| Network type   | `2g`, `3g`, `slow-2g` | Connection type |

It does not compare the raw `downlink` and `rtt` estimates against cut-offs. Browsers round them coarsely, so a reading near a fixed threshold flips between visits, while `effectiveType` is derived from the same measurements with smoothing.

The slow network types are defined in [src/constants/index.ts](../../src/constants/index.ts).

### Integration Points

- [`useVideoPreview()`](../../src/util/useVideoPreview.ts), which [ProjectCardFrame](../../src/components/projects/card/frame/ProjectCardFrame.tsx) calls, uses `isNetworkFast()` to decide whether to autoplay a card's video, and whether keyboard focus shows it at all
- The `DELAYS.PROJECT_HOVER_VIDEO` delay before showing the preview video is the same for hover and keyboard focus and is independent of `isNetworkFast()`

## Integration & Relationships

- **Used by:** [`isNetworkFast()`](../../src/util/isNetworkFast.ts) has one caller, [`useVideoPreview()`](../../src/util/useVideoPreview.ts)
- **Depends on:** [Network constants](../../src/constants/index.ts) for thresholds
- **Testing:** every utility has a colocated test, such as [`isNetworkFast.test.ts`](../../src/util/isNetworkFast.test.ts) and [`consentStore.test.ts`](../../src/util/consent/consentStore.test.ts)

## Related Docs

- [System Architecture](./index.md)
- [Constants Documentation](./constants.md)
- [Helpers Documentation](./helpers.md)
- [Components Documentation](./components/index.md)
