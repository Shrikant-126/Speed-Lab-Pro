// Turns a scan report into plain-language report content shared by the PDF, Word and Excel
// exports: a verdict, what each metric means, what is good, what to fix first, and the details.

import { METRICS, rateMetric } from '@speedlab/shared/thresholds';
import { formatMetric, formatBytes, formatMs, fileName } from '@speedlab/shared/format';
import { imagePlan } from '@speedlab/shared/imagePlan';
import { ownerOf } from '../components/ResourceBreakdown.jsx';

export const RATING_TEXT = { good: 'Good', 'needs-improvement': 'Needs work', poor: 'Poor', unavailable: 'Not measured' };
export const PRIORITY_TEXT = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low' };

const MEANING = {
  fcp: 'How fast the first thing appears on the screen.',
  lcp: 'How fast the main content (the biggest image or text) appears.',
  ttfb: 'How fast the server starts sending the page.',
  cls: 'How much the page jumps around while it loads.',
  inp: 'How fast the page reacts to taps and clicks (real visitors).',
  tbt: 'How long JavaScript freezes the page so it cannot respond.',
  si: 'How quickly the page looks complete while loading.',
};
const WIN = {
  lcp: 'Main content appears quickly',
  fcp: 'Something shows on screen quickly',
  ttfb: 'Server responds quickly',
  cls: 'Page is stable – nothing jumps around',
  tbt: 'Page is not frozen by JavaScript',
  si: 'Page looks complete quickly',
  inp: 'Page reacts quickly to taps and clicks',
};
const CATEGORY = {
  lcp: 'Main content (LCP)', images: 'Images', video: 'Videos', css: 'CSS & fonts', fonts: 'CSS & fonts', javascript: 'JavaScript',
  network: 'Server & network', server: 'Server & network', 'third-party': 'Third-party scripts', cls: 'Layout shifts (CLS)', seo: 'SEO',
};

export const scoreRating = (s) => (s === null || s === undefined ? 'unavailable' : s >= 90 ? 'good' : s >= 50 ? 'needs-improvement' : 'poor');

export function savingsText(s) {
  if (!s) return '';
  const p = [];
  if (s.ms) p.push(`${formatMs(s.ms)} faster`);
  if (s.bytes) p.push(`${formatBytes(s.bytes)} smaller`);
  return p.join(' · ');
}

const hostOf = (u) => {
  try {
    return new URL(u).host;
  } catch {
    return u || 'site';
  }
};

function verdict(score) {
  if (score === null || score === undefined) return { label: 'Not measured', text: 'The performance score could not be measured for this scan.' };
  if (score >= 90) return { label: 'Fast', text: 'Great – this page is fast. Keep it that way by checking new images and scripts before adding them.' };
  if (score >= 50) return { label: 'Average', text: 'The page works, but some steps feel slow – especially on mobile. Fixing the items under “What to fix first” will make it noticeably faster.' };
  return { label: 'Slow', text: 'Visitors wait too long for this page. Start with the items under “What to fix first” – they have the biggest effect.' };
}

