const core = require("@actions/core");
const github = require("@actions/github");
const cheerio = require("cheerio");
const https = require("https");
const http = require("http");

// ============================================================
// URL Fetcher
// ============================================================

function fetchUrl(url, timeout = 15000) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith("https") ? https : http;
    const req = client.get(url, { headers: { "User-Agent": "AccessScore-Action/1.0" } }, (res) => {
      // Follow redirects (up to 5)
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        const redirectUrl = new URL(res.headers.location, url).href;
        return fetchUrl(redirectUrl, timeout).then(resolve).catch(reject);
      }
      if (res.statusCode !== 200) {
        return reject(new Error(`HTTP ${res.statusCode} fetching ${url}`));
      }
      let data = "";
      res.on("data", (chunk) => {
        data += chunk;
        if (data.length > 500000) {
          req.destroy();
          resolve(data); // Return what we have (500KB limit)
        }
      });
      res.on("end", () => resolve(data));
    });
    req.on("error", reject);
    req.setTimeout(timeout, () => {
      req.destroy();
      reject(new Error(`Timeout fetching ${url}`));
    });
  });
}

// ============================================================
// Accessibility Checks (16 total — identical to AccessScore web)
// ============================================================

// --- Images & Media ---

function checkAltText(html) {
  const imgRegex = /<img\b([^>]*)>/gi;
  const images = [];
  let match;

  while ((match = imgRegex.exec(html)) !== null) {
    const attrs = match[1];
    const altMatch = attrs.match(/\balt\s*=\s*["']([^"']*)["']/i);
    const hasAlt = altMatch !== null;
    const altValue = altMatch ? altMatch[1] : "";
    images.push({ tag: match[0], hasAlt, altValue });
  }

  if (images.length === 0) {
    return {
      id: "img-alt", name: "Image Alt Text", category: "Images & Media",
      severity: "HIGH", passed: true, score: 100,
      totalElements: 0, failingElements: 0,
      details: "No images found on the page.",
      elements: [],
      wcag: "SC 1.1.1 Non-text Content (Level A)",
    };
  }

  const missing = images.filter((i) => !i.hasAlt);
  const failCount = missing.length;
  const score = Math.round(((images.length - failCount) / images.length) * 100);

  return {
    id: "img-alt", name: "Image Alt Text", category: "Images & Media",
    severity: "HIGH", passed: failCount === 0, score,
    totalElements: images.length, failingElements: failCount,
    details: failCount === 0
      ? `All ${images.length} images have alt text.`
      : `${failCount} of ${images.length} images are missing alt text. #1 most cited ADA violation.`,
    elements: missing.slice(0, 10).map((m) => ({
      html: m.tag.slice(0, 200), issue: "Missing alt attribute",
    })),
    wcag: "SC 1.1.1 Non-text Content (Level A)",
  };
}

function checkAltTextQuality(html) {
  const imgRegex = /<img\b([^>]*)>/gi;
  const badPatterns = [/^image/i, /^img/i, /^photo/i, /^picture/i, /^untitled/i, /^\d+$/, /\.(jpg|jpeg|png|gif|svg|webp|bmp)$/i];
  const issues = [];
  let total = 0;
  let match;

  while ((match = imgRegex.exec(html)) !== null) {
    const attrs = match[1];
    const altMatch = attrs.match(/\balt\s*=\s*["']([^"']*)["']/i);
    if (!altMatch) continue;
    const altValue = altMatch[1].trim();
    if (!altValue) continue;
    total++;

    for (const pattern of badPatterns) {
      if (pattern.test(altValue)) {
        issues.push({ html: match[0].slice(0, 200), issue: `Alt text "${altValue}" is not descriptive` });
        break;
      }
    }

    if (altValue.length > 150) {
      issues.push({ html: match[0].slice(0, 200), issue: `Alt text is too long (${altValue.length} chars)` });
    }
  }

  if (total === 0) {
    return {
      id: "img-alt-quality", name: "Alt Text Quality", category: "Images & Media",
      severity: "MEDIUM", passed: true, score: 100,
      totalElements: 0, failingElements: 0,
      details: "No images with alt text to evaluate.",
      elements: [], wcag: "SC 1.1.1 Non-text Content (Level A)",
    };
  }

  const score = Math.round(((total - issues.length) / total) * 100);

  return {
    id: "img-alt-quality", name: "Alt Text Quality", category: "Images & Media",
    severity: "MEDIUM", passed: issues.length === 0, score,
    totalElements: total, failingElements: issues.length,
    details: issues.length === 0
      ? `All ${total} images have descriptive alt text.`
      : `${issues.length} of ${total} images have poor quality alt text.`,
    elements: issues.slice(0, 10),
    wcag: "SC 1.1.1 Non-text Content (Level A)",
  };
}

