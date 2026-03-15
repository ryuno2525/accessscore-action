# CLAUDE.md — AccessScore GitHub Action

## Purpose
GitHub Action that runs 16 ADA/WCAG accessibility checks on a URL and posts results as a PR comment. Distribution channel for AccessScore web product.

## Current State
- Status: **active**
- Created: 2026-03-15
- Last updated: 2026-03-15

## Architecture
- `action.yml` — GitHub Action metadata (node20, inputs/outputs)
- `src/index.js` — All 16 checks ported from AccessScore web TypeScript, plus PR comment logic
- `package.json` — Dependencies: @actions/core, @actions/github, cheerio
- Uses `@vercel/ncc` to bundle to `dist/index.js` for distribution

## Checks (16 total — identical to AccessScore web)
1. Image alt text (HIGH)
2. Alt text quality (MEDIUM)
3. Media captions (HIGH)
4. Autoplay muted (MEDIUM)
5. Heading hierarchy (MEDIUM)
6. Skip navigation (MEDIUM)
7. ARIA landmarks (MEDIUM)
8. Form labels (HIGH)
9. Button labels (HIGH)
10. Link text quality (MEDIUM)
11. Tab order (MEDIUM)
12. HTML lang attribute (HIGH)
13. Page title (HIGH)
14. Viewport zoom (HIGH)
15. Table headers (MEDIUM)
16. Iframe titles (MEDIUM)

## What Works
- All checks are pure regex/string-based (no browser needed), same as web version
- PR comment updates existing comment on re-runs (no spam)
- Includes CTA links to AccessScore web for full reports

## Gotchas
- Must run `npm install && npm run build` to generate `dist/index.js` before publishing
- `@vercel/ncc` bundles all deps into a single file for GitHub Actions
- HTML is fetched server-side, so client-rendered SPAs won't be fully checked
- cheerio is declared as dependency but checks use regex (same as web) — cheerio available for future DOM-based checks

## Next Actions
- [ ] Run `npm install && npm run build` to generate dist/
- [ ] Test locally with act or manual node run
- [ ] Publish to GitHub Marketplace
- [ ] Add to AccessScore web homepage as a feature
- [ ] Create demo repo showing the action in use
