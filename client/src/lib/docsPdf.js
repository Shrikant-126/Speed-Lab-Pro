// PDF version of the in-app documentation (Settings → Documentation → Download PDF).
// Presentation-style layout: dark cover, clickable contents with page numbers, every main
// section on its own page with a coloured header band, timeline diagram, technology tiles,
// colour-coded comparison, metric cards and one "card" per app page that never splits its header.
import { DOCS, DOCS_VERSION } from './docsContent.js';

const C = {
  ink: [15, 23, 42], text: [51, 65, 85], muted: [100, 116, 139], line: [226, 232, 240], soft: [248, 250, 252],
  dark: [11, 18, 20], dark2: [22, 34, 38], white: [255, 255, 255],
  brand: [166, 212, 20], good: [16, 163, 90], avg: [230, 140, 0], poor: [220, 60, 50],
};
const ACCENT = {
  what: [124, 58, 237], how: [14, 165, 233], stack: [16, 163, 90], modes: [234, 88, 12],
  pages: [79, 70, 229], metrics: [219, 39, 119], config: [13, 148, 136], faq: [100, 116, 139],
};
const tint = (rgb, a) => rgb.map((v) => Math.round(255 - (255 - v) * a));
const GROUPS = [
  ['Dashboard', ['p-overview', 'p-analyzer', 'p-projects']],
  ['Diagnostics', ['p-cwv', 'p-lcp', 'p-images', 'p-video', 'p-css', 'p-js', 'p-console', 'p-network', 'p-third', 'p-seo']],
  ['Optimize', ['p-suggestions', 'p-codegen']],
  ['Manage', ['p-history', 'p-reports', 'p-settings']],
];

// Built-in PDF fonts only cover Windows-1252.
const WIN1252 = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ'.split(''));
const clean = (s) =>
  Array.isArray(s)
    ? s.map(clean)
    : String(s ?? '')
        .replace(/[≤]/g, '<=')
        .replace(/[≥]/g, '>=')
        .replace(/[→⇒]/g, '->')
        .replace(/[≈]/g, '~')
        .replace(/[−]/g, '-')
        .replace(/[^\x00-\xff]/g, (ch) => (WIN1252.has(ch) ? ch : ''));
const firstSentence = (t) => (String(t || '').match(/^.*?[.!?](\s|$)/)?.[0] || String(t || '')).trim();

