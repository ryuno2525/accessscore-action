# AccessScore - Website Accessibility Checker

**Check your website for ADA/WCAG 2.1 accessibility issues on every pull request.**

[![GitHub Action](https://img.shields.io/badge/GitHub%20Action-AccessScore-blue?logo=github)](https://github.com/marketplace/actions/accessscore-website-accessibility-checker)

AccessScore runs **16 automated accessibility checks** against your website and posts a detailed report as a PR comment — including your score, grade, ADA lawsuit risk tier, and prioritized fixes.

> **4,605 ADA website accessibility lawsuits were filed in 2024** — up 37% year-over-year. The average settlement is $5,000–$25,000. Don't ship inaccessible code.

---

## Quick Start

Add this to `.github/workflows/accessibility.yml`:

```yaml
name: Accessibility Check

on:
  pull_request:
    branches: [main]

jobs:
  accessibility:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Run AccessScore
        uses: ryuno2525/accessscore-action@v1
        with:
          url: 'https://your-website.com'
          threshold: 70
          fail-on-violation: true
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
```

That's it. Every PR will now be checked for accessibility issues.

---

## What It Checks

AccessScore runs **16 WCAG 2.1 checks** across 4 categories:

### Images & Media
| Check | Severity | WCAG |
|-------|----------|------|
| Image alt text presence | HIGH | SC 1.1.1 (Level A) |
| Alt text quality (not generic/filenames) | MEDIUM | SC 1.1.1 (Level A) |
| Video/audio captions (`<track>`) | HIGH | SC 1.2.2 (Level A) |
| Autoplay media without muted | MEDIUM | SC 1.4.2 (Level A) |

### Structure & Navigation
| Check | Severity | WCAG |
|-------|----------|------|
| Heading hierarchy (single H1, no skips) | MEDIUM | SC 1.3.1 (Level A) |
| Skip navigation link | MEDIUM | SC 2.4.1 (Level A) |
| ARIA landmarks (main, nav, header, footer) | MEDIUM | SC 1.3.1 (Level A) |

### Forms & Interactions
| Check | Severity | WCAG |
|-------|----------|------|
| Form input labels | HIGH | SC 1.3.1, 4.1.2 (Level A) |
| Button accessible names | HIGH | SC 4.1.2 (Level A) |
| Link text quality (not "click here") | MEDIUM | SC 2.4.4 (Level A) |
| Tab order (no positive tabindex) | MEDIUM | SC 2.4.3 (Level A) |

### Document & Meta
| Check | Severity | WCAG |
|-------|----------|------|
| HTML lang attribute | HIGH | SC 3.1.1 (Level A) |
| Page title | HIGH | SC 2.4.2 (Level A) |
| Viewport zoom not disabled | HIGH | SC 1.4.4 (Level AA) |
| Table headers | MEDIUM | SC 1.3.1 (Level A) |
| Iframe titles | MEDIUM | SC 4.1.2 (Level A) |

---

## Inputs

| Input | Required | Default | Description |
|-------|----------|---------|-------------|
| `url` | **Yes** | — | The website URL to scan |
| `threshold` | No | `70` | Minimum score (0-100) to pass |
| `fail-on-violation` | No | `true` | Fail the action when score is below threshold |

---

## Outputs

| Output | Description | Example |
|--------|-------------|---------|
| `score` | Accessibility score (0-100) | `82` |
| `grade` | Letter grade | `B` |
| `risk-tier` | ADA lawsuit risk level | `MODERATE` |
| `issues-count` | Total issues found | `7` |

### Using Outputs

```yaml
- name: Run AccessScore
  id: a11y
  uses: ryuno2525/accessscore-action@v1
  with:
    url: 'https://your-website.com'
  env:
    GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}

- name: Use results
  run: |
    echo "Score: ${{ steps.a11y.outputs.score }}"
    echo "Grade: ${{ steps.a11y.outputs.grade }}"
    echo "Risk: ${{ steps.a11y.outputs.risk-tier }}"
```

---

## PR Comment

When run on a pull request with a `GITHUB_TOKEN`, AccessScore automatically posts (or updates) a comment with:

- Overall score and grade
- ADA lawsuit risk tier with estimated exposure range
- Pass/fail status for all 16 checks
- Failing elements with WCAG references
- Links to get a full prioritized fix report

<!-- Screenshot placeholder: PR comment example -->

---

## Risk Tiers

AccessScore's risk model is based on publicly available ADA lawsuit data:

| Tier | Score Range | Est. Exposure | Description |
|------|-------------|---------------|-------------|
| 🟢 LOW | 90-100 | $0–$2,000 | Minimal issues. Low lawsuit risk. |
| 🟡 MODERATE | 70-89 | $2,000–$10,000 | Several issues. Moderate risk if complaint filed. |
| 🟠 HIGH | 60-69 | $10,000–$35,000 | Multiple serious violations. High lawsuit risk. |
| 🔴 CRITICAL | 0-59 | $25,000–$75,000+ | Severe barriers. Immediate remediation needed. |

---

## Examples

### Block PRs below score 80

```yaml
- uses: ryuno2525/accessscore-action@v1
  with:
    url: 'https://staging.your-app.com'
    threshold: 80
    fail-on-violation: true
  env:
    GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
```

### Report only (never fail)

```yaml
- uses: ryuno2525/accessscore-action@v1
  with:
    url: 'https://your-app.com'
    threshold: 0
    fail-on-violation: false
  env:
    GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
```

### Scan staging deployment

```yaml
name: A11y on Deploy Preview
on:
  deployment_status:

jobs:
  accessibility:
    if: github.event.deployment_status.state == 'success'
    runs-on: ubuntu-latest
    steps:
      - uses: ryuno2525/accessscore-action@v1
        with:
          url: ${{ github.event.deployment_status.target_url }}
          threshold: 70
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
```

---

## Why Accessibility Matters

- **4,605 ADA website lawsuits** filed in 2024 (up 37% YoY)
- **67%** of lawsuits target businesses under $25M revenue
- Average single-plaintiff settlement: **$5,000–$25,000**
- Serial ADA plaintiffs file **50+ lawsuits per year**
- **DOJ has affirmed** that websites are covered under ADA Title III
- **Illinois ADA lawsuits** up 745% year-over-year

Automated accessibility checks on every PR catch issues before they reach production.

---

## Full Report

AccessScore's free scan gives you the score, grade, and top issues. For a complete prioritized remediation plan with code examples, visit:

**[https://accessscore.autonomous-claude.com](https://accessscore.autonomous-claude.com)**

---

## License

MIT
