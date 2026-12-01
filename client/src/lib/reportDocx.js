// Word (.docx) version of the report – same plain-language content as the PDF, editable.
import { buildReportModel, buildCombinedModel } from './reportModel.js';

const HEX = { good: '0CAA5A', 'needs-improvement': 'E68C00', poor: 'E13C32', unavailable: '94A3B8' };
const BG = { good: 'DCFCE7', 'needs-improvement': 'FEF3C7', poor: 'FEE2E2', unavailable: 'F1F5F9' };
const PRIO = { critical: 'E13C32', high: 'EA580C', medium: 'E68C00', low: '0284C7' };
const DARK = '0B1214';
const BRAND = 'A6D414';

export async function generateDocxReport({ report, reports, compare = null }) {
  const d = await import('docx');
  const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, ShadingType, AlignmentType, HeadingLevel, BorderStyle, Footer, PageNumber } = d;
  const m = reports?.length > 1 ? buildCombinedModel(reports) : buildReportModel(report || reports[0], compare);
  const both = !!m.combined;
  const devCol = (r) => (both ? [r.deviceText || ''] : []);
  const devHead = both ? ['Device'] : [];

  const run = (t, o = {}) => new TextRun({ text: String(t ?? ''), font: 'Calibri', ...o });
  const p = (children, o = {}) => new Paragraph({ children: Array.isArray(children) ? children : [run(children)], spacing: { after: 120 }, ...o });
  const h = (t, sub) => [
    new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { before: 360, after: 80 }, border: { left: { style: BorderStyle.SINGLE, size: 24, color: BRAND, space: 8 } }, children: [run(t, { bold: true, size: 32, color: '0F172A' })] }),
    ...(sub ? [p([run(sub, { color: '64748B', size: 19 })])] : []),
  ];
  const cell = (content, o = {}) =>
    new TableCell({
      children: [new Paragraph({ children: Array.isArray(content) ? content : [run(content, { size: o.size || 18, bold: o.bold, color: o.color })], alignment: o.align })],
      shading: o.fill ? { type: ShadingType.CLEAR, color: 'auto', fill: o.fill } : undefined,
      margins: { top: 80, bottom: 80, left: 100, right: 100 },
      width: o.width ? { size: o.width, type: WidthType.PERCENTAGE } : undefined,
      columnSpan: o.span,
    });
  const table = (head, rows, widths) =>
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({ tableHeader: true, children: head.map((t, i) => cell(t, { bold: true, color: 'FFFFFF', fill: DARK, width: widths?.[i] })) }),
        ...rows.map((r, ri) => new TableRow({ children: r.map((c, i) => (c && typeof c === 'object' && !Array.isArray(c) ? cell(c.text, { ...c, fill: c.fill || (ri % 2 ? 'F8FAFC' : undefined), width: widths?.[i] }) : cell(c ?? '', { fill: ri % 2 ? 'F8FAFC' : undefined, width: widths?.[i] }))) })),
      ],
    });
  const gap = () => p('');

  const body = [];

  // ---- Cover block (dark banner as a one-cell table)
  body.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({
          children: [
            new TableCell({
              shading: { type: ShadingType.CLEAR, color: 'auto', fill: DARK },
              margins: { top: 300, bottom: 300, left: 300, right: 300 },
              children: [
                p([run('SPEEDLAB PRO  ·  WEBSITE SPEED REPORT', { bold: true, color: BRAND, size: 18 })]),
                p([run(m.host, { bold: true, color: 'FFFFFF', size: 48 })]),
                p([run(`Scanned ${m.date}  ·  ${m.device}  ·  ${m.platform}`, { color: 'B4C3C8', size: 18 })]),
                ...(both ? m.devices : [{ device: null, performance: m.performance, verdict: m.verdict }]).map((dv) =>
                  p([
                    run(`  ${dv.device ? `${dv.device} performance ` : 'Performance '}`, { color: 'B4C3C8', size: 22 }),
                    run(`${dv.performance.value ?? '—'}/100`, { bold: true, color: 'FFFFFF', size: 44 }),
                    run(`   ${dv.verdict.label.toUpperCase()}   `, { bold: true, color: 'FFFFFF', size: 20, shading: { type: ShadingType.CLEAR, color: 'auto', fill: HEX[dv.performance.rating] } }),
                  ]),
                ),
                p([run(m.verdict.text, { color: 'DCE4E6', size: 20 })]),
              ],
            }),
          ],
        }),
      ],
    }),
    gap(),
  );

  body.push(
    both
      ? table(
          ['Device', ...m.scores.map((s) => s.label)],
          m.devices.map((dv, di) => [{ text: dv.device, bold: true }, ...m.scores.map((s) => ({ text: s.byDevice[di].value ?? '—', bold: true, size: 32, color: HEX[s.byDevice[di].rating], fill: BG[s.byDevice[di].rating], align: AlignmentType.CENTER }))]),
        )
      : table(
          m.scores.map((s) => s.label),
          [m.scores.map((s) => ({ text: s.value ?? '—', bold: true, size: 36, color: HEX[s.rating], fill: BG[s.rating], align: AlignmentType.CENTER }))],
        ),
    p([run('Issues found: ', { bold: true, size: 19 }), ...m.issueCounts.flatMap((c) => [run(`${c.count} ${c.text}`, { bold: true, size: 19, color: c.count ? PRIO[c.priority] : '94A3B8' }), run('   ', { size: 19 })])], { spacing: { before: 160 } }),
  );

  // ---- Metrics
  body.push(...h('Speed at a glance', 'Lab measurements from this scan. Green = good, orange = needs work, red = poor.'));
  if (both) {
    body.push(
      table(
        ['Metric', ...m.devices.map((dv) => dv.device), 'What it means', 'Target'],
        m.metrics.map((mt) => [
          { text: `${mt.short} – ${mt.name}`, bold: true },
          ...mt.byDevice.map((dv) => ({ text: `${dv.value}  ${dv.ratingText}`, bold: true, color: HEX[dv.rating], fill: BG[dv.rating] })),
          mt.meaning,
          mt.target,
        ]),
        [22, 15, 15, 33, 15],
      ),
    );
  } else body.push(
    table(
      ['Metric', 'Result', 'Status', 'What it means', 'Target'],
      m.metrics.map((mt) => [
        { text: `${mt.short} – ${mt.name}`, bold: true },
        { text: mt.value, bold: true, size: 22, color: HEX[mt.rating] },
        { text: mt.ratingText, bold: true, color: HEX[mt.rating], fill: BG[mt.rating] },
        mt.meaning + (mt.field ? ` Real visitors: ${mt.field}.` : ''),
        mt.target,
      ]),
      [22, 12, 13, 38, 15],
    ),
  );

  if (m.wins.length) {
    body.push(...h("What's already good"));
    for (const w of m.wins) body.push(p([run('✔  ', { color: HEX.good, bold: true }), run(w, { size: 20 })]));
  }

  if (m.topFixes.length) {
    body.push(...h('What to fix first', 'The most important problems, in order.'));
    m.topFixes.forEach((f, i) => {
      body.push(
        p([run(`${i + 1}. ${f.title}  `, { bold: true, size: 24, color: '0F172A' }), run(` ${f.priorityText} `, { bold: true, size: 16, color: 'FFFFFF', shading: { type: ShadingType.CLEAR, color: 'auto', fill: PRIO[f.priority] || '94A3B8' } })], { spacing: { before: 200, after: 60 } }),
        p([run(`${f.category}${f.metrics ? ` · affects ${f.metrics}` : ''}${both ? ` · ${f.deviceText}` : ''}`, { color: '64748B', size: 17 })], { spacing: { after: 60 } }),
        p([run('Why it matters: ', { bold: true, size: 19 }), run(f.why, { size: 19 })], { spacing: { after: 60 } }),
        p([run('How to fix: ', { bold: true, size: 19, color: HEX.good }), run(f.fix, { size: 19 })], { spacing: { after: 60 } }),
        ...(f.saving ? [p([run(`Expected saving: ${f.saving}${f.savingSource && f.savingSource !== 'measured' ? ' (estimate)' : ''}`, { bold: true, size: 19, color: HEX.good })])] : []),
      );
    });
  }

  for (const lc of m.lcps || [{ device: null, ...m.lcp }]) {
    if (!lc.phases.length) continue;
    body.push(...h(`Why the main content takes this long (LCP${lc.device ? ` – ${lc.device}` : ''})`, lc.element ? `Main element: ${lc.element}${lc.image ? ` · Image: ${lc.image}` : ''}` : null));
    body.push(table(['Phase', 'Time', 'Share'], lc.phases.map((ph) => [ph.label, ph.text, ph.percent != null ? `${ph.percent}%` : '—'])));
    if (lc.biggest) body.push(p([run(`Biggest phase: ${lc.biggest}`, { size: 18, color: '64748B' })], { spacing: { before: 100 } }));
  }

  if (m.images.length) {
    body.push(...h('Images to optimize', `Together these can save about ${Math.round(m.imageSaving / 1024)} KB.`));
    body.push(table([...devHead, 'Image', 'Now', 'After', 'Saves', 'What to do'], m.images.map((i) => [...devCol(i), i.file, i.current, i.target, { text: i.saving, bold: true, color: HEX.good }, i.todo]), both ? undefined : [26, 10, 10, 14, 40]));
  }
  if (m.renderBlocking.length) {
    body.push(...h('Files that block the first paint'));
    body.push(table([...devHead, 'Type', 'File', 'Added by', 'Delay', 'Fix'], m.renderBlocking.map((r) => [...devCol(r), r.type, r.file, r.owner, { text: r.delay, bold: true, color: HEX.poor }, r.fix])));
  }
  if (m.unusedCss.length || m.unusedJs.length) {
    body.push(...h('Code that is downloaded but not used'));
    body.push(table([...devHead, 'Type', 'File', 'Added by', 'Size', 'Unused'], [...m.unusedCss.map((r) => [...devCol(r), 'CSS', r.file, r.owner, r.size, { text: r.unused, bold: true, color: HEX.poor }]), ...m.unusedJs.map((r) => [...devCol(r), 'JS', r.file, r.owner, r.size, { text: r.unused, bold: true, color: HEX.poor }])]));
  }
  if (m.thirdParties.length) {
    body.push(...h('Third-party services'));
    body.push(table(['Service', 'Type', 'Download', 'CPU time', 'Advice'], m.thirdParties.map((t) => [t.name, t.category, t.size, t.cpu, t.advice])));
  }
  if (m.allIssues.length) {
    body.push(...h('All issues', `${m.allIssues.length} issues, most important first.`));
    body.push(table(['#', 'Priority', 'Issue', 'How to fix', 'Saving'], m.allIssues.map((i, n) => [String(n + 1), { text: i.priorityText, bold: true, color: PRIO[i.priority] }, `${i.title} (${i.category}${both ? ` · ${i.deviceText}` : ''})`, i.fix, i.saving || '—']), [5, 11, 30, 40, 14]));
  }
  if (m.compare) {
    body.push(...h('Before and after', `Before: ${m.compare.before} · After: ${m.compare.after}`));
    const ch = (s) => ({ text: s.change, bold: true, color: s.better === null ? '334155' : s.better ? HEX.good : HEX.poor });
    body.push(table(['Score', 'Before', 'After', 'Change'], m.compare.scores.map((s) => [s.name, String(s.before), String(s.after), ch(s)])), gap());
    body.push(table(['Metric', 'Before', 'After', 'Change'], m.compare.metrics.map((s) => [s.name, s.before, s.after, ch(s)])));
  }
  body.push(...h('What these terms mean'));
  body.push(table(['Term', 'Meaning'], m.glossary.map((g) => [{ text: g.term, bold: true }, g.text]), [35, 65]));
  body.push(p([run(`Data: ${m.sources}. Savings marked as estimates are projections, not guarantees.`, { size: 16, color: '64748B' })], { spacing: { before: 200 } }));

  const docx = new Document({
    creator: 'SpeedLab Pro',
    title: `Website speed report – ${m.host}`,
    styles: { default: { document: { run: { font: 'Calibri', size: 20, color: '334155' } } } },
    sections: [
      {
        properties: { page: { margin: { top: 900, bottom: 900, left: 900, right: 900 } } },
        footers: {
          default: new Footer({
            children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [run(`SpeedLab Pro · ${m.host} · ${m.device} · ${m.dateShort}   ·   Page `, { size: 16, color: '94A3B8' }), new TextRun({ children: [PageNumber.CURRENT], size: 16, color: '94A3B8', font: 'Calibri' })] })],
          }),
        },
        children: body,
      },
    ],
  });
  return Packer.toBlob(docx);
}