export async function generateDocsPdf() {
  const [{ jsPDF }, autoTableMod] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const autoTable = [autoTableMod?.default, autoTableMod?.autoTable, autoTableMod?.default?.default, autoTableMod?.default?.autoTable].find((f) => typeof f === 'function');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 44;
  const CW = W - 2 * M;
  const BOTTOM = H - 54;
  let y = 0;
  let accent = C.brand;
  let running = '';
  const toc = []; // { title, page, level, num }

  const font = (style = 'normal', size = 10, color = C.text) => {
    doc.setFont('helvetica', style);
    doc.setFontSize(size);
    doc.setTextColor(...color);
  };
  const lines = (t, w) => doc.splitTextToSize(clean(t), w);
  const txt = (t, x, yy, o) => doc.text(clean(t), x, yy, o);
  const runningHeader = () => {
    if (!running) return;
    doc.setFillColor(...accent);
    doc.rect(0, 0, W, 4, 'F');
    font('bold', 7.5, C.muted);
    txt(running.toUpperCase(), M, 22);
  };
  const newPage = () => {
    doc.addPage();
    runningHeader();
    y = 46;
  };
  const ensure = (h) => {
    if (y + h > BOTTOM) newPage();
  };

  // ---------------------------------------------------------------- blocks
  const para = (t, { size = 10, color = C.text, indent = 0, lh = 14.5 } = {}) => {
    font('normal', size, color);
    for (const ln of lines(t, CW - indent)) {
      ensure(lh);
      txt(ln, M + indent, y);
      y += lh;
    }
    y += 6;
  };
  const checklist = (items) => {
    for (const it of items) {
      font('normal', 10, C.text);
      const l = lines(it, CW - 22);
      ensure(l.length * 14 + 4);
      doc.setFillColor(...tint(accent, 0.18));
      doc.roundedRect(M, y - 9, 12, 12, 3, 3, 'F');
      doc.setDrawColor(...accent);
      doc.setLineWidth(1.4);
      doc.line(M + 3, y - 3, M + 5.4, y - 0.6);
      doc.line(M + 5.4, y - 0.6, M + 9.4, y - 6);
      font('normal', 10, C.text);
      txt(l, M + 20, y);
      y += l.length * 14 + 4;
    }
    y += 4;
  };
  const callout = (label, t, color) => {
    font('normal', 9.5, C.ink);
    const l = lines(t.replace(/^Example:\s*/, ''), CW - 92);
    const h = Math.max(30, l.length * 13 + 16);
    ensure(h + 8);
    doc.setFillColor(...tint(color, 0.1));
    doc.roundedRect(M, y - 4, CW, h, 7, 7, 'F');
    doc.setFillColor(...color);
    doc.roundedRect(M, y - 4, 4, h, 2, 2, 'F');
    font('bold', 7, C.white);
    const lw = doc.getTextWidth(label) + 12;
    doc.setFillColor(...color);
    doc.roundedRect(M + 14, y + 4, lw, 13, 6.5, 6.5, 'F');
    txt(label, M + 20, y + 13);
    font('normal', 9.5, C.ink);
    txt(l, M + 84, y + 13);
    y += h + 10;
  };
  const table = (head, rows, opts = {}) => {
    ensure(60);
    autoTable(doc, {
      startY: y,
      head: [clean(head)],
      body: rows.map((r) => clean(r)),
      margin: { left: M, right: M, top: 46, bottom: 60 },
      theme: 'plain',
      styles: { fontSize: 8.6, cellPadding: { top: 6, bottom: 6, left: 7, right: 7 }, overflow: 'linebreak', textColor: C.text, lineColor: C.line, lineWidth: { bottom: 0.5 }, valign: 'top' },
      headStyles: { fillColor: accent, textColor: 255, fontStyle: 'bold', fontSize: 8.6 },
      columnStyles: { 0: { fontStyle: 'bold', textColor: C.ink } },
      alternateRowStyles: { fillColor: tint(accent, 0.05) },
      willDrawPage: () => {},
      didDrawPage: (d) => {
        if (d.pageNumber > 1) runningHeader();
      },
      ...opts,
    });
    y = doc.lastAutoTable.finalY + 16;
  };

  /** Numbered vertical timeline (How it works). */
  const timeline = (steps) => {
    const x0 = M + 16;
    steps.forEach(([title, desc], i) => {
      font('normal', 9.5, C.text);
      const l = lines(desc, CW - 66);
      const h = l.length * 13 + 30;
      ensure(h + 12);
      doc.setFillColor(...C.white);
      doc.setDrawColor(...C.line);
      doc.setLineWidth(0.7);
      doc.roundedRect(M + 40, y - 6, CW - 40, h, 8, 8, 'FD');
      if (i < steps.length - 1) {
        doc.setDrawColor(...tint(accent, 0.4));
        doc.setLineWidth(2);
        doc.line(x0, y + 10, x0, y + h + 10);
      }
      doc.setFillColor(...accent);
      doc.circle(x0, y + 8, 13, 'F');
      font('bold', 11, C.white);
      txt(String(i + 1), x0, y + 12, { align: 'center' });
      font('bold', 11, C.ink);
      txt(title.replace(/^\d+\.\s*/, ''), M + 54, y + 11);
      font('normal', 9.5, C.text);
      txt(l, M + 54, y + 27);
      y += h + 12;
    });
    y += 2;
  };

  /** Technology tiles, 2 per row. */
  const tiles = (rows) => {
    const gap = 12;
    const w = (CW - gap) / 2;
    for (let i = 0; i < rows.length; i += 2) {
      const pair = rows.slice(i, i + 2).map(([cat, tech, why]) => {
        font('bold', 10, C.ink);
        const tl = lines(tech, w - 24);
        font('normal', 8.6, C.text);
        const wl = lines(why, w - 24);
        return { cat, tl, wl, h: 30 + tl.length * 13 + wl.length * 11.5 + 10 };
      });
      const h = Math.max(...pair.map((p) => p.h));
      ensure(h + gap);
      pair.forEach((p, j) => {
        const x = M + j * (w + gap);
        doc.setFillColor(...C.white);
        doc.setDrawColor(...C.line);
        doc.setLineWidth(0.7);
        doc.roundedRect(x, y, w, h, 9, 9, 'FD');
        doc.setFillColor(...accent);
        doc.roundedRect(x, y, w, 4, 2, 2, 'F');
        font('bold', 7.5, accent);
        txt(p.cat.toUpperCase(), x + 12, y + 19);
        font('bold', 10, C.ink);
        txt(p.tl, x + 12, y + 34);
        font('normal', 8.6, C.text);
        txt(p.wl, x + 12, y + 36 + p.tl.length * 13);
      });
      y += h + gap;
    }
    y += 4;
  };

  /** Metric cards with a good / needs-work / poor bar. */
  const metricCards = (rows) => {
    const gap = 12;
    const w = (CW - gap) / 2;
    for (let i = 0; i < rows.length; i += 2) {
      const pair = rows.slice(i, i + 2);
      const h = 96;
      ensure(h + gap);
      pair.forEach(([name, meaning, good], j) => {
        const x = M + j * (w + gap);
        doc.setFillColor(...C.white);
        doc.setDrawColor(...C.line);
        doc.setLineWidth(0.7);
        doc.roundedRect(x, y, w, h, 9, 9, 'FD');
        const [short, long] = name.split(' – ');
        font('bold', 16, accent);
        txt(short, x + 14, y + 26);
        font('normal', 8, C.muted);
        txt(long || '', x + 14 + doc.getTextWidth(clean(short)) * (16 / 8) + 8, y + 26);
        font('normal', 8.8, C.text);
        txt(lines(meaning, w - 28).slice(0, 2), x + 14, y + 44);
        const bx = x + 14;
        const bw = w - 28;
        const by = y + 72;
        doc.setFillColor(...C.good);
        doc.rect(bx, by, bw * 0.45, 6, 'F');
        doc.setFillColor(...C.avg);
        doc.rect(bx + bw * 0.45, by, bw * 0.3, 6, 'F');
        doc.setFillColor(...C.poor);
        doc.rect(bx + bw * 0.75, by, bw * 0.25, 6, 'F');
        font('bold', 7.5, C.good);
        txt(`GOOD: ${good.toUpperCase()}`, bx, by + 17);
        font('normal', 7.5, C.muted);
        txt('needs work', bx + bw * 0.6, by + 17, { align: 'center' });
        txt('poor', bx + bw * 0.875, by + 17, { align: 'center' });
      });
      y += h + gap;
    }
  };

  const yesNo = {
    didParseCell: (d) => {
      if (d.section !== 'body' || d.column.index === 0) return;
      const v = String(d.cell.raw || '');
      if (/^yes/i.test(v)) d.cell.styles.textColor = C.good;
      else if (/^no\b/i.test(v)) d.cell.styles.textColor = C.poor;
      else d.cell.styles.textColor = C.avg;
      d.cell.styles.fontStyle = 'bold';
    },
  };

  const block = (b, ctx) => {
    if (b.p) para(b.p);
    else if (b.list) checklist(b.list);
    else if (b.example) callout('EXAMPLE', b.example, [101, 140, 0]);
    else if (b.note) callout('NOTE', b.note, [2, 132, 199]);
    else if (b.flow) timeline(b.flow);
    else if (b.table) {
      if (ctx === 'stack' && b.table.head.length === 3) tiles(b.table.rows);
      else if (ctx === 'metrics') metricCards(b.table.rows);
      else if (ctx === 'modes') table(b.table.head, b.table.rows, yesNo);
      else table(b.table.head, b.table.rows);
    }
  };

  // ---------------------------------------------------------------- section opener
  const sectionOpener = (s, n) => {
    accent = ACCENT[s.id] || C.brand;
    running = `${String(n).padStart(2, '0')} · ${s.title}`;
    doc.addPage();
    doc.setFillColor(...accent);
    doc.rect(0, 0, W, 128, 'F');
    doc.setFillColor(...tint(accent, 0.75).map((v) => Math.max(0, v - 30)));
    doc.circle(W - 60, 20, 110, 'F');
    doc.setFillColor(...accent);
    doc.circle(W - 60, 20, 70, 'F');
    font('bold', 46, tint(accent, 0.55));
    txt(String(n).padStart(2, '0'), M, 70);
    font('bold', 24, C.white);
    txt(s.title, M, 104);
    toc.push({ title: s.title, page: doc.getNumberOfPages(), level: 1, num: n });
    y = 160;
  };

  // ---------------------------------------------------------------- page index + page cards
  const pageIndex = (children) => {
    for (const [group, ids] of GROUPS) {
      const items = ids.map((id) => children.find((c) => c.id === id)).filter(Boolean);
      if (!items.length) continue;
      ensure(70);
      font('bold', 8.5, accent);
      txt(group.toUpperCase(), M, y);
      y += 8;
      const cols = 3;
      const gap = 8;
      const w = (CW - gap * (cols - 1)) / cols;
      for (let i = 0; i < items.length; i += cols) {
        const row = items.slice(i, i + cols);
        const h = 52;
        ensure(h + gap);
        row.forEach((c, j) => {
          const x = M + j * (w + gap);
          doc.setFillColor(...tint(accent, 0.07));
          doc.roundedRect(x, y, w, h, 7, 7, 'F');
          font('bold', 9.5, C.ink);
          txt(c.title, x + 10, y + 17);
          font('normal', 7.6, C.text);
          txt(lines(c.summary || firstSentence(c.blocks.find((b) => b.p)?.p), w - 20).slice(0, 2), x + 10, y + 30);
          c._tile = { page: doc.getNumberOfPages(), x, y, w, h };
        });
        y += h + gap;
      }
      y += 8;
    }
  };

  const pageCard = (c, idx) => {
    if (y > 160) ensure(230);
    y += 6;
    const h = 40;
    doc.setFillColor(...tint(accent, 0.09));
    doc.roundedRect(M, y, CW, h, 9, 9, 'F');
    doc.setFillColor(...accent);
    doc.roundedRect(M, y, 5, h, 2.5, 2.5, 'F');
    doc.circle(M + 26, y + h / 2, 11, 'F');
    font('bold', 10, C.white);
    txt(String(idx), M + 26, y + h / 2 + 3.5, { align: 'center' });
    font('bold', 14, C.ink);
    txt(c.title, M + 46, y + h / 2 + 5);
    if (c.path) {
      font('bold', 8, accent);
      const pw = doc.getTextWidth(c.path) + 14;
      doc.setFillColor(...C.white);
      doc.roundedRect(M + CW - pw - 12, y + h / 2 - 8, pw, 16, 8, 8, 'F');
      txt(c.path, M + CW - pw - 5, y + h / 2 + 3);
    }
    toc.push({ title: c.title, page: doc.getNumberOfPages(), level: 2 });
    c._page = doc.getNumberOfPages();
    y += h + 18;
    if (c.summary) {
      font('bold', 10.5, accent);
      for (const ln of lines(c.summary, CW)) {
        txt(ln, M, y);
        y += 15;
      }
      y += 4;
    }
    c.blocks.forEach((b) => block(b, 'page'));
    y += 8;
  };

  // ================================================================ COVER
  doc.setFillColor(...C.dark);
  doc.rect(0, 0, W, H, 'F');
  doc.setFillColor(...C.dark2);
  doc.circle(W - 40, 120, 220, 'F');
  doc.setFillColor(...tint(C.brand, 0.25).map((v, i) => [30, 45, 30][i]));
  doc.circle(W - 40, 120, 140, 'F');
  doc.setFillColor(...C.brand);
  doc.circle(W - 40, 120, 70, 'F');
  doc.rect(0, H - 8, W, 8, 'F');
  font('bold', 12, C.brand);
  txt('SPEEDLAB PRO', M, 110);
  font('bold', 40, C.white);
  txt('Project', M, 170);
  txt('documentation', M, 214);
  font('normal', 13, [200, 212, 216]);
  txt(lines('How SpeedLab Pro works, the technology behind it, and what every page and tab does – explained with examples.', CW - 120), M, 252);

  // cover: mini flow
  const steps = ['Enter URL', 'Scan', 'Analyse', 'Fix & report'];
  const sw = (CW - 30) / 4;
  steps.forEach((s, i) => {
    const x = M + i * (sw + 10);
    doc.setFillColor(...C.dark2);
    doc.roundedRect(x, 360, sw, 62, 10, 10, 'F');
    doc.setFillColor(...C.brand);
    doc.circle(x + 18, 380, 9, 'F');
    font('bold', 9, C.dark);
    txt(String(i + 1), x + 18, 383.5, { align: 'center' });
    font('bold', 10.5, C.white);
    txt(s, x + 12, 408);
  });
  font('normal', 9, [150, 165, 170]);
  txt('Built with', M, 470);
  let cx = M;
  for (const t of ['React', 'Vite', 'Tailwind', 'Node.js', 'Express', 'Supabase', 'Vercel', 'Docker', 'Lighthouse']) {
    font('bold', 8.5, C.brand);
    const w = doc.getTextWidth(t) + 16;
    if (cx + w > W - M) break;
    doc.setDrawColor(...C.brand);
    doc.setLineWidth(0.8);
    doc.roundedRect(cx, 480, w, 18, 9, 9, 'S');
    txt(t, cx + 8, 492.5);
    cx += w + 6;
  }
  font('normal', 9, [150, 165, 170]);
  txt(clean(`Version ${DOCS_VERSION}  ·  ${new Date().toLocaleDateString()}`), M, H - 40);

  // ================================================================ BODY
  let num = 0;
  for (const s of DOCS) {
    num += 1;
    sectionOpener(s, num);
    s.blocks.forEach((b) => block(b, s.id));
    if (s.children?.length) {
      font('bold', 13, C.ink);
      ensure(40);
      txt('All pages at a glance', M, y);
      y += 18;
      pageIndex(s.children);
      s.children.forEach((c, i) => {
        if (i === 0) newPage();
        pageCard(c, i + 1);
      });
      // make index tiles clickable
      for (const c of s.children) if (c._tile && c._page) {
        doc.setPage(c._tile.page);
        doc.link(c._tile.x, c._tile.y, c._tile.w, c._tile.h, { pageNumber: c._page + 1 });
      }
      doc.setPage(doc.getNumberOfPages());
    }
  }

  // ================================================================ CONTENTS (inserted as page 2)
  doc.insertPage(2);
  doc.setPage(2);
  accent = C.brand;
  doc.setFillColor(...C.dark);
  doc.rect(0, 0, W, 110, 'F');
  font('bold', 26, C.white);
  txt('Contents', M, 70);
  y = 150;
  for (const e of toc) {
    const page = e.page + 1; // shifted by the inserted contents page
    if (e.level === 1) {
      const a = ACCENT[DOCS[e.num - 1]?.id] || C.brand;
      y += 6;
      doc.setFillColor(...a);
      doc.roundedRect(M, y - 13, 26, 18, 5, 5, 'F');
      font('bold', 9.5, C.white);
      txt(String(e.num).padStart(2, '0'), M + 13, y - 1, { align: 'center' });
      font('bold', 11.5, C.ink);
      txt(e.title, M + 36, y);
      font('bold', 10.5, a);
      txt(String(page), W - M, y, { align: 'right' });
      doc.link(M, y - 14, CW, 20, { pageNumber: page });
      y += 20;
    } else {
      font('normal', 9.5, C.text);
      txt(e.title, M + 36, y);
      doc.setDrawColor(...C.line);
      doc.setLineDashPattern([1, 2], 0);
      doc.line(M + 40 + doc.getTextWidth(clean(e.title)), y - 2, W - M - 22, y - 2);
      doc.setLineDashPattern([], 0);
      font('normal', 9.5, C.muted);
      txt(String(page), W - M, y, { align: 'right' });
      doc.link(M + 30, y - 11, CW - 30, 15, { pageNumber: page });
      y += 15;
    }
  }

  // ================================================================ FOOTERS
  const pages = doc.getNumberOfPages();
  for (let i = 2; i <= pages; i += 1) {
    doc.setPage(i);
    doc.setDrawColor(...C.line);
    doc.setLineWidth(0.5);
    doc.line(M, H - 36, W - M, H - 36);
    font('bold', 7.5, C.brand.map((v) => Math.max(0, v - 60)));
    txt('SPEEDLAB PRO', M, H - 22);
    font('normal', 7.5, C.muted);
    txt('Project documentation', M + 62, H - 22);
    txt(`${i} / ${pages}`, W - M, H - 22, { align: 'right' });
  }
  return doc;
}