function checkMediaCaptions(html) {
  const videoRegex = /<video\b[^>]*>[\s\S]*?<\/video>/gi;
  const audioRegex = /<audio\b[^>]*>[\s\S]*?<\/audio>/gi;
  const issues = [];
  let total = 0;
  let match;

  while ((match = videoRegex.exec(html)) !== null) {
    total++;
    if (!/<track\b/i.test(match[0])) {
      issues.push({ html: match[0].slice(0, 200), issue: "Video missing <track> element for captions" });
    }
  }

  while ((match = audioRegex.exec(html)) !== null) {
    total++;
    if (!/<track\b/i.test(match[0])) {
      issues.push({ html: match[0].slice(0, 200), issue: "Audio missing <track> element for captions/transcript" });
    }
  }

  const score = total === 0 ? 100 : Math.round(((total - issues.length) / total) * 100);

  return {
    id: "media-captions", name: "Media Captions", category: "Images & Media",
    severity: "HIGH", passed: issues.length === 0, score,
    totalElements: total, failingElements: issues.length,
    details: total === 0
      ? "No video or audio elements found."
      : issues.length === 0
        ? `All ${total} media elements have caption tracks.`
        : `${issues.length} of ${total} media elements are missing caption tracks.`,
    elements: issues.slice(0, 10),
    wcag: "SC 1.2.2 Captions (Prerecorded) (Level A)",
  };
}

function checkAutoplay(html) {
  const mediaRegex = /<(video|audio)\b([^>]*)>/gi;
  const issues = [];
  let total = 0;
  let match;

  while ((match = mediaRegex.exec(html)) !== null) {
    const attrs = match[2];
    if (/\bautoplay\b/i.test(attrs)) {
      total++;
      if (!/\bmuted\b/i.test(attrs)) {
        issues.push({ html: match[0].slice(0, 200), issue: `${match[1]} has autoplay without muted attribute` });
      }
    }
  }

  return {
    id: "autoplay-muted", name: "Autoplay Media", category: "Images & Media",
    severity: "MEDIUM", passed: issues.length === 0,
    score: total === 0 ? 100 : Math.round(((total - issues.length) / total) * 100),
    totalElements: total, failingElements: issues.length,
    details: total === 0
      ? "No autoplaying media found."
      : issues.length === 0
        ? "All autoplaying media are muted."
        : `${issues.length} media element(s) autoplay without being muted.`,
    elements: issues.slice(0, 10),
    wcag: "SC 1.4.2 Audio Control (Level A)",
  };
}

// --- Structure & Navigation ---

function checkHeadingHierarchy(html) {
  const headingRegex = /<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/gi;
  const headings = [];
  let match;

  while ((match = headingRegex.exec(html)) !== null) {
    const level = parseInt(match[1][1]);
    const text = match[2].replace(/<[^>]*>/g, "").trim();
    headings.push({ level, text, tag: match[0].slice(0, 150) });
  }

  if (headings.length === 0) {
    return {
      id: "heading-hierarchy", name: "Heading Hierarchy", category: "Structure & Navigation",
      severity: "MEDIUM", passed: false, score: 0,
      totalElements: 0, failingElements: 1,
      details: "No headings found. Pages should have at least one H1 and a logical heading structure.",
      elements: [{ html: "<body>...</body>", issue: "No headings found on page" }],
      wcag: "SC 1.3.1 Info and Relationships (Level A)",
    };
  }

  const issues = [];
  const h1Count = headings.filter((h) => h.level === 1).length;

  if (h1Count === 0) {
    issues.push({ html: "N/A", issue: "No H1 heading found — every page needs exactly one H1" });
  } else if (h1Count > 1) {
    issues.push({ html: "N/A", issue: `${h1Count} H1 headings found — should have exactly one` });
  }

  for (let i = 1; i < headings.length; i++) {
    const prev = headings[i - 1].level;
    const curr = headings[i].level;
    if (curr > prev + 1) {
      issues.push({
        html: headings[i].tag.slice(0, 150),
        issue: `Heading level skips from H${prev} to H${curr}`,
      });
    }
  }

  const score = issues.length === 0 ? 100 : Math.max(0, 100 - issues.length * 25);

  return {
    id: "heading-hierarchy", name: "Heading Hierarchy", category: "Structure & Navigation",
    severity: "MEDIUM", passed: issues.length === 0, score,
    totalElements: headings.length, failingElements: issues.length,
    details: issues.length === 0
      ? `Proper heading hierarchy with ${headings.length} headings and ${h1Count} H1.`
      : `Found ${issues.length} heading hierarchy issue(s).`,
    elements: issues.slice(0, 10),
    wcag: "SC 1.3.1 Info and Relationships (Level A)",
  };
}

