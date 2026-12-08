// Console errors & browser issues for the scanned page, each with a plain explanation and a fix.
// Sources: Lighthouse "errors-in-console", "inspector-issues" (Chrome DevTools Issues panel) and
// "deprecations"; plus console messages / uncaught exceptions captured by the Playwright worker.

import { audit, rows, urlOf, subItems } from './lhr.js';

const locOf = (it) => {
  const s = it?.sourceLocation || it?.source || null;
  if (s && typeof s === 'object') return { url: s.url || null, line: typeof s.line === 'number' ? s.line + 1 : null, column: typeof s.column === 'number' ? s.column + 1 : null };
  return { url: urlOf(it), line: null, column: null };
};

// ---- Plain-language explanation + fix for common console messages -----------------------
const RULES = [
  {
    id: 'not-found', match: /status of 404|404 \(not found\)|net::ERR_ABORTED 404|failed to load resource.*404/i, category: 'Missing file (404)',
    why: 'The page asks for a file (script, style, image, font) that does not exist on the server. The browser wastes a request and whatever needed that file does not work.',
    fix: 'Open the file URL below. If it should exist, upload it again; if it is old, remove the reference from the theme / page / plugin that adds it.',
    wordpress: 'Often a deleted plugin/theme file still enqueued, or a cache plugin pointing to an old combined file – clear the cache plugin and regenerate CSS/JS.',
    shopify: 'Usually an asset removed from the theme but still referenced in theme.liquid or a section – remove that line or re-upload the asset.',
  },
  {
    id: 'favicon', match: /favicon\.ico/i, category: 'Missing favicon',
    why: 'The browser requests /favicon.ico automatically and gets an error.',
    fix: 'Add a favicon (Site icon) or a <link rel="icon" href="/your-icon.png"> in <head>.',
    wordpress: 'Appearance → Customize → Site Identity → Site Icon.',
    shopify: 'Online Store → Themes → Customize → Theme settings → Favicon.',
  },
  {
    id: 'server-error', match: /status of 5\d\d|50[0-4]/i, category: 'Server error (5xx)',
    why: 'A request to the server failed. Something on the server crashed or timed out.',
    fix: 'Open the URL to see the error, check the server / PHP error log, and fix or remove the failing request.',
  },
  {
    id: 'mixed-content', match: /mixed content/i, category: 'Mixed content (http on https)',
    why: 'The secure (https) page loads a file over insecure http. Browsers block it or show “Not secure”.',
    fix: 'Change the file URL from http:// to https:// (or a relative URL).',
    wordpress: 'Run a search-replace of http://yourdomain to https://yourdomain (Better Search Replace plugin) and check Settings → General URLs.',
  },
  {
    id: 'jquery-undefined', match: /(jquery|\$) is not defined/i, category: 'jQuery not loaded yet',
    why: 'A script uses jQuery ($) before jQuery has loaded – usually because jQuery was deferred/delayed or loaded after the script.',
    fix: 'Exclude jQuery (jquery-core) from defer/delay, or defer the inline scripts that use it too, so the order stays correct.',
    wordpress: 'In WP Rocket/LiteSpeed/Perfmatters add “jquery” to the defer/delay exclusions, then clear the cache.',
  },
  {
    id: 'not-defined', match: /referenceerror|is not defined/i, category: 'Missing function / variable',
    why: 'A script calls something that does not exist yet – a library did not load, loads later (defer/delay) or was removed.',
    fix: 'Find the script named below and make sure the library it needs loads before it (or remove the old code that calls it).',
    wordpress: 'Common after enabling “Delay JS” or “Combine JS” – exclude the related script in the optimisation plugin.',
  },
  {
    id: 'null-property', match: /cannot read propert(y|ies) of (null|undefined)|cannot set propert(y|ies) of (null|undefined)|is null|is undefined|null is not an object/i, category: 'Element not found (null)',
    why: 'A script looks for an element (slider, form, menu) that is not on this page, or runs before the element exists.',
    fix: 'Load the script only on pages that have that element, or make it run after the page has loaded (defer / DOMContentLoaded) and check the element exists first.',
    wordpress: 'Unload the plugin script on pages that do not use it (Asset CleanUp / Perfmatters Script Manager).',
  },
  {
    id: 'syntax', match: /syntaxerror|unexpected token|unexpected end of input|invalid or unexpected token/i, category: 'Broken JavaScript (syntax error)',
    why: 'A script file cannot be read by the browser – often broken by minify/combine, or a plugin/theme bug.',
    fix: 'Turn off JS minify/combine for this file (or entirely), clear the cache and check again. If it persists, update or replace the plugin/theme.',
  },
  {
    id: 'cors', match: /cors policy|access-control-allow-origin|cross-origin/i, category: 'Blocked by CORS',
    why: 'A file or API from another domain refuses to be used by this site.',
    fix: 'If it is your own CDN/subdomain, add an Access-Control-Allow-Origin header for your site there; fonts on a CDN also need crossorigin. If it is a third party, check its setup/API key.',
  },
  {
    id: 'csp', match: /content security policy|refused to (load|execute|connect|apply)/i, category: 'Blocked by Content Security Policy',
    why: 'Your site’s security header (CSP) does not allow this file or inline script.',
    fix: 'Add the blocked domain to the right CSP directive (script-src, style-src, img-src, connect-src…) or remove the file.',
  },
  {
    id: 'maps-key', match: /google maps.*(api|key)|apinotactivatedmaperror|invalidkeymaperror|missingkeymaperror|referernotallowedmaperror/i, category: 'Google Maps API key problem',
    why: 'The Google Maps API key is missing, invalid or not allowed for this domain, so the map does not load.',
    fix: 'Google Cloud → APIs & Services → Credentials: use a valid key, enable “Maps JavaScript API” and add your domain under HTTP referrers.',
  },
  {
    id: 'recaptcha', match: /recaptcha/i, category: 'reCAPTCHA problem',
    why: 'reCAPTCHA failed to load or its site key does not match this domain.',
    fix: 'Check the site key and that your domain is listed in the reCAPTCHA admin console; load reCAPTCHA only on pages with forms.',
  },
  {
    id: 'preload-unused', match: /preloaded using link preload but not used/i, category: 'Preload not used',
    why: 'A file is preloaded but the page never uses it soon after – it wastes bandwidth.',
    fix: 'Remove the <link rel="preload"> for this file, or make sure the preload URL matches exactly the file that is used (same URL, as=, crossorigin).',
  },
  {
    id: 'blocked-network', match: /net::ERR_(NAME_NOT_RESOLVED|CONNECTION|TIMED_OUT|CERT|SSL|BLOCKED)/i, category: 'Network failure',
    why: 'A file could not be downloaded at all (domain does not exist, server down, certificate problem).',
    fix: 'Check the URL; remove references to old third-party services or fix the domain / SSL certificate.',
  },
  {
    id: 'cookie', match: /cookie|samesite|third-party cookies/i, category: 'Cookie warning',
    why: 'A cookie is set without the right SameSite/Secure flags, or relies on third-party cookies that browsers are phasing out.',
    fix: 'For your own cookies set SameSite=Lax (or None; Secure). For third-party cookies, update the service (chat, ads, analytics) to a version that does not need them.',
  },
  {
    id: 'deprecation', match: /deprecat|will be removed|no longer supported/i, category: 'Deprecated browser feature',
    why: 'A script uses a browser feature that is being removed – it may stop working in a future browser version.',
    fix: 'Update the plugin/theme/library named below to its latest version, or replace it.',
  },
];

