// Keeps the in-app documentation (client/src/lib/docsContent.js) in sync with the UI:
// every sidebar page must have a docs section, and every tab label used on a page must be
// mentioned in the docs. If this fails after adding/removing a page or tab, update docsContent.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'client', 'src');
const read = (p) => readFileSync(join(root, p), 'utf8');

async function loadDocs() {
  const mod = await import(`file:///${join(root, 'lib', 'docsContent.js').replace(/\\/g, '/')}`);
  return mod.DOCS;
}
const flatText = (sec) => JSON.stringify(sec).toLowerCase();

test('every sidebar page has a documentation section', async () => {
  const DOCS = await loadDocs();
  const nav = [...read('components/Layout.jsx').matchAll(/\{\s*to:\s*'([^']+)',\s*label:\s*'([^']+)'/g)].map((m) => ({ path: m[1], label: m[2] }));
  assert.ok(nav.length >= 10, 'could not read the sidebar menu');
  const documented = new Set(DOCS.flatMap((s) => (s.children || []).map((c) => c.path)));
  const missing = nav.filter((n) => !documented.has(n.path)).map((n) => `${n.label} (${n.path})`);
  assert.deepEqual(missing, [], `Add these pages to client/src/lib/docsContent.js: ${missing.join(', ')}`);
  const stale = [...documented].filter((p) => !nav.some((n) => n.path === p));
  assert.deepEqual(stale, [], `These documented pages are no longer in the menu – remove or update them: ${stale.join(', ')}`);
});

test('every tab label used in the pages is mentioned in the documentation', async () => {
  const DOCS = await loadDocs();
  const docsText = DOCS.map(flatText).join(' ');
  const files = [...readdirSync(join(root, 'pages')).map((f) => `pages/${f}`), 'components/ResourceHints.jsx', 'components/ImagePreloadPlan.jsx', 'components/codegen/DelayBuilder.jsx', 'components/CssOptimizer.jsx', 'components/FontTools.jsx', 'components/ClsTools.jsx'];
  const missing = [];
  for (const f of files) {
    const src = read(f);
    for (const m of src.matchAll(/\{\s*key:\s*'[^']+',\s*label:\s*'([^']+)'/g)) {
      const label = m[1].replace(/\s*\(.*\)\s*$/, '').trim();
      if (!docsText.includes(label.toLowerCase())) missing.push(`${f}: "${label}"`);
    }
  }
  assert.deepEqual([...new Set(missing)], [], `Document these tabs in client/src/lib/docsContent.js:\n${[...new Set(missing)].join('\n')}`);
});