export function buildReportModel(report, compare = null) {
  const host = hostOf(report.finalUrl);
  const scores = [
    { key: 'performance', label: 'Performance', value: report.scores?.performance ?? null },
    { key: 'accessibility', label: 'Accessibility', value: report.scores?.accessibility ?? null },
    { key: 'bestPractices', label: 'Best Practices', value: report.scores?.bestPractices ?? null },
    { key: 'seo', label: 'SEO', value: report.scores?.seo ?? null },
  ].map((s) => ({ ...s, rating: scoreRating(s.value) }));

  const metrics = ['fcp', 'lcp', 'tbt', 'cls', 'si', 'ttfb', 'inp']
    .map((k) => {
      const m = METRICS[k];
      if (!m) return null;
      const lab = k === 'inp' ? null : report.lab?.[k]?.value ?? null;
      const field = report.field?.metrics?.[k]?.p75 ?? null;
      const value = k === 'inp' ? field : lab;
      if (k === 'inp' && value === null) return null;
      const rating = rateMetric(k, value);
      return {
        key: k,
        short: m.short,
        name: m.label,
        value: value === null ? '—' : formatMetric(k, value),
        rating,
        ratingText: RATING_TEXT[rating] || 'Not measured',
        meaning: MEANING[k] || m.description,
        target: `Good: under ${formatMetric(k, m.good)}`,
        field: m.labOnly || field === null ? null : formatMetric(k, field),
        fieldRating: m.labOnly || field === null ? null : rateMetric(k, field),
      };
    })
    .filter(Boolean);

  const wins = metrics.filter((m) => m.rating === 'good').map((m) => `${WIN[m.key] || m.name} (${m.short} ${m.value})`);
  for (const s of scores) if (s.key !== 'performance' && s.rating === 'good') wins.push(`${s.label} score is ${s.value}/100`);

  const issues = report.issues || [];
  const issueRow = (i) => ({
    id: i.id,
    priority: i.priority,
    priorityText: PRIORITY_TEXT[i.priority] || i.priority,
    category: CATEGORY[i.category] || i.category,
    title: i.title,
    why: i.why || i.description || '',
    impact: i.impact || '',
    fix: i.solution || '',
    saving: savingsText(i.savings),
    savingSource: i.savings?.source || null,
    metrics: (i.metrics || []).join(', '),
    resource: i.resource || '',
  });
  const allIssues = issues.map(issueRow);
  const topFixes = allIssues.slice(0, 6);

  // Images: per-image plan (resize / convert / compress, target size).
  const images = (report.images?.images || [])
    .map((img) => ({ img, plan: imagePlan(img, { strategy: report.strategy }) }))
    .filter((x) => x.plan.verdict !== 'ok')
    .sort((a, b) => (b.plan.savingsBytes || 0) - (a.plan.savingsBytes || 0))
    .slice(0, 40)
    .map(({ img, plan }) => ({
      file: fileName(img.url),
      url: img.url,
      current: plan.currentBytes ? formatBytes(plan.currentBytes) : '—',
      target: plan.targetBytes ? formatBytes(plan.targetBytes) : '—',
      saving: plan.savingsBytes ? `${formatBytes(plan.savingsBytes)} (${plan.savingsPct}%)` : '—',
      savingBytes: plan.savingsBytes || 0,
      todo: plan.steps.map((s) => s.title).join('; '),
    }));

  const fileRows = (files, min) => (files || [])
    .filter((f) => (f.unusedBytes || 0) >= min)
    .sort((a, b) => b.unusedBytes - a.unusedBytes)
    .slice(0, 30)
    .map((f) => ({
      file: fileName(f.url),
      url: f.url,
      owner: ownerOf(f).label,
      size: f.transferSize != null ? formatBytes(f.transferSize) : '—',
      unused: `${formatBytes(f.unusedBytes)} (${Math.round(f.unusedPercent ?? 0)}%)`,
    }));
  const unusedCss = fileRows(report.css?.files, 1024);
  const unusedJs = fileRows(report.js?.files, 5 * 1024);
  const renderBlocking = [
    ...(report.css?.files || []).filter((f) => f.renderBlocking).map((f) => ({ ...f, kind: 'CSS' })),
    ...(report.js?.files || []).filter((f) => f.renderBlocking).map((f) => ({ ...f, kind: 'JS' })),
  ]
    .sort((a, b) => (b.blockingMs || 0) - (a.blockingMs || 0))
    .map((f) => ({
      type: f.kind,
      file: fileName(f.url),
      url: f.url,
      owner: ownerOf(f).label,
      size: f.transferSize != null ? formatBytes(f.transferSize) : '—',
      delay: f.blockingMs ? formatMs(f.blockingMs) : '—',
      fix: f.kind === 'JS' ? 'Add defer to the <script> tag' : 'Inline critical CSS, load this file asynchronously',
    }));
  const thirdParties = (report.thirdParty?.entities || []).slice(0, 20).map((e) => ({
    name: e.product || e.name,
    category: e.category || '',
    size: formatBytes(e.transferSize),
    cpu: e.mainThreadMs ? formatMs(e.mainThreadMs) : '—',
    advice: e.recommendation || '',
  }));

  const lcp = report.lcp || {};
  const v = verdict(scores[0].value);
  const src = report.sources || {};

  return {
    combined: false,
    host,
    url: report.finalUrl,
    date: new Date(report.createdAt).toLocaleString(),
    dateShort: new Date(report.createdAt).toISOString().slice(0, 10),
    device: report.strategy === 'desktop' ? 'Desktop' : 'Mobile',
    platform: report.platform?.label ? `${report.platform.label}${report.platform.theme ? ` · ${report.platform.theme}` : ''}` : 'Not detected',
    sources: `Lighthouse ${src.lighthouseVersion || ''}${src.lighthouse === 'psi' ? ' (PageSpeed Insights)' : ''}${src.field ? ' · real-user data (Chrome UX Report)' : ''}`.trim(),
    performance: scores[0],
    verdict: v,
    scores,
    metrics,
    wins,
    topFixes,
    allIssues,
    issueCounts: ['critical', 'high', 'medium', 'low'].map((p) => ({ priority: p, text: PRIORITY_TEXT[p], count: allIssues.filter((i) => i.priority === p).length })),
    lcp: {
      element: lcp.element?.selector || lcp.element?.nodeLabel || lcp.element?.tag || null,
      image: lcp.imageUrl || null,
      phases: (lcp.phases || []).map((p) => ({ label: p.label, ms: p.ms, text: formatMs(p.ms), percent: p.percent ?? null })),
      biggest: lcp.dominantPhase ? `${lcp.dominantPhase.label} (${formatMs(lcp.dominantPhase.ms)}) – ${lcp.dominantPhase.explanation || ''}` : null,
    },
    images,
    imageSaving: images.reduce((s, i) => s + i.savingBytes, 0),
    unusedCss,
    unusedJs,
    renderBlocking,
    thirdParties,
    compare: compare?.comparison
      ? {
          before: `${compare.a.strategy} · ${new Date(compare.a.createdAt).toLocaleString()}`,
          after: `${compare.b.strategy} · ${new Date(compare.b.createdAt).toLocaleString()}`,
          scores: compare.comparison.scores.map((s) => ({ name: s.key, before: s.before ?? '—', after: s.after ?? '—', change: s.delta === null ? '—' : `${s.delta > 0 ? '+' : ''}${s.delta}`, better: s.delta === null ? null : s.delta > 0 })),
          metrics: compare.comparison.metrics.map((m) => ({ name: m.key.toUpperCase(), before: formatMetric(m.key, m.before), after: formatMetric(m.key, m.after), change: m.percent === null ? '—' : `${m.percent > 0 ? '+' : ''}${m.percent.toFixed(1)}%`, better: m.improved })),
        }
      : null,
    glossary: Object.entries(MEANING).map(([k, t]) => ({ term: `${METRICS[k]?.short || k.toUpperCase()} – ${METRICS[k]?.label || ''}`, text: t })),
  };
}