function explain(text) {
  const r = RULES.find((x) => x.match.test(text || ''));
  if (r) return { ruleId: r.id, category: r.category, why: r.why, fix: r.fix, wordpress: r.wordpress || null, shopify: r.shopify || null };
  return {
    ruleId: 'other',
    category: 'JavaScript error',
    why: 'A script on the page reported an error, so some feature may not work.',
    fix: 'Open the page, press F12 → Console to see where it happens; check the file below and update or remove the plugin/theme/script that causes it.',
    wordpress: null,
    shopify: null,
  };
}

const norm = (t) => String(t || '').replace(/\s+/g, ' ').trim();

export function analyzeConsole({ lhr, inspection }) {
  const raw = [];
  for (const it of rows(audit(lhr, 'errors-in-console'))) {
    const loc = locOf(it);
    raw.push({ level: 'error', origin: it.source === 'network' ? 'network' : it.source === 'exception' ? 'exception' : 'console', text: norm(it.description || it.message || ''), url: loc.url || urlOf(it), line: loc.line, column: loc.column });
  }
  for (const m of inspection?.consoleMessages || []) {
    raw.push({ level: m.level, origin: m.source === 'exception' ? 'exception' : 'console', text: norm(m.text), url: m.url, line: m.line, column: m.column, stack: m.stack || null });
  }
  for (const it of rows(audit(lhr, 'deprecations'))) {
    const loc = locOf(it);
    raw.push({ level: 'warning', origin: 'deprecation', text: norm(typeof it.value === 'string' ? it.value : it.value?.value || it.description || ''), url: loc.url, line: loc.line, column: loc.column });
  }
  for (const it of rows(audit(lhr, 'inspector-issues'))) {
    const type = norm(typeof it.issueType === 'string' ? it.issueType : it.issueType?.value || 'Browser issue');
    const urls = subItems(it).map((s) => urlOf(s) || s.url).filter(Boolean);
    raw.push({ level: 'warning', origin: 'issue', text: type, url: urls[0] || null, line: null, column: null, related: urls.slice(1, 6) });
  }
  for (const it of rows(audit(lhr, 'third-party-cookies'))) {
    raw.push({ level: 'warning', origin: 'issue', text: norm(`Third-party cookie: ${it.name || ''}`), url: urlOf(it), line: null, column: null });
  }

  // Group identical messages from the same file.
  const groups = new Map();
  for (const m of raw.filter((x) => x.text)) {
    const key = `${m.level}|${m.text.slice(0, 300)}|${m.url || ''}`;
    const g = groups.get(key);
    if (g) g.count += 1;
    else groups.set(key, { ...m, count: 1, ...explain(`${m.text} ${m.url || ''}`) });
  }
  const items = [...groups.values()].sort((a, b) => (a.level === b.level ? b.count - a.count : a.level === 'error' ? -1 : 1));
  return {
    items: items.slice(0, 150),
    counts: {
      errors: items.filter((i) => i.level === 'error').reduce((s, i) => s + i.count, 0),
      warnings: items.filter((i) => i.level === 'warning').reduce((s, i) => s + i.count, 0),
      network: items.filter((i) => i.ruleId === 'not-found' || i.ruleId === 'server-error' || i.ruleId === 'blocked-network' || i.origin === 'network').length,
      browserIssues: items.filter((i) => i.origin === 'issue' || i.origin === 'deprecation').length,
    },
    sources: { lighthouse: !!audit(lhr, 'errors-in-console'), browser: !!inspection?.consoleMessages },
  };
}
