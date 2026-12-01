// PDF version of the in-app documentation (Settings → Documentation → Download PDF).
import { DOCS, DOCS_VERSION, docsOutline } from './docsContent.js';

const C = { ink: [15, 23, 42], text: [51, 65, 85], muted: [100, 116, 139], line: [226, 232, 240], soft: [248, 250, 252], dark: [11, 18, 20], brand: [166, 212, 20], brandSoft: [244, 251, 222], info: [224, 242, 254], infoText: [12, 74, 110] };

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

export async function generateDocsPdf() {
  const [{ jsPDF }, autoTableMod] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const autoTable = [autoTableMod?.default, autoTableMod?.autoTable, autoTableMod?.default?.default, autoTableMod?.default?.autoTable].find((f) => typeof f === 'function');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 46;
  const CW = W - 2 * M;
  let y = 0;

  const font = (style = 'normal', size = 10, color = C.text) => {
    doc.setFont('helvetica', style);
    doc.setFontSize(size);
    doc.setTextColor(...color);
  };
  const lines = (t, w = CW) => doc.splitTextToSize(clean(t), w);
  const ensure = (h) => {
    if (y + h > H - 50) {
      doc.addPage();
      y = M;
    }
  };
  const para = (t, size = 10, color = C.text, indent = 0) => {
    font('normal', size, color);
    const l = lines(t, CW - indent);
    for (const ln of l) {
      ensure(size + 4);
      doc.text(ln, M + indent, y);
      y += size + 4;
    }
    y += 4;
  };
  const box = (t, fill, color, label) => {
    font('normal', 9.5, color);
    const l = lines(`${label}${t}`, CW - 24);
    const h = l.length * 13 + 14;
    ensure(h + 6);
    doc.setFillColor(...fill);
    doc.roundedRect(M, y - 10, CW, h, 6, 6, 'F');
    doc.text(l, M + 12, y + 4);
    y += h + 6;
  };
  const tbl = (head, rows) => {
    autoTable(doc, {
      startY: y,
      head: [clean(head)],
      body: rows.map((r) => clean(r)),
      margin: { left: M, right: M, top: M, bottom: 50 },
      theme: 'plain',
      styles: { fontSize: 8.5, cellPadding: 5, overflow: 'linebreak', textColor: C.text, lineColor: C.line, lineWidth: { bottom: 0.5 } },
      headStyles: { fillColor: C.dark, textColor: 255, fontStyle: 'bold' },
      columnStyles: { 0: { fontStyle: 'bold', textColor: C.ink } },
      alternateRowStyles: { fillColor: C.soft },
    });
    y = doc.lastAutoTable.finalY + 14;
  };
  const block = (b) => {
    if (b.p) para(b.p);
    else if (b.list) {
      for (const item of b.list) {
        font('normal', 10, C.text);
        const l = lines(item, CW - 14);
        ensure(l.length * 14);
        doc.setFillColor(...C.brand);
        doc.circle(M + 4, y - 3.5, 2.2, 'F');
        doc.text(l, M + 14, y);
        y += l.length * 14;
      }
      y += 6;
    } else if (b.example) box(b.example, C.brandSoft, C.ink, '');
    else if (b.note) box(b.note, C.info, C.infoText, 'Note: ');
    else if (b.flow) tbl(['Step', 'What happens'], b.flow);
    else if (b.table) tbl(b.table.head, b.table.rows);
  };
  const heading = (t, level) => {
    ensure(level === 1 ? 60 : 44);
    y += level === 1 ? 14 : 8;
    if (level === 1) {
      doc.setFillColor(...C.brand);
      doc.roundedRect(M, y - 14, 4, 20, 2, 2, 'F');
      font('bold', 16, C.ink);
      doc.text(clean(t), M + 12, y);
      y += 20;
    } else {
      font('bold', 12, C.ink);
      doc.text(clean(t), M, y);
      y += 16;
    }
  };

  // ---- Cover
  doc.setFillColor(...C.dark);
  doc.rect(0, 0, W, H * 0.42, 'F');
  doc.setFillColor(...C.brand);
  doc.rect(0, H * 0.42, W, 5, 'F');
  font('bold', 12, C.brand);
  doc.text('SPEEDLAB PRO', M, 90);
  font('bold', 34, [255, 255, 255]);
  doc.text('Project documentation', M, 140);
  font('normal', 12, [200, 210, 214]);
  doc.text(lines('What SpeedLab Pro is, how it works, the technology behind it, and what every page and tab does – with examples.', CW - 40), M, 172);
  font('normal', 10, [150, 165, 170]);
  doc.text(clean(`Version ${DOCS_VERSION}  ·  ${new Date().toLocaleDateString()}`), M, H * 0.42 - 30);

  y = H * 0.42 + 50;
  font('bold', 13, C.ink);
  doc.text('Contents', M, y);
  y += 20;
  let n = 0;
  for (const o of docsOutline()) {
    if (o.level === 1) n += 1;
    font(o.level === 1 ? 'bold' : 'normal', o.level === 1 ? 10.5 : 9.5, o.level === 1 ? C.ink : C.muted);
    ensure(15);
    doc.text(clean(o.level === 1 ? `${n}.  ${o.title}` : o.title), M + (o.level === 1 ? 0 : 22), y);
    y += o.level === 1 ? 16 : 13;
  }

  // ---- Body
  doc.addPage();
  y = M;
  for (const s of DOCS) {
    heading(s.title, 1);
    s.blocks.forEach(block);
    for (const c of s.children || []) {
      heading(`${c.title}${c.path ? `   (${c.path})` : ''}`, 2);
      c.blocks.forEach(block);
    }
  }

  const pages = doc.getNumberOfPages();
  for (let i = 2; i <= pages; i += 1) {
    doc.setPage(i);
    doc.setDrawColor(...C.line);
    doc.setLineWidth(0.5);
    doc.line(M, H - 34, W - M, H - 34);
    font('normal', 8, C.muted);
    doc.text('SpeedLab Pro  ·  Project documentation', M, H - 20);
    doc.text(`Page ${i} of ${pages}`, W - M, H - 20, { align: 'right' });
  }
  return doc;
}