export const reportFileName = (m, ext) => `speedlab-${m.host}-${m.device.toLowerCase()}-${m.dateShort}.${ext}`;

// ---------------------------------------------------------------------------------------------
// Mobile + Desktop in one report: same shape as a single model, plus `devices` (per-device
// scores/metrics/LCP) and a `devices` label on every merged issue / file row.

const PRIO_RANK = { critical: 3, high: 2, medium: 1, low: 0 };
const RATE_RANK = { poor: 3, 'needs-improvement': 2, good: 1, unavailable: 0 };
const issueKey = (i) => `${i.category}|${String(i.title).replace(/\s*\([^)]*\)\s*$/, '').toLowerCase()}`;

function mergeRows(models, pick, keyOf, better) {
  const map = new Map();
  for (const md of models) {
    for (const row of pick(md)) {
      const k = keyOf(row);
      const cur = map.get(k);
      if (!cur) map.set(k, { ...row, devices: [md.device] });
      else {
        if (!cur.devices.includes(md.device)) cur.devices.push(md.device);
        if (better && better(row, cur)) Object.assign(cur, { ...row, devices: cur.devices });
      }
    }
  }
  return [...map.values()].map((r) => ({ ...r, deviceText: r.devices.length > 1 ? 'Mobile + Desktop' : r.devices[0] }));
}

