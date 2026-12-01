// Client-side PDF report (jsPDF + jspdf-autotable, lazy-loaded). Plain-language, visual layout:
// cover with score gauge and verdict, metric cards, what is good, what to fix first, details.

import { buildReportModel, buildCombinedModel } from './reportModel.js';

const C = {
  ink: [15, 23, 42],
  text: [51, 65, 85],
  muted: [100, 116, 139],
  line: [226, 232, 240],
  soft: [248, 250, 252],
  dark: [11, 18, 20],
  dark2: [20, 32, 36],
  brand: [166, 212, 20],
  good: [12, 170, 90],
  avg: [230, 140, 0],
  poor: [225, 60, 50],
  na: [148, 163, 184],
};
const RATE = { good: C.good, 'needs-improvement': C.avg, poor: C.poor, unavailable: C.na };
const RATE_BG = { good: [220, 252, 231], 'needs-improvement': [254, 243, 199], poor: [254, 226, 226], unavailable: [241, 245, 249] };
const PRIO = { critical: C.poor, high: [234, 88, 12], medium: C.avg, low: [2, 132, 199] };

// jsPDF's built-in fonts only cover Windows-1252: swap the few symbols they cannot draw.
const WIN1252 = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ'.split(''));
const clean = (s) =>
  Array.isArray(s)
    ? s.map(clean)
    : String(s ?? '')
    .replace(/[≤]/g, '<=')
    .replace(/[≥]/g, '>=')
    .replace(/[→⇒➜]/g, '->')
    .replace(/[←]/g, '<-')
    .replace(/[✓✔]/g, 'OK')
    .replace(/[×]/g, 'x')
    .replace(/[​-‍﻿]/g, '')
    .replace(/[^\x00-\xff]/g, (ch) => (WIN1252.has(ch) ? ch : ''));