function checkSkipNav(html) {
  const firstLinks = html.match(/<a\b[^>]*href\s*=\s*["']#[^"']*["'][^>]*>[\s\S]*?<\/a>/gi) || [];
  const skipPatterns = /skip|main.content|jump.to|skip.to/i;

  const hasSkipNav = firstLinks.some((link) => {
    const text = link.replace(/<[^>]*>/g, "").trim();
    return skipPatterns.test(text) || skipPatterns.test(link);
  });

  return {
    id: "skip-nav", name: "Skip Navigation", category: "Structure & Navigation",
    severity: "MEDIUM", passed: hasSkipNav,
    score: hasSkipNav ? 100 : 0,
    totalElements: 1, failingElements: hasSkipNav ? 0 : 1,
    details: hasSkipNav
      ? "Skip navigation link found."
      : "No skip navigation link found. Keyboard users must tab through all navigation to reach content.",
    elements: hasSkipNav ? [] : [{ html: "<body>", issue: "No skip navigation link" }],
    wcag: "SC 2.4.1 Bypass Blocks (Level A)",
  };
}

function checkLandmarks(html) {
  const issues = [];
  const total = 4;

  const hasMain = /<main\b/i.test(html) || /role\s*=\s*["']main["']/i.test(html);
  const hasNav = /<nav\b/i.test(html) || /role\s*=\s*["']navigation["']/i.test(html);
  const hasHeader = /<header\b/i.test(html) || /role\s*=\s*["']banner["']/i.test(html);
  const hasFooter = /<footer\b/i.test(html) || /role\s*=\s*["']contentinfo["']/i.test(html);

  if (!hasMain) issues.push({ html: "<body>", issue: "No <main> landmark" });
  if (!hasNav) issues.push({ html: "<body>", issue: "No <nav> landmark" });
  if (!hasHeader) issues.push({ html: "<body>", issue: "No <header> landmark" });
  if (!hasFooter) issues.push({ html: "<body>", issue: "No <footer> landmark" });

  const score = Math.round(((total - issues.length) / total) * 100);

  return {
    id: "landmarks", name: "ARIA Landmarks", category: "Structure & Navigation",
    severity: "MEDIUM", passed: issues.length <= 1, score,
    totalElements: total, failingElements: issues.length,
    details: issues.length === 0
      ? "All essential ARIA landmarks present (main, nav, header, footer)."
      : `Missing ${issues.length} landmark(s). Screen readers rely on landmarks to navigate.`,
    elements: issues,
    wcag: "SC 1.3.1 Info and Relationships (Level A)",
  };
}

// --- Forms & Interactions ---

function checkFormLabels(html) {
  const inputRegex = /<(input|select|textarea)\b([^>]*)>/gi;
  const labelRegex = /<label\b[^>]*\bfor\s*=\s*["']([^"']*)["'][^>]*>/gi;
  const issues = [];

  const labelFors = new Set();
  let labelMatch;
  while ((labelMatch = labelRegex.exec(html)) !== null) {
    labelFors.add(labelMatch[1]);
  }

  const inputs = [];
  let match;

  while ((match = inputRegex.exec(html)) !== null) {
    const attrs = match[2];
    const type = attrs.match(/\btype\s*=\s*["']([^"']*)["']/i);
    const typeVal = type ? type[1].toLowerCase() : "text";

    if (["hidden", "submit", "button", "image", "reset"].includes(typeVal)) continue;

    inputs.push(match[0]);

    const idMatch = attrs.match(/\bid\s*=\s*["']([^"']*)["']/i);
    const hasAriaLabel = /\baria-label\s*=\s*["'][^"']+["']/i.test(attrs);
    const hasAriaLabelledby = /\baria-labelledby\s*=\s*["'][^"']+["']/i.test(attrs);
    const hasTitle = /\btitle\s*=\s*["'][^"']+["']/i.test(attrs);
    const hasLabelFor = idMatch ? labelFors.has(idMatch[1]) : false;

    if (!hasLabelFor && !hasAriaLabel && !hasAriaLabelledby && !hasTitle) {
      issues.push({
        html: match[0].slice(0, 200),
        issue: `${match[1]} (type="${typeVal}") has no associated label`,
      });
    }
  }

  const total = inputs.length;
  const score = total === 0 ? 100 : Math.round(((total - issues.length) / total) * 100);

  return {
    id: "form-labels", name: "Form Labels", category: "Forms & Interactions",
    severity: "HIGH", passed: issues.length === 0, score,
    totalElements: total, failingElements: issues.length,
    details: total === 0
      ? "No form inputs found."
      : issues.length === 0
        ? `All ${total} form inputs have proper labels.`
        : `${issues.length} of ${total} form inputs are missing labels. #2 most cited ADA violation.`,
    elements: issues.slice(0, 10),
    wcag: "SC 1.3.1 Info and Relationships (Level A), SC 4.1.2 Name, Role, Value (Level A)",
  };
}

function checkButtonLabels(html) {
  const buttonRegex = /<button\b([^>]*)>([\s\S]*?)<\/button>/gi;
  const issues = [];
  let total = 0;
  let match;

  while ((match = buttonRegex.exec(html)) !== null) {
    total++;
    const attrs = match[1];
    const content = match[2].replace(/<[^>]*>/g, "").trim();
    const hasAriaLabel = /\baria-label\s*=\s*["'][^"']+["']/i.test(attrs);
    const hasTitle = /\btitle\s*=\s*["'][^"']+["']/i.test(attrs);

    if (!content && !hasAriaLabel && !hasTitle) {
      issues.push({ html: match[0].slice(0, 200), issue: "Button has no text content, aria-label, or title" });
    }
  }

  const inputBtnRegex = /<input\b([^>]*\btype\s*=\s*["'](button|submit)["'][^>]*)>/gi;
  while ((match = inputBtnRegex.exec(html)) !== null) {
    total++;
    const attrs = match[1];
    const hasValue = /\bvalue\s*=\s*["'][^"']+["']/i.test(attrs);
    const hasAriaLabel = /\baria-label\s*=\s*["'][^"']+["']/i.test(attrs);

    if (!hasValue && !hasAriaLabel) {
      issues.push({ html: match[0].slice(0, 200), issue: "Submit/button input has no value or aria-label" });
    }
  }

  const score = total === 0 ? 100 : Math.round(((total - issues.length) / total) * 100);

  return {
    id: "button-labels", name: "Button Accessible Names", category: "Forms & Interactions",
    severity: "HIGH", passed: issues.length === 0, score,
    totalElements: total, failingElements: issues.length,
    details: total === 0
      ? "No buttons found."
      : issues.length === 0
        ? `All ${total} buttons have accessible names.`
        : `${issues.length} of ${total} buttons are missing accessible names.`,
    elements: issues.slice(0, 10),
    wcag: "SC 4.1.2 Name, Role, Value (Level A)",
  };
}

function checkLinkText(html) {
  const linkRegex = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  const badTexts = ["click here", "here", "read more", "more", "link", "learn more", "this"];
  const issues = [];
  let total = 0;
  let match;

  while ((match = linkRegex.exec(html)) !== null) {
    const attrs = match[1];
    const textContent = match[2].replace(/<[^>]*>/g, "").trim().toLowerCase();

    if (!textContent) {
      const hasAriaLabel = /\baria-label\s*=\s*["'][^"']+["']/i.test(attrs);
      if (!hasAriaLabel) {
        total++;
        issues.push({ html: match[0].slice(0, 200), issue: "Link has no text content or aria-label" });
      }
      continue;
    }

    total++;

    if (badTexts.includes(textContent)) {
      issues.push({
        html: match[0].slice(0, 200),
        issue: `Link text "${textContent}" is not descriptive`,
      });
    }
  }

  const score = total === 0 ? 100 : Math.round(((total - issues.length) / total) * 100);

  return {
    id: "link-text", name: "Link Text Quality", category: "Forms & Interactions",
    severity: "MEDIUM", passed: issues.length === 0, score,
    totalElements: total, failingElements: issues.length,
    details: total === 0
      ? "No links found."
      : issues.length === 0
        ? `All ${total} links have descriptive text.`
        : `${issues.length} of ${total} links have vague or missing text.`,
    elements: issues.slice(0, 10),
    wcag: "SC 2.4.4 Link Purpose (In Context) (Level A)",
  };
}

function checkTabindex(html) {
  const tabindexRegex = /\btabindex\s*=\s*["'](\d+)["']/gi;
  const issues = [];
  let total = 0;
  let match;

  while ((match = tabindexRegex.exec(html)) !== null) {
    const value = parseInt(match[1]);
    if (value > 0) {
      total++;
      const start = Math.max(0, match.index - 50);
      const end = Math.min(html.length, match.index + match[0].length + 50);
      const context = html.slice(start, end).replace(/[\n\r]+/g, " ").trim();
      issues.push({ html: context.slice(0, 200), issue: `tabindex="${value}" breaks natural tab order` });
    }
  }

  return {
    id: "tabindex", name: "Tab Order", category: "Forms & Interactions",
    severity: "MEDIUM", passed: issues.length === 0,
    score: issues.length === 0 ? 100 : Math.max(0, 100 - issues.length * 20),
    totalElements: total || 0, failingElements: issues.length,
    details: issues.length === 0
      ? "No positive tabindex values found. Tab order follows DOM order."
      : `${issues.length} element(s) with positive tabindex values.`,
    elements: issues.slice(0, 10),
    wcag: "SC 2.4.3 Focus Order (Level A)",
  };
}

// --- Document & Meta ---

function checkLangAttribute(html) {
  const htmlTag = html.match(/<html\b([^>]*)>/i);
  const hasLang = htmlTag ? /\blang\s*=\s*["']([^"']+)["']/i.test(htmlTag[1]) : false;
  const langValue = htmlTag ? (htmlTag[1].match(/\blang\s*=\s*["']([^"']+)["']/i) || [])[1] : null;
  const validLang = langValue ? /^[a-z]{2}(-[A-Z]{2})?$/i.test(langValue) : false;

  return {
    id: "lang-attr", name: "HTML Language Attribute", category: "Document & Meta",
    severity: "HIGH", passed: hasLang && validLang,
    score: hasLang && validLang ? 100 : 0,
    totalElements: 1, failingElements: hasLang && validLang ? 0 : 1,
    details: hasLang && validLang
      ? `HTML lang attribute set to "${langValue}".`
      : !hasLang
        ? "HTML element is missing the lang attribute. Screen readers need this."
        : `HTML lang attribute value "${langValue}" may not be a valid language code.`,
    elements: hasLang ? [] : [{ html: (htmlTag || ["<html>"])[0], issue: "Missing lang attribute" }],
    wcag: "SC 3.1.1 Language of Page (Level A)",
  };
}

function checkPageTitle(html) {
  const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const titleText = titleMatch ? titleMatch[1].trim() : null;
  const passed = !!titleText && titleText.length > 0 && titleText.length < 200;

  return {
    id: "page-title", name: "Page Title", category: "Document & Meta",
    severity: "HIGH", passed,
    score: passed ? 100 : 0,
    totalElements: 1, failingElements: passed ? 0 : 1,
    details: passed
      ? `Page title found: "${titleText.slice(0, 80)}${titleText.length > 80 ? "..." : ""}"`
      : !titleText
        ? "No <title> element found. Every page must have a descriptive title."
        : "Page title is empty.",
    elements: passed ? [] : [{ html: "<head>", issue: "Missing or empty <title> element" }],
    wcag: "SC 2.4.2 Page Titled (Level A)",
  };
}

function checkViewport(html) {
  const viewportMeta = html.match(/<meta\b[^>]*name\s*=\s*["']viewport["'][^>]*>/i);
  if (!viewportMeta) {
    return {
      id: "viewport-zoom", name: "Viewport Zoom", category: "Document & Meta",
      severity: "HIGH", passed: true, score: 100,
      totalElements: 0, failingElements: 0,
      details: "No viewport meta tag found (zoom not restricted).",
      elements: [], wcag: "SC 1.4.4 Resize Text (Level AA)",
    };
  }

  const content = viewportMeta[0];
  const disablesZoom =
    /user-scalable\s*=\s*["']?no/i.test(content) ||
    /maximum-scale\s*=\s*["']?1([.\s,"]|$)/i.test(content);

  return {
    id: "viewport-zoom", name: "Viewport Zoom", category: "Document & Meta",
    severity: "HIGH", passed: !disablesZoom,
    score: disablesZoom ? 0 : 100,
    totalElements: 1, failingElements: disablesZoom ? 1 : 0,
    details: disablesZoom
      ? "Viewport meta tag prevents zoom. Users with low vision need to zoom."
      : "Viewport allows zooming.",
    elements: disablesZoom
      ? [{ html: viewportMeta[0], issue: "Zoom is disabled" }]
      : [],
    wcag: "SC 1.4.4 Resize Text (Level AA)",
  };
}

function checkTables(html) {
  const tableRegex = /<table\b[^>]*>[\s\S]*?<\/table>/gi;
  const issues = [];
  let total = 0;
  let match;

  while ((match = tableRegex.exec(html)) !== null) {
    const table = match[0];
    const hasTh = /<th\b/i.test(table);
    const hasTd = /<td\b/i.test(table);

    if (!hasTd) continue;
    total++;

    if (!hasTh) {
      issues.push({ html: table.slice(0, 200), issue: "Data table has no <th> header cells" });
    }
  }

  const score = total === 0 ? 100 : Math.round(((total - issues.length) / total) * 100);

  return {
    id: "table-headers", name: "Table Headers", category: "Document & Meta",
    severity: "MEDIUM", passed: issues.length === 0, score,
    totalElements: total, failingElements: issues.length,
    details: total === 0
      ? "No data tables found."
      : issues.length === 0
        ? `All ${total} data tables have header cells.`
        : `${issues.length} of ${total} data tables are missing <th> header cells.`,
    elements: issues.slice(0, 5),
    wcag: "SC 1.3.1 Info and Relationships (Level A)",
  };
}

function checkIframeTitles(html) {
  const iframeRegex = /<iframe\b([^>]*)>/gi;
  const issues = [];
  let total = 0;
  let match;

  while ((match = iframeRegex.exec(html)) !== null) {
    total++;
    const attrs = match[1];
    const hasTitle = /\btitle\s*=\s*["'][^"']+["']/i.test(attrs);
    const hasAriaLabel = /\baria-label\s*=\s*["'][^"']+["']/i.test(attrs);

    if (!hasTitle && !hasAriaLabel) {
      issues.push({ html: match[0].slice(0, 200), issue: "Iframe missing title attribute" });
    }
  }

  const score = total === 0 ? 100 : Math.round(((total - issues.length) / total) * 100);

  return {
    id: "iframe-titles", name: "Iframe Titles", category: "Document & Meta",
    severity: "MEDIUM", passed: issues.length === 0, score,
    totalElements: total, failingElements: issues.length,
    details: total === 0
      ? "No iframes found."
      : issues.length === 0
        ? `All ${total} iframes have titles.`
        : `${issues.length} of ${total} iframes are missing title attributes.`,
    elements: issues.slice(0, 10),
    wcag: "SC 4.1.2 Name, Role, Value (Level A)",
  };
}

// ============================================================
// Scoring (identical to AccessScore web)
// ============================================================

const CATEGORY_WEIGHTS = {
  "Images & Media": 0.25,
  "Structure & Navigation": 0.30,
  "Forms & Interactions": 0.25,
  "Document & Meta": 0.20,
};

function calculateScore(checks) {
  const categories = {};

  for (const check of checks) {
    if (!categories[check.category]) {
      categories[check.category] = { total: 0, weighted: 0 };
    }
    categories[check.category].total++;
    categories[check.category].weighted += check.score;
  }

  let totalWeight = 0;
  let weightedScore = 0;

  for (const [category, data] of Object.entries(categories)) {
    const avgScore = data.weighted / data.total;
    const weight = CATEGORY_WEIGHTS[category] || 0.25;
    weightedScore += avgScore * weight;
    totalWeight += weight;
  }

  return totalWeight > 0 ? Math.round(weightedScore / totalWeight) : 0;
}

function getGrade(score) {
  if (score >= 90) return "A";
  if (score >= 80) return "B";
  if (score >= 70) return "C";
  if (score >= 60) return "D";
  return "F";
}

// ============================================================
// Risk Model (identical to AccessScore web)
// ============================================================

function calculateRiskTier(checks) {
  const failedChecks = checks.filter((c) => !c.passed);
  const highSeverityFailures = failedChecks.filter((c) => c.severity === "HIGH");
  const totalIssues = checks.reduce((sum, c) => sum + c.failingElements, 0);

  if (totalIssues === 0 || (failedChecks.length <= 1 && highSeverityFailures.length === 0)) {
    return { tier: "LOW", minExposure: "$0", maxExposure: "$2,000", emoji: "🟢" };
  }
  if (failedChecks.length <= 4 && highSeverityFailures.length <= 1 && totalIssues <= 8) {
    return { tier: "MODERATE", minExposure: "$2,000", maxExposure: "$10,000", emoji: "🟡" };
  }
  if (failedChecks.length <= 8 && highSeverityFailures.length <= 3 && totalIssues <= 20) {
    return { tier: "HIGH", minExposure: "$10,000", maxExposure: "$35,000", emoji: "🟠" };
  }
  return { tier: "CRITICAL", minExposure: "$25,000", maxExposure: "$75,000+", emoji: "🔴" };
}

// ============================================================
// Run All Checks
// ============================================================

function runScan(html, url) {
  const checks = [
    // Images & Media
    checkAltText(html),
    checkAltTextQuality(html),
    checkMediaCaptions(html),
    checkAutoplay(html),
    // Structure & Navigation
    checkHeadingHierarchy(html),
    checkSkipNav(html),
    checkLandmarks(html),
    // Forms & Interactions
    checkFormLabels(html),
    checkButtonLabels(html),
    checkLinkText(html),
    checkTabindex(html),
    // Document & Meta
    checkLangAttribute(html),
    checkPageTitle(html),
    checkViewport(html),
    checkTables(html),
    checkIframeTitles(html),
  ];

  const score = calculateScore(checks);
  const grade = getGrade(score);
  const passedChecks = checks.filter((c) => c.passed).length;
  const failedChecks = checks.filter((c) => !c.passed).length;
  const totalIssues = checks.reduce((sum, c) => sum + c.failingElements, 0);
  const risk = calculateRiskTier(checks);

  return { url, score, grade, checks, risk, totalIssues, passedChecks, failedChecks };
}

// ============================================================
// PR Comment Builder
// ============================================================

function buildComment(result) {
  const { url, score, grade, checks, risk, totalIssues, passedChecks, failedChecks } = result;

  const gradeEmoji = { A: "🟢", B: "🔵", C: "🟡", D: "🟠", F: "🔴" }[grade] || "⚪";

  let md = `## ${gradeEmoji} AccessScore: ${score}/100 (Grade ${grade})\n\n`;
  md += `**URL:** ${url}\n`;
  md += `**Risk Tier:** ${risk.emoji} **${risk.tier}** (estimated exposure: ${risk.minExposure}–${risk.maxExposure})\n`;
  md += `**Checks:** ${passedChecks} passed, ${failedChecks} failed | **Issues found:** ${totalIssues}\n\n`;

  // Passed checks
  const passed = checks.filter((c) => c.passed);
  if (passed.length > 0) {
    md += `### Passed Checks (${passed.length})\n\n`;
    md += `| Check | WCAG |\n|-------|------|\n`;
    for (const c of passed) {
      md += `| ✅ ${c.name} | ${c.wcag.split(" (")[0]} |\n`;
    }
    md += `\n`;
  }

  // Failed checks
  const failed = checks.filter((c) => !c.passed);
  if (failed.length > 0) {
    // Sort by severity: HIGH first
    const severityOrder = { HIGH: 0, MEDIUM: 1, LOW: 2 };
    failed.sort((a, b) => (severityOrder[a.severity] || 2) - (severityOrder[b.severity] || 2));

    md += `### Issues Found (${failed.length})\n\n`;
    md += `| Severity | Check | Issues | WCAG | Details |\n|----------|-------|--------|------|---------|\n`;
    for (const c of failed) {
      const sevEmoji = c.severity === "HIGH" ? "🔴" : c.severity === "MEDIUM" ? "🟡" : "🟢";
      const details = c.details.length > 80 ? c.details.slice(0, 77) + "..." : c.details;
      md += `| ${sevEmoji} ${c.severity} | ${c.name} | ${c.failingElements} | ${c.wcag.split(" (")[0]} | ${details} |\n`;
    }
    md += `\n`;

    // Show top 5 failing elements for context
    md += `<details>\n<summary>Top failing elements (click to expand)</summary>\n\n`;
    let elementCount = 0;
    for (const c of failed) {
      if (c.elements.length === 0) continue;
      md += `**${c.name}:**\n`;
      for (const el of c.elements.slice(0, 3)) {
        md += `- \`${el.html.slice(0, 120)}\` — ${el.issue}\n`;
        elementCount++;
        if (elementCount >= 15) break;
      }
      md += `\n`;
      if (elementCount >= 15) break;
    }
    md += `</details>\n\n`;
  }

  // Footer with CTA
  md += `---\n`;
  md += `🔗 [Get full report with prioritized fixes](https://accessscore.autonomous-claude.com) | `;
  md += `📊 [View detailed results](https://accessscore.autonomous-claude.com?url=${encodeURIComponent(url)})\n\n`;
  md += `<sub>Scanned by [AccessScore](https://accessscore.autonomous-claude.com) — ADA/WCAG accessibility checker for developers. `;
  md += `4,000+ ADA website lawsuits were filed in 2024.</sub>\n`;

  return md;
}

// ============================================================
// Main
// ============================================================

async function run() {
  try {
    // Read inputs
    const url = core.getInput("url", { required: true });
    const threshold = parseInt(core.getInput("threshold") || "70", 10);
    const failOnViolation = core.getInput("fail-on-violation") !== "false";

    core.info(`Scanning ${url} for accessibility issues...`);
    core.info(`Threshold: ${threshold} | Fail on violation: ${failOnViolation}`);

    // Fetch the URL
    let html;
    try {
      html = await fetchUrl(url);
    } catch (err) {
      core.setFailed(`Failed to fetch ${url}: ${err.message}`);
      return;
    }

    core.info(`Fetched ${html.length} bytes of HTML`);

    // Run scan
    const result = runScan(html, url);

    core.info(`Score: ${result.score}/100 (${result.grade})`);
    core.info(`Risk Tier: ${result.risk.tier}`);
    core.info(`Issues: ${result.totalIssues} | Passed: ${result.passedChecks} | Failed: ${result.failedChecks}`);

    // Set outputs
    core.setOutput("score", result.score.toString());
    core.setOutput("grade", result.grade);
    core.setOutput("risk-tier", result.risk.tier);
    core.setOutput("issues-count", result.totalIssues.toString());

    // Post PR comment if in a PR context
    const token = process.env.GITHUB_TOKEN;
    if (token) {
      const context = github.context;
      if (context.payload.pull_request) {
        const octokit = github.getOctokit(token);
        const prNumber = context.payload.pull_request.number;
        const commentBody = buildComment(result);

        // Check for existing AccessScore comment to update
        const { data: comments } = await octokit.rest.issues.listComments({
          ...context.repo,
          issue_number: prNumber,
          per_page: 100,
        });

        const existingComment = comments.find(
          (c) => c.body && c.body.includes("AccessScore:") && c.user.type === "Bot"
        );

        if (existingComment) {
          await octokit.rest.issues.updateComment({
            ...context.repo,
            comment_id: existingComment.id,
            body: commentBody,
          });
          core.info(`Updated existing AccessScore comment #${existingComment.id}`);
        } else {
          await octokit.rest.issues.createComment({
            ...context.repo,
            issue_number: prNumber,
            body: commentBody,
          });
          core.info(`Posted AccessScore comment on PR #${prNumber}`);
        }
      } else {
        core.info("Not a pull request event — skipping PR comment.");
      }
    } else {
      core.warning("No GITHUB_TOKEN found — skipping PR comment. Add `env: GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}` to your workflow.");
    }

    // Print summary to action log
    core.info("");
    core.info("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    core.info(`  AccessScore Results: ${result.score}/100 (Grade ${result.grade})`);
    core.info(`  Risk Tier: ${result.risk.tier} (${result.risk.minExposure}–${result.risk.maxExposure})`);
    core.info(`  Checks: ${result.passedChecks} passed, ${result.failedChecks} failed`);
    core.info(`  Total Issues: ${result.totalIssues}`);
    core.info("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");

    // Print each check result
    for (const check of result.checks) {
      const icon = check.passed ? "✅" : "❌";
      core.info(`  ${icon} ${check.name}: ${check.score}/100 (${check.failingElements} issues)`);
    }

    core.info("");
    core.info("🔗 Full report: https://accessscore.autonomous-claude.com");
    core.info("");

    // Fail if below threshold
    if (result.score < threshold && failOnViolation) {
      core.setFailed(
        `Accessibility score ${result.score} is below threshold ${threshold}. ` +
        `Risk tier: ${result.risk.tier}. ` +
        `Fix ${result.totalIssues} issue(s) to improve your score. ` +
        `Details: https://accessscore.autonomous-claude.com`
      );
    }
  } catch (error) {
    core.setFailed(`AccessScore failed: ${error.message}`);
  }
}

run();
