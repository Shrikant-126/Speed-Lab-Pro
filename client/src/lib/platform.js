// Show only the code tabs that match the scanned site's platform: a Shopify store gets Shopify
// code (no WordPress), a WordPress site gets WordPress code (no Shopify), and any other site
// (custom, React/Next.js, Wix… or not detected) gets neither – only HTML / JavaScript.
// Without a scan (no report) every tab stays available.

const HIDE = {
  shopify: ['wordpress', 'wp-plugin', 'htaccess', 'nginx', 'vercel'],
  wordpress: ['shopify', 'vercel'],
  other: ['shopify', 'wordpress', 'wp-plugin'],
};
const hideKeyFor = (report) => {
  if (!report) return null;
  const n = report.platform?.name;
  return n === 'shopify' || n === 'wordpress' ? n : 'other';
};

export const platformName = (report) => report?.platform?.name || null;

/** Platform label for small "Detected: Shopify" hints, or null. */
export function platformLabel(report) {
  const n = platformName(report);
  return n === 'shopify' ? 'Shopify' : n === 'wordpress' ? 'WordPress' : null;
}

/**
 * Filter a list of tabs/targets for the report's platform.
 * @param {object} report
 * @param {Array} tabs           items with a `key`
 * @param {string[]} [only]      keys this filter may hide (defaults to all platform-specific keys)
 */
export function forPlatform(report, tabs, only) {
  const hide = (HIDE[hideKeyFor(report)] || []).filter((k) => !only || only.includes(k));
  const out = tabs.filter((t) => !hide.includes(t.key));
  return out.length ? out : tabs;
}