export async function generatePdfReport({ report, reports, compare = null }) {
  const [{ jsPDF }, autoTableMod] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const pick = (mod) => [mod?.default, mod?.autoTable, mod?.default?.default, mod?.default?.autoTable].find((f) => typeof f === 'function');
  const autoTable = pick(autoTableMod);
  const m = reports?.length > 1 ? buildCombinedModel(reports) : buildReportModel(report || reports[0], compare);
  const both = !!m.combined;
  const devCol = (r) => (both ? [r.deviceText || ''] : []);
  const devHead = both ? ['Device'] : [];
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 40;
  const CW = W - 2 * M;
  let y = 0;

  const font = (style = 'normal', size = 10, color = C.text) => {
    doc.setFont('helvetica', style);
    doc.setFontSize(size);
    doc.setTextColor(...color);
  };
  const text = (t, x, yy, opts) => doc.text(clean(t), x, yy, opts);
  const lines = (t, w) => doc.splitTextToSize(clean(t), w);
  const newPage = () => {
    doc.addPage();
    y = M + 10;
  };
  const ensure = (h) => {
    if (y + h > H - 48) newPage();
  };
  const pill = (label, x, yy, fg, bg, size = 8) => {
    font('bold', size, fg);
    const w = doc.getTextWidth(clean(label)) + 12;
    doc.setFillColor(...bg);
    doc.roundedRect(x, yy - size - 1, w, size + 7, (size + 7) / 2, (size + 7) / 2, 'F');
    text(label, x + 6, yy + 1);
    return w;
  };
  const pillWidth = (label, size = 8) => {
    font('bold', size);
    return doc.getTextWidth(clean(label)) + 12;
  };
  const section = (title, subtitle) => {
    ensure(120);
    y += 14;
    doc.setFillColor(...C.brand);
    doc.roundedRect(M, y - 13, 4, 18, 2, 2, 'F');
    font('bold', 15, C.ink);
    text(title, M + 12, y);
    y += 8;
    if (subtitle) {
      font('normal', 9, C.muted);
      const l = lines(subtitle, CW - 12);
      text(l, M + 12, y + 9);
      y += l.length * 12 + 2;
    }
    y += 10;
  };
  const table = (head, body, opts = {}) => {
    autoTable(doc, {
      startY: y,
      head: [head.map(clean)],
      body: body.map((r) => r.map((c) => (typeof c === 'object' && c !== null ? { ...c, content: clean(c.content) } : clean(c)))),
      margin: { left: M, right: M, top: M + 10, bottom: 48 },
      theme: 'plain',
      styles: { fontSize: 8, cellPadding: { top: 5, bottom: 5, left: 6, right: 6 }, overflow: 'linebreak', textColor: C.text, lineColor: C.line, lineWidth: { bottom: 0.5 } },
      headStyles: { fillColor: C.dark, textColor: 255, fontStyle: 'bold', fontSize: 8 },
      alternateRowStyles: { fillColor: C.soft },
      ...opts,
    });
    y = doc.lastAutoTable.finalY + 16;
  };

  /** Ring gauge (score 0–100) drawn with short thick segments. */
  const gauge = (cx, cy, r, score, rating, width, labelSize, onDark) => {
    const start = Math.PI * 0.75;
    const sweep = Math.PI * 1.5;
    const seg = (a0, a1, color) => {
      doc.setDrawColor(...color);
      doc.setLineWidth(width);
      doc.setLineCap('round');
      const n = Math.max(2, Math.ceil(((a1 - a0) / sweep) * 60));
      for (let i = 0; i < n; i += 1) {
        const t0 = a0 + ((a1 - a0) * i) / n;
        const t1 = a0 + ((a1 - a0) * (i + 1)) / n;
        doc.line(cx + r * Math.cos(t0), cy + r * Math.sin(t0), cx + r * Math.cos(t1), cy + r * Math.sin(t1));
      }
    };
    seg(start, start + sweep, onDark ? [45, 60, 66] : C.line);
    if (typeof score === 'number' && score > 0) seg(start, start + (sweep * Math.min(100, score)) / 100, RATE[rating]);
    doc.setLineCap('butt');
    font('bold', labelSize, onDark ? [255, 255, 255] : C.ink);
    text(score ?? '—', cx, cy + labelSize * 0.35, { align: 'center' });
  };

  // ============================ COVER ============================
  doc.setFillColor(...C.dark);
  doc.rect(0, 0, W, 330, 'F');
  doc.setFillColor(...C.dark2);
  doc.circle(W - 40, 40, 150, 'F');
  doc.setFillColor(...C.brand);
  doc.rect(0, 330, W, 4, 'F');

  font('bold', 11, C.brand);
  text('SPEEDLAB PRO', M, 50);
  font('normal', 9, [170, 185, 190]);
  text('Website Speed Report', M, 64);

  font('bold', 26, [255, 255, 255]);
  const hostLines = lines(m.host, W / 2 - M);
  text(hostLines, M, 120);
  let cy = 120 + (hostLines.length - 1) * 30 + 24;
  font('normal', 9, [170, 185, 190]);
  const infoRows = both
    ? [...m.devices.map((dv) => [`${dv.device}`, `scanned ${dv.date}`]), ['Platform', m.platform]]
    : [['Scanned', m.date], ['Device', m.device], ['Platform', m.platform]];
  for (const [k, v] of infoRows) {
    text(`${k}:`, M, cy);
    font('bold', 9, [235, 240, 242]);
    const vl = lines(v, W / 2 - M - 50);
    text(vl, M + 55, cy);
    font('normal', 9, [170, 185, 190]);
    cy += 15 * vl.length;
  }

  // verdict
  const vRating = m.performance.rating;
  cy += 14;
  if (both) {
    let vx = M;
    for (const dv of m.devices) vx += pill(`${dv.device.toUpperCase()} · ${dv.verdict.label.toUpperCase()}`, vx, cy, [255, 255, 255], RATE[dv.performance.rating], 9) + 8;
  } else pill(m.verdict.label.toUpperCase(), M, cy, [255, 255, 255], RATE[vRating], 10);
  font('normal', 10, [215, 225, 228]);
  const vt = lines(m.verdict.text, W / 2 - M + 10);
  text(vt, M, cy + 24);

  // score gauge(s)
  if (both) {
    m.devices.forEach((dv, i) => {
      const gx = W - 215 + i * 125;
      gauge(gx, 165, 50, dv.performance.value, dv.performance.rating, 11, 32, true);
      font('bold', 9, [170, 185, 190]);
      text(dv.device.toUpperCase(), gx, 240, { align: 'center' });
    });
    font('bold', 8, [120, 135, 140]);
    text('PERFORMANCE SCORE', W - 152, 268, { align: 'center' });
  } else {
    gauge(W - 150, 165, 78, m.performance.value, vRating, 14, 46, true);
    font('bold', 9, [170, 185, 190]);
    text('PERFORMANCE SCORE', W - 150, 268, { align: 'center' });
  }

  // small score cards
  y = 360;
  const others = m.scores.slice(1);
  const cw3 = (CW - 20) / 3;
  others.forEach((s, i) => {
    const x = M + i * (cw3 + 10);
    doc.setFillColor(...C.soft);
    doc.setDrawColor(...C.line);
    doc.setLineWidth(0.6);
    doc.roundedRect(x, y, cw3, 74, 8, 8, 'FD');
    gauge(x + 36, y + 39, 20, s.value, s.rating, 5, 13, false);
    font('bold', 11, C.ink);
    text(s.label, x + 68, y + 34);
    if (both && s.byDevice) {
      font('normal', 8, C.muted);
      text(s.byDevice.map((d) => `${d.device} ${d.value ?? '—'}`).join('  ·  '), x + 68, y + 48);
    } else {
      font('normal', 8.5, RATE[s.rating]);
      text(s.rating === 'good' ? 'Good' : s.rating === 'needs-improvement' ? 'Needs work' : s.rating === 'poor' ? 'Poor' : 'Not measured', x + 68, y + 48);
    }
  });
  y += 100;

  // issue count strip
  font('bold', 10, C.ink);
  text('Issues found:', M, y);
  let px = M + 78;
  for (const c of m.issueCounts) {
    px += pill(`${c.count} ${c.text}`, px, y, [255, 255, 255], c.count ? PRIO[c.priority] : C.na, 8.5) + 6;
  }
  y += 22;

  // ======================= AT A GLANCE (metric cards) =======================
  section('Speed at a glance', both ? 'Mobile and desktop lab measurements side by side. Green = good, orange = needs work, red = poor.' : 'Lab measurements from this scan. Green = good, orange = needs work, red = poor.');
  const cols = 2;
  const cardW = (CW - 12) / cols;
  const cardH = 84;
  m.metrics.forEach((mt, i) => {
    if (i % cols === 0) ensure(cardH + 12);
    const x = M + (i % cols) * (cardW + 12);
    const cy0 = y;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...C.line);
    doc.setLineWidth(0.6);
    doc.roundedRect(x, cy0, cardW, cardH, 8, 8, 'FD');
    doc.setFillColor(...RATE[mt.rating]);
    doc.roundedRect(x, cy0, 5, cardH, 2.5, 2.5, 'F');
    font('bold', 10, C.ink);
    text(`${mt.short}`, x + 16, cy0 + 20);
    const shortW = doc.getTextWidth(clean(mt.short));
    font('normal', 8, C.muted);
    text(mt.name, x + 16 + shortW + 8, cy0 + 20);
    if (both && mt.byDevice) {
      mt.byDevice.forEach((dv, di) => {
        const vx = x + 16 + di * ((cardW - 28) / 2);
        font('normal', 7, C.muted);
        text(dv.device.toUpperCase(), vx, cy0 + 33);
        font('bold', 15, RATE[dv.rating]);
        text(dv.value, vx, cy0 + 49);
        const vw = doc.getTextWidth(clean(dv.value));
        pill(dv.ratingText, vx + vw + 6, cy0 + 47, RATE[dv.rating], RATE_BG[dv.rating], 7);
      });
    } else {
      font('bold', 22, RATE[mt.rating]);
      text(mt.value, x + 16, cy0 + 48);
      pill(mt.ratingText, x + cardW - 12 - pillWidth(mt.ratingText, 8), cy0 + 44, RATE[mt.rating], RATE_BG[mt.rating], 8);
    }
    font('normal', 8, C.text);
    const ml = lines(mt.meaning, cardW - 28);
    text(ml.slice(0, 2), x + 16, cy0 + 63);
    font('normal', 7.5, C.muted);
    text(`${mt.target}${mt.field ? `   ·   Real visitors: ${mt.field}` : ''}`, x + 16, cy0 + cardH - 7);
    if (i % cols === cols - 1 || i === m.metrics.length - 1) y += cardH + 12;
  });

  // ======================= WHAT IS GOOD =======================
  if (m.wins.length) {
    section("What's already good");
    for (const w of m.wins) {
      ensure(20);
      doc.setFillColor(...C.good);
      doc.circle(M + 7, y - 3, 6, 'F');
      doc.setDrawColor(255, 255, 255);
      doc.setLineWidth(1.4);
      doc.line(M + 4, y - 3, M + 6.3, y - 0.6);
      doc.line(M + 6.3, y - 0.6, M + 10.5, y - 6);
      font('normal', 10, C.text);
      text(w, M + 20, y);
      y += 18;
    }
  }

  // ======================= WHAT TO FIX FIRST =======================
  if (m.topFixes.length) {
    section('What to fix first', 'The most important problems, in order. Each one says why it matters and how to fix it.');
    m.topFixes.forEach((f, i) => {
      font('normal', 8.5, C.text);
      const whyL = lines(f.why, CW - 60);
      const fixL = lines(f.fix, CW - 60);
      const h = 73 + (whyL.length + fixL.length) * 11 + (f.saving ? 16 : 4);
      ensure(h + 10);
      const y0 = y;
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(...C.line);
      doc.setLineWidth(0.6);
      doc.roundedRect(M, y0, CW, h, 8, 8, 'FD');
      doc.setFillColor(...PRIO[f.priority] || C.na);
      doc.circle(M + 20, y0 + 20, 11, 'F');
      font('bold', 11, [255, 255, 255]);
      text(String(i + 1), M + 20, y0 + 24, { align: 'center' });
      font('bold', 10.5, C.ink);
      const tl = lines(f.title, CW - 150);
      text(tl[0], M + 40, y0 + 18);
      pill(f.priorityText, M + CW - 12 - pillWidth(f.priorityText, 7.5), y0 + 18, [255, 255, 255], PRIO[f.priority] || C.na, 7.5);
      font('normal', 8, C.muted);
      text(`${f.category}${f.metrics ? `  ·  affects ${f.metrics}` : ''}${both ? `  ·  ${f.deviceText}` : ''}`, M + 40, y0 + 31);
      let yy = y0 + 47;
      font('bold', 8.5, C.ink);
      text('Why it matters', M + 40, yy);
      font('normal', 8.5, C.text);
      text(whyL, M + 40, yy + 11);
      yy += 11 + whyL.length * 11 + 4;
      font('bold', 8.5, C.good);
      text('How to fix', M + 40, yy);
      font('normal', 8.5, C.text);
      text(fixL, M + 40, yy + 11);
      yy += 11 + fixL.length * 11;
      if (f.saving) {
        font('bold', 8.5, C.good);
        text(`Expected saving: ${f.saving}${f.savingSource && f.savingSource !== 'measured' ? ' (estimate)' : ''}`, M + 40, yy + 8);
      }
      y = y0 + h + 10;
    });
  }

  // ======================= LCP =======================
  const lcps = m.lcps || (m.lcp.phases.length || m.lcp.element ? [{ device: null, ...m.lcp }] : []);
  for (const lc of lcps) {
    section(`Why the main content takes this long (LCP${lc.device ? ` – ${lc.device}` : ''})`, 'Largest Contentful Paint split into its phases. The longest bar is where to look first.');
    if (lc.element) {
      font('normal', 9, C.text);
      text(lines(`Main element: ${lc.element}${lc.image ? `   ·   Image: ${lc.image}` : ''}`, CW), M, y);
      y += 22;
    }
    if (lc.phases.length) {
      const total = lc.phases.reduce((s, p) => s + p.ms, 0) || 1;
      const colors = [[14, 165, 233], [245, 158, 11], [139, 92, 246], [236, 72, 153]];
      ensure(70);
      let x = M;
      lc.phases.forEach((p, i) => {
        const w = (CW * p.ms) / total;
        doc.setFillColor(...colors[i % 4]);
        if (w > 0.5) doc.rect(x, y, w, 14, 'F');
        x += w;
      });
      y += 30;
      lc.phases.forEach((p, i) => {
        doc.setFillColor(...colors[i % 4]);
        doc.rect(M + (i % 2) * (CW / 2), y - 7, 8, 8, 'F');
        font('normal', 9, C.text);
        text(`${p.label}: ${p.text}${p.percent != null ? ` (${p.percent}%)` : ''}`, M + 14 + (i % 2) * (CW / 2), y);
        if (i % 2 === 1 || i === lc.phases.length - 1) y += 15;
      });
      if (lc.biggest) {
        y += 4;
        font('normal', 8.5, C.muted);
        const bl = lines(`Biggest phase: ${lc.biggest}`, CW);
        ensure(bl.length * 11);
        text(bl, M, y);
        y += bl.length * 11 + 6;
      }
    }
  }

  // ======================= DETAILS =======================
  if (m.images.length) {
    section('Images to optimize', `Resize / compress these files. Together they can save about ${Math.round(m.imageSaving / 1024)} KB of download.`);
    table([...devHead, 'Image', 'Now', 'After', 'Saves', 'What to do'], m.images.map((i) => [...devCol(i), i.file, i.current, i.target, i.saving, i.todo]), {
      columnStyles: both ? { 0: { cellWidth: 55 }, 1: { cellWidth: 105 }, 2: { cellWidth: 44 }, 3: { cellWidth: 44 }, 4: { cellWidth: 66, textColor: C.good, fontStyle: 'bold' } } : { 0: { cellWidth: 120 }, 1: { cellWidth: 48 }, 2: { cellWidth: 48 }, 3: { cellWidth: 70, textColor: C.good, fontStyle: 'bold' } },
    });
  }
  if (m.renderBlocking.length) {
    section('Files that block the first paint', 'The browser must download these before showing anything.');
    table([...devHead, 'Type', 'File', 'Added by', 'Delay', 'Fix'], m.renderBlocking.map((r) => [...devCol(r), r.type, r.file, r.owner, r.delay, r.fix]), {
      columnStyles: both ? { 1: { cellWidth: 34 }, 4: { cellWidth: 50, textColor: C.poor, fontStyle: 'bold' } } : { 0: { cellWidth: 34 }, 3: { cellWidth: 50, textColor: C.poor, fontStyle: 'bold' } },
    });
  }
  if (m.unusedCss.length || m.unusedJs.length) {
    section('Code that is downloaded but not used', 'Unused CSS and JavaScript on this page – load it only where needed, or remove it.');
    const rows = [...m.unusedCss.map((r) => [...devCol(r), 'CSS', r.file, r.owner, r.size, r.unused]), ...m.unusedJs.map((r) => [...devCol(r), 'JS', r.file, r.owner, r.size, r.unused])];
    table([...devHead, 'Type', 'File', 'Added by', 'Size', 'Unused'], rows, { columnStyles: both ? { 1: { cellWidth: 34 }, 5: { textColor: C.poor, fontStyle: 'bold' } } : { 0: { cellWidth: 34 }, 4: { textColor: C.poor, fontStyle: 'bold' } } });
  }
  if (m.thirdParties.length) {
    section('Third-party services', 'Scripts from other companies (analytics, chat, maps…). Remove the ones you do not need, delay the rest.');
    table(['Service', 'Type', 'Download', 'CPU time', 'Advice'], m.thirdParties.map((t) => [t.name, t.category, t.size, t.cpu, t.advice]), { columnStyles: { 4: { cellWidth: 190 } } });
  }

  if (m.allIssues.length) {
    section('All issues', `${m.allIssues.length} issues, most important first.`);
    table(
      ['#', 'Priority', 'Issue', 'How to fix', 'Saving'],
      m.allIssues.map((i, n) => [n + 1, { content: i.priorityText, styles: { textColor: PRIO[i.priority] || C.na, fontStyle: 'bold' } }, `${i.title}\n${i.category}${both ? ` · ${i.deviceText}` : ''}`, i.fix, i.saving || '—']),
      { columnStyles: { 0: { cellWidth: 22 }, 1: { cellWidth: 50 }, 2: { cellWidth: 150 }, 4: { cellWidth: 70 } } },
    );
  }

  if (m.compare) {
    section('Before and after', `Before: ${m.compare.before}   ·   After: ${m.compare.after}`);
    const colorCell = (t, better) => ({ content: t, styles: { textColor: better === null ? C.text : better ? C.good : C.poor, fontStyle: 'bold' } });
    table(['Score', 'Before', 'After', 'Change'], m.compare.scores.map((s) => [s.name, s.before, s.after, colorCell(s.change, s.better)]));
    table(['Metric', 'Before', 'After', 'Change'], m.compare.metrics.map((s) => [s.name, s.before, s.after, colorCell(s.change, s.better)]));
  }

  section('What these terms mean');
  for (const g of m.glossary) {
    font('normal', 8.5, C.text);
    const l = lines(g.text, CW - 170);
    ensure(l.length * 11 + 6);
    font('bold', 8.5, C.ink);
    text(g.term, M, y);
    font('normal', 8.5, C.text);
    text(l, M + 170, y);
    y += l.length * 11 + 6;
  }
  y += 6;
  font('normal', 7.5, C.muted);
  const note = lines(`Data: ${m.sources}. Lab results can vary a little between runs. Savings marked as estimates are projections, not guarantees.`, CW);
  ensure(note.length * 10);
  text(note, M, y);

  // footer on every page (not on the dark cover header area)
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i += 1) {
    doc.setPage(i);
    doc.setDrawColor(...C.line);
    doc.setLineWidth(0.5);
    doc.line(M, H - 32, W - M, H - 32);
    font('normal', 7.5, C.muted);
    text(`SpeedLab Pro  ·  ${m.host}  ·  ${m.device}  ·  ${m.dateShort}`, M, H - 18);
    text(`Page ${i} of ${pages}`, W - M, H - 18, { align: 'right' });
  }
  return doc;
}