export function buildCombinedModel(reports) {
  const models = reports.map((r) => buildReportModel(r)).sort((a, b) => (a.device === 'Mobile' ? -1 : 1) - (b.device === 'Mobile' ? -1 : 1));
  if (models.length === 1) return models[0];
  const [first] = models;
  const worstPerf = models.reduce((w, md) => ((md.performance.value ?? 101) < (w.performance.value ?? 101) ? md : w), first);

  const scores = first.scores.map((s, i) => {
    const byDevice = models.map((md) => ({ device: md.device, value: md.scores[i].value, rating: md.scores[i].rating }));
    const worst = byDevice.reduce((w, d) => ((d.value ?? 101) < (w.value ?? 101) ? d : w), byDevice[0]);
    return { ...s, value: worst.value, rating: worst.rating, byDevice };
  });
  const keys = [...new Set(models.flatMap((md) => md.metrics.map((x) => x.key)))];
  const metrics = keys.map((k) => {
    const byDevice = models.map((md) => ({ device: md.device, ...(md.metrics.find((x) => x.key === k) || { value: '—', rating: 'unavailable', ratingText: 'Not measured' }) }));
    const base = byDevice.find((d) => d.short) || byDevice[0];
    const worst = byDevice.reduce((w, d) => (RATE_RANK[d.rating] > RATE_RANK[w.rating] ? d : w), byDevice[0]);
    return { ...base, rating: worst.rating, ratingText: worst.ratingText, value: worst.value, byDevice };
  });

  // What is good: one line per metric/score, with each device's value.
  const wins = [];
  const vals = (list) => list.map((d) => `${d.device} ${d.value ?? '—'}`).join(' · ');
  for (const mt of metrics) {
    const good = mt.byDevice.filter((d) => d.rating === 'good');
    if (!good.length) continue;
    wins.push(`${WIN[mt.key] || mt.name} – ${good.length === mt.byDevice.length ? `${mt.short}: ${vals(mt.byDevice)}` : `${good[0].device} only (${mt.short} ${good[0].value})`}`);
  }
  for (const s of scores.slice(1)) {
    const good = s.byDevice.filter((d) => d.rating === 'good');
    if (!good.length) continue;
    wins.push(`${s.label} score – ${good.length === s.byDevice.length ? vals(s.byDevice) : `${good[0].device} only (${good[0].value})`}`);
  }

  const allIssues = mergeRows(models, (md) => md.allIssues, issueKey, (a, b) => PRIO_RANK[a.priority] > PRIO_RANK[b.priority])
    .sort((a, b) => PRIO_RANK[b.priority] - PRIO_RANK[a.priority] || b.devices.length - a.devices.length);
  const images = mergeRows(models, (md) => md.images, (r) => r.url, (a, b) => a.savingBytes > b.savingBytes).sort((a, b) => b.savingBytes - a.savingBytes);
  const fileKey = (r) => `${r.type || ''}|${r.url}`;

  return {
    ...first,
    combined: true,
    device: 'Mobile + Desktop',
    date: models.map((md) => `${md.device}: ${md.date}`).join('   ·   '),
    dateShort: models.map((md) => md.dateShort).sort().pop(),
    performance: scores[0],
    verdict: worstPerf.verdict,
    devices: models.map((md) => ({ device: md.device, performance: md.performance, verdict: md.verdict, lcp: md.lcp, date: md.date })),
    scores,
    metrics,
    wins,
    allIssues,
    topFixes: allIssues.slice(0, 6),
    issueCounts: ['critical', 'high', 'medium', 'low'].map((p) => ({ priority: p, text: PRIORITY_TEXT[p], count: allIssues.filter((i) => i.priority === p).length })),
    images,
    imageSaving: images.reduce((s, i) => s + i.savingBytes, 0),
    unusedCss: mergeRows(models, (md) => md.unusedCss, fileKey),
    unusedJs: mergeRows(models, (md) => md.unusedJs, fileKey),
    renderBlocking: mergeRows(models, (md) => md.renderBlocking, fileKey),
    thirdParties: mergeRows(models, (md) => md.thirdParties, (r) => r.name),
    lcps: models.filter((md) => md.lcp.phases.length || md.lcp.element).map((md) => ({ device: md.device, ...md.lcp })),
    compare: null,
  };
}
