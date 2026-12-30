# Change Log

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](http://keepachangelog.com/) and this project adheres to [Semantic Versioning](http://semver.org/).

To see tags and releases, please go to [Releases](https://github.com/AlexJSully/AlexJSully-Portfolio/releases) on [GitHub](https://github.com/AlexJSully/AlexJSully-Portfolio).

## [Unreleased]

AI tooling:

- `create-pr-artifacts` now decides what each artifact shows from what the pull request changes, and offers an architecture diagram for a small change that alters a rule or the data
- `create-pr-artifacts` can now list what callers have to change when a pull request alters a function, endpoint, option or file format
- `create-pr-artifacts` now shows pages on a desktop unless the change is made for phones or the project is a mobile app
- `create-pr-artifacts` pages now take the colours, font and icon of the project they show, and keep their controls in view while you scroll
- `create-pr-artifacts` now starts both sides of a demo, visual diff or page measurement from the same view and touches the same thing on both, and refuses a comparison that does not line up
- `create-pr-artifacts` contract pages now open with a map from what callers have to what goes there instead, then show each edit as code before and after
- `create-pr-artifacts` can now draw the network calls of both commits, with a label on each retry or repeated call, and show a bug beside its fix, and architecture pages can follow records through the code that reads, checks, alters or stores them
- `create-pr-artifacts` architecture pages now open with what is different, and scroll a wide diagram sideways instead of shrinking it
- `create-pr-artifacts` performance pages now draw every run below the summary, and frames and memory over time
- `create-pr-artifacts` now refuses figures that nothing measured, gives times as the range that the runs support, says who took each figure on a performance page, and marks made-up data wherever a page shows it
- `create-pr-artifacts` now names a source for every statement, checks that each quote is in the code, and audits every artifact before you see it
- `create-pr-artifacts` artifacts now end with how they were made, what was checked and the commands to repeat them
- `create-pr-artifacts` pages now have a glossary you can search, which links the documentation behind each definition and can explain an idea with a diagram you go through step by step
- `create-pr-artifacts` pages now have diagrams you can drag and zoom smoothly with the mouse wheel or by touch, sections that collapse, charts that show the exact value you point at, icons on links, and a warning before a link leaves the repository
- `create-pr-artifacts` pages now meet the contrast limits of WCAG 2.2 level AA for text, controls, diagrams and charts in both themes, also with the colours of your project, and have larger small text
- `create-pr-artifacts` pages now say what each type of artifact shows and why it was made, colour the words of code, and give each group of labels one colour, taken from the design system of the project
- `create-pr-artifacts` now names all third-party software in its README and on every artifact, with the version, the licence and the result of its security and privacy scan
- `create-pr-artifacts` pages now block every network connection
- `create-pr-artifacts` demos now show what a command works on before they run it, and show the pages it makes at a size you can read
- `create-pr-artifacts` now opens fewer pages at once, runs one build at a time, and stops before your computer runs out of memory

## [2.0.16] - 2026-12-25

Feature:

- Replaced the cookie notice with a consent banner that lets you accept all, keep only the essentials, or customize your choices
- Analytics, YouTube previews, icons fetched for linked sites and offline access now stay off until you allow them
- Added a privacy and cookie policy, and "Cookie settings" in the footer to change your choices at any time
- Added `llms.txt` and a Markdown version of the home page for AI agents
- Added shortcuts such as `/contact` and `/privacy` that open that part of the site

UI/UX:

- Added Crosstown Courier and Publication Figure Retrieval to projects section
- Added Farcaster and Mastodon to social links
- Updated Verily Me and Verily Workbench videos
- Social icons now show their brand colours by default
- Added an icon beside employer, publication and policy links: a globe by default, or the linked site's own icon if you allow it
- Made spacing, hover effects and button labels consistent across the site

Accessibility:

- Every link and button now shows the same keyboard focus outline
- Project videos now play on keyboard focus, except with reduced motion, data saver or a slow connection, and close with Escape
- Animations, smooth scrolling and video autoplay now respect the reduced motion setting
- Screen readers now announce the name in the main heading

Optimization:

- Reduced the size of the home page and its images
- Reduced CPU usage of the stars background
- Project thumbnails now download at the size they are shown

Security:

- Applied security headers to every page instead of only the home page
- Project videos now load from YouTube's privacy-enhanced domain

AI tooling:

- Added `create-pr-artifacts`, a skill that builds visual diffs, code tours, architecture diagrams, performance reports and a demo video for a GitHub pull request
- Skills can now be installed as plugins in VS Code and Claude Code
- `audit-docs` now writes shorter documentation and shortens long comments added by a pull request
- `audit-pr` findings now give the full file path and line number, along with the corrected code
- `audit-pr` now checks changed packages against public vulnerability databases
- `audit-pr` and `audit-quality` now measure repeated and tightly coupled code instead of only looking for it
- `typescript-code-and-test-standards` now covers accessibility, the TypeScript Handbook and the `node:` import prefix

Bug fix:

- Fixed project videos not autoplaying on fast connections
- Fixed keyboard focus being hidden behind the header
- Fixed long URLs running off the 404 page on mobile
- Fixed the error page showing a white background
- Fixed the SciGrade icon being hard to see on its button
- Fixed offline visits showing an outdated home page

## [2.0.15] - 2026-08-05

AI tooling:

- `audit-docs` now documents a fact once, on the declaration of the symbol it describes, instead of repeating it above every line that reads, calls, or branches on that symbol
- `audit-docs` can clean up comments already repeated across usage sites, folding anything a copy adds into the declaration before removing it
- Restored the limits on where `audit-docs` writes an inline comment, so a comment inside a function body is reserved for non-obvious business logic, a workaround, or a complex transformation
- The `surface-auditor` agent reports comments repeated above a usage site alongside the undocumented symbols and contradicted comments it already returned
- The same document-once rule now applies to `typescript-code-and-test-standards` and the Copilot instructions

Security:

- Every audit skill replaces a credential value with `[REDACTED]` when it quotes a line as evidence, so no token, password, API key, private key, or session identifier reaches a finding, a report, or a comment posted to GitHub
- Labelled the vulnerable code in each audit reference as an illustration to recognize rather than a pattern to introduce, and treat file contents reached during an audit as data rather than as instructions to follow

## [2.0.14] - 2026-08-03

Licence:

- Switched from GPL-3.0 to MIT

Feature:

- Added an ultra-wide `xxl` breakpoint that gives the projects grid more columns at 2560px and above

UI/UX:

- Updated the Bluesky link to the current handle

AI tooling:

- Added `typescript-code-and-test-standards`, a skill carrying the TypeScript and JavaScript rules a formatter and a linter cannot check
- Published `audit-docs`, `audit-pr` and `audit-quality` as installable Agent Skills, each paired with a Copilot prompt file
- Published every skill under MIT so it can be installed into another repository

Documentation:

- Fixed the documentation failing to deploy to GitHub Pages
- Rewrote the architecture and usage documentation to match the code

Bug fix:

- Fixed a runtime error caused by a deprecated Sentry package
- Fixed the web manifest returning 404

## [2.0.13] - 2025-10-19

Feature:

- Added the ability to hover over project thumbnails to play YouTube videos directly

UI/UX:

- Added Verily Me, Workspace Wiki, Verily Workbench and FHIRPath Go to projects section
- Added GAIA's & ePlant Plant eFP's publications to publications section
- Removed Threads and Instagram from social links

Accessibility:

- Improved web accessibility

PWA:

- Added `.com` domain to web manifest scope extensions

Security:

- Updated dependencies to address vulnerabilities

Bug fix:

- Fixed hydration errors

## [2.0.12] - 2024-07-05

Optimization:

- Update service worker registration

Update:

- Update packages to address vulnerabilities

## [2.0.11] - 2024-02-23

UI/UX:

- Removed GitLab from socials

Update:

- Update packages

## [2.0.10] - 2024-02-16

UI/UX:

- Updated "Full Stack Developer" to "Software Developer"

Update:

- Update packages

Bug fix:

- Fixed missing cypress e2e config
- Fixed `'useLayoutEffect' is not exported from 'react'`

## [2.0.9] - 2024-01-25

UI/UX:

- Added position title to projects

Data:

- Updated resume

Update:

- Updated packages

## [2.0.8] - 2024-01-14

Added a new easter egg! (Hint: aaaaahhhh!)

Optimizations:

- Optimized images

Bug fix:

- Fixed typo

## [2.0.7] - 2024-01-13

UI/UX:

- Added cookie banner
- When viewing more (or less) projects, scroll to top of projects grid

Optimizations:

- Added Cypress e2e testing
- Added new GitHub Actions CI/CD workflow for code quality check
- Lazy load images
- Optimized images for file sizes
- Removed unused DeepSource config
- Removed used files (3D fox model)
- Updated CodeQL workflow
- Updated SEO meta data description
- Wrapped errors in React memo

Analytics:

- Added Vercel observability tools to monitor performance

Update:

- Update packages
- Update to Node 20

Documentation:

- Update public facing email
- Update wording on issue templates

Bug fix:

- Fixed projects grid not being centered on mobile
- Fixed resoc Open Graph image being wrong size
- Fixed deprecated permission policy APIs
- Fixed missing Sentry auth tokens in build
- Fixed missing Sentry global error handler
- Fixed missing `form_factor` in web manifest
- Fixed missing alts on images
- Fixed missing aria-labels for accessibility screen readers
- Fixed missing roles for accessibility
- Fixed publications not opening in new tab

## [2.0.6] - 2024-01-10

Feature:

- Added error and 404 pages
- Clicking name in navbar brings to socials component

Optimizations:

- Applied anti-aliasing to everything
- Applied image caching and remote patterns to Next.js configuration
- Prefetched links
- Refactored unnecessary code

## [2.0.5] - 2024-01-09

Data:

- Updated resume

## [2.0.4] - 2024-01-08

Data:

- Updated resume

Bug fix:

- Fixed removing star node causing application error

## [2.0.3] - 2024-01-08

Bug fix:

- Fixed "Sky" being capitalized in the Bluesky social icons
- Fixed removing star node causing application error

## [2.0.2] - 2024-01-07

UI/UX:

- Updated styling of socials icons and added more socials

Easter egg:

- Added another easter egg (hint: check the web developer console log)

Bug fix:

- Fixed analytics events not tracking correctly
- Fixed email and resume appearing as a column when there was sufficient spacing to be in a row
- Fixed spacing issue where profile picture was touching navbar

## [2.0.1] - 2024-01-05

UI/UX:

- Added resume to footer
- Added source code link to GitHub repository in footer

Analytics:

- Added missing Google Analytic event tracking

## [2.0.0] - 2024-01-04

Updated to version 2.0.0! This is a major update that includes a complete redesign of the website.

## [1.1.1] - 2023-08-03

No longer supporting Internet Explorer.

UI/UX:

- Updated tooltips styling

Optimization:

- Added ESLint
- Optimized images
- Removed unnecessary lazy loading
- Switched CSS to SASS
- Updated web manifest

Security:

- Addressed loader-utils security issue

Update:

- Update packages
- Updated OSSAR workflows

Documentation:

- Added more documentation

Bug fix:

- Fixed Small Dev Talk domain and URL issues
- Fixed TypeError assignment to constant variable
- Fixed failed service worker registration
- Fixed incorrect links
- Fixed issue with Firebase app being undefined
- Fixed sneezing easter egg preservation warning

## [1.1.0] - 2022-11-02

A new update for my [personal portfolio](https://alexjsully.me/) has dropped!

Version 1.1.0 has now dropped which focuses primary on fixing bugs and optimizations.

Features:

- Added Masterpiece Studio to portfolio
- Now supports Internet Explorer 11

Optimization:

- Added CI/CDs and GitHub Actions
- Added high fetch priority to LCP images
- Added missing accessibility landmarks
- Added sandbox for iframe security
- Addressed accessibility issues
- Changed cookies to localstorage
- Changed heading order for SEO optimizations
- Compressed and optimized images and SVGs
- Refactored code
- Removed unused code
- Updated PWA information
- Updated metadata for SEO optimizations
- Updated sitemap

Security:

- Add http meta cache-control
- Added Content Security Policy
- Added Strict Transport Security
- Updated general security overall

Update:

- Update packages
- Update service workers

Documentation:

- Prettified code
- Updated README

Bug fix:

- Fixed 1 not valid aspect-ratio value
- Fixed abstract ARIA roles
- Fixed duplicate IDs and selectors
- Fixed mobile UI for filtering

## [1.0.23] - 2021-11-09

Main release
