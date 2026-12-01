// Excel (.xlsx) version of the report: one sheet per topic, coloured status cells, filters, and
// a "Status / Owner / Notes" tracking area on the issues sheet so a team can work through fixes.
import { buildReportModel, buildCombinedModel } from './reportModel.js';

const ARGB = { good: 'FF0CAA5A', 'needs-improvement': 'FFE68C00', poor: 'FFE13C32', unavailable: 'FF94A3B8' };
const FILL = { good: 'FFDCFCE7', 'needs-improvement': 'FFFEF3C7', poor: 'FFFEE2E2', unavailable: 'FFF1F5F9' };
const PRIO = { critical: 'FFE13C32', high: 'FFEA580C', medium: 'FFE68C00', low: 'FF0284C7' };
const DARK = 'FF0B1214';
const BRAND = 'FFA6D414';

export async function generateExcelReport({ report, reports, compare = null }) {
  const { default: ExcelJS } = await import('exceljs');
  const m = reports?.length > 1 ? buildCombinedModel(reports) : buildReportModel(report || reports[0], compare);
  const both = !!m.combined;
  const devCols = both ? [{ header: 'Device', key: 'deviceText', width: 16 }] : [];
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SpeedLab Pro';
  wb.created = new Date();

  const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
  const sheetTable = (name, cols, rows, { tab, title, subtitle, color } = {}) => {
    const ws = wb.addWorksheet(name, { properties: { tabColor: { argb: tab || BRAND } }, views: [{ state: 'frozen', ySplit: title ? 3 : 1 }] });
    let start = 1;
    if (title) {
      ws.mergeCells(1, 1, 1, cols.length);
      const t = ws.getCell(1, 1);
      t.value = title;
      t.font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
      t.fill = fill(DARK);
      t.alignment = { vertical: 'middle', indent: 1 };
      ws.getRow(1).height = 26;
      ws.mergeCells(2, 1, 2, cols.length);
      ws.getCell(2, 1).value = subtitle || '';
      ws.getCell(2, 1).font = { italic: true, color: { argb: 'FF64748B' } };
      start = 3;
    }
    const head = ws.getRow(start);
    cols.forEach((c, i) => {
      const cell = head.getCell(i + 1);
      cell.value = c.header;
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = fill('FF1E293B');
      cell.alignment = { vertical: 'middle', wrapText: true };
      ws.getColumn(i + 1).width = c.width || 18;
    });
    head.height = 20;
    rows.forEach((r, ri) => {
      const row = ws.getRow(start + 1 + ri);
      cols.forEach((c, i) => {
        const cell = row.getCell(i + 1);
        cell.value = r[c.key] ?? '';
        cell.alignment = { vertical: 'top', wrapText: true };
        if (ri % 2) cell.fill = fill('FFF8FAFC');
        if (color) color(cell, c.key, r);
      });
    });
    if (rows.length) ws.autoFilter = { from: { row: start, column: 1 }, to: { row: start + rows.length, column: cols.length } };
    return ws;
  };
  const rate = (cell, rating) => {
    cell.font = { bold: true, color: { argb: ARGB[rating] || ARGB.unavailable } };
    cell.fill = fill(FILL[rating] || FILL.unavailable);
  };

  // ---- Summary
  const ws = wb.addWorksheet('Summary', { properties: { tabColor: { argb: BRAND } } });
  ws.columns = [{ width: 26 }, { width: 18 }, { width: 18 }, { width: 18 }, { width: 18 }];
  ws.mergeCells('A1:E1');
  ws.getCell('A1').value = `Website Speed Report – ${m.host}`;
  ws.getCell('A1').font = { bold: true, size: 18, color: { argb: 'FFFFFFFF' } };
  ws.getCell('A1').fill = fill(DARK);
  ws.getRow(1).height = 34;
  ws.getCell('A1').alignment = { vertical: 'middle', indent: 1 };
  const info = [['URL', m.url], ['Scanned', m.date], ['Device', m.device], ['Platform', m.platform], ['Data', m.sources]];
  info.forEach(([k, v], i) => {
    ws.getCell(`A${i + 2}`).value = k;
    ws.getCell(`A${i + 2}`).font = { bold: true, color: { argb: 'FF64748B' } };
    ws.mergeCells(`B${i + 2}:E${i + 2}`);
    ws.getCell(`B${i + 2}`).value = v;
  });
  let r = info.length + 3;
  ws.getCell(`A${r}`).value = 'Verdict';
  ws.getCell(`A${r}`).font = { bold: true };
  ws.getCell(`B${r}`).value = both ? m.devices.map((dv) => `${dv.device}: ${dv.verdict.label}`).join(' · ') : m.verdict.label;
  rate(ws.getCell(`B${r}`), m.performance.rating);
  ws.mergeCells(`C${r}:E${r}`);
  ws.getCell(`C${r}`).value = m.verdict.text;
  ws.getCell(`C${r}`).alignment = { wrapText: true, vertical: 'top' };
  ws.getRow(r).height = 48;
  r += 2;
  const scoreRows = both ? m.devices.map((dv, di) => ({ label: dv.device, get: (s) => s.byDevice[di] })) : [{ label: null, get: (s) => s }];
  const off = both ? 1 : 0;
  if (both) ws.getColumn(6).width = 18;
  m.scores.forEach((s, i) => {
    const c1 = ws.getCell(r, i + 1 + off);
    c1.value = s.label;
    c1.font = { bold: true, color: { argb: 'FF64748B' } };
    c1.alignment = { horizontal: 'center' };
  });
  scoreRows.forEach((row, ri) => {
    if (row.label) {
      ws.getCell(r + 1 + ri, 1).value = row.label;
      ws.getCell(r + 1 + ri, 1).font = { bold: true };
    }
    m.scores.forEach((s, i) => {
      const v = row.get(s);
      const c2 = ws.getCell(r + 1 + ri, i + 1 + off);
      c2.value = v.value ?? '—';
      rate(c2, v.rating);
      c2.font = { ...c2.font, size: 22 };
      c2.alignment = { horizontal: 'center', vertical: 'middle' };
    });
    ws.getRow(r + 1 + ri).height = 36;
  });
  r += 2 + scoreRows.length;
  ws.getCell(`A${r}`).value = 'Issues found';
  ws.getCell(`A${r}`).font = { bold: true };
  m.issueCounts.forEach((c, i) => {
    const cell = ws.getCell(r, i + 2);
    cell.value = `${c.count} ${c.text}`;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = fill(c.count ? PRIO[c.priority] : 'FF94A3B8');
    cell.alignment = { horizontal: 'center' };
  });
  r += 2;
  if (m.wins.length) {
    ws.getCell(`A${r}`).value = "What's already good";
    ws.getCell(`A${r}`).font = { bold: true, color: { argb: ARGB.good } };
    for (const w of m.wins) {
      r += 1;
      ws.mergeCells(`A${r}:E${r}`);
      ws.getCell(`A${r}`).value = `✔ ${w}`;
    }
  }

  // ---- Metrics
  if (both) {
    sheetTable(
      'Speed metrics',
      [
        { header: 'Metric', key: 'metric', width: 30 },
        ...m.devices.flatMap((dv, di) => [
          { header: `${dv.device} result`, key: `v${di}`, width: 14 },
          { header: `${dv.device} status`, key: `s${di}`, width: 14 },
        ]),
        { header: 'What it means', key: 'meaning', width: 55 },
        { header: 'Target', key: 'target', width: 20 },
      ],
      m.metrics.map((mt) => ({ ...mt, metric: `${mt.short} – ${mt.name}`, ...Object.fromEntries(mt.byDevice.flatMap((dv, di) => [[`v${di}`, dv.value], [`s${di}`, dv.ratingText], [`r${di}`, dv.rating]])) })),
      {
        title: 'Speed metrics – Mobile vs Desktop',
        subtitle: 'Green = good, orange = needs work, red = poor.',
        color: (cell, key, row) => {
          const mm = /^[vs](\d)$/.exec(key);
          if (mm) rate(cell, row[`r${mm[1]}`]);
        },
      },
    );
  } else sheetTable(
    'Speed metrics',
    [
      { header: 'Metric', key: 'metric', width: 30 },
      { header: 'Result', key: 'value', width: 12 },
      { header: 'Status', key: 'ratingText', width: 14 },
      { header: 'What it means', key: 'meaning', width: 55 },
      { header: 'Target', key: 'target', width: 20 },
      { header: 'Real visitors (p75)', key: 'field', width: 18 },
    ],
    m.metrics.map((mt) => ({ ...mt, metric: `${mt.short} – ${mt.name}`, field: mt.field || 'Not available' })),
    {
      title: 'Speed metrics',
      subtitle: 'Green = good, orange = needs work, red = poor.',
      color: (cell, key, row) => {
        if (key === 'ratingText' || key === 'value') rate(cell, row.rating);
      },
    },
  );

  // ---- Fix list (with tracking columns)
  const fixWs = sheetTable(
    'Fix list',
    [
      { header: '#', key: 'n', width: 5 },
      { header: 'Priority', key: 'priorityText', width: 11 },
      { header: 'Area', key: 'category', width: 18 },
      ...devCols,
      { header: 'Issue', key: 'title', width: 42 },
      { header: 'Why it matters', key: 'why', width: 48 },
      { header: 'How to fix', key: 'fix', width: 55 },
      { header: 'Expected saving', key: 'saving', width: 20 },
      { header: 'Affects', key: 'metrics', width: 14 },
      { header: 'Status', key: 'status', width: 13 },
      { header: 'Owner', key: 'owner', width: 14 },
      { header: 'Notes', key: 'notes', width: 30 },
    ],
    m.allIssues.map((i, n) => ({ ...i, n: n + 1, status: 'Open', owner: '', notes: '' })),
    {
      title: 'Fix list – most important first',
      subtitle: 'Use the Status / Owner / Notes columns to track progress with your team.',
      tab: 'FFE13C32',
      color: (cell, key, row) => {
        if (key === 'priorityText') {
          cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
          cell.fill = fill(PRIO[row.priority] || 'FF94A3B8');
          cell.alignment = { horizontal: 'center', vertical: 'top' };
        }
        if (key === 'saving' && row.saving) cell.font = { bold: true, color: { argb: ARGB.good } };
        if (key === 'title') cell.font = { bold: true };
      },
    },
  );
  for (let i = 0; i < m.allIssues.length; i += 1) {
    fixWs.getCell(4 + i, both ? 10 : 9).dataValidation = { type: 'list', allowBlank: true, formulae: ['"Open,In progress,Done,Won\'t fix"'] };
  }

  if (m.images.length) {
    sheetTable(
      'Images',
      [
        ...devCols,
        { header: 'Image', key: 'file', width: 40 },
        { header: 'Now', key: 'current', width: 12 },
        { header: 'After', key: 'target', width: 12 },
        { header: 'Saves', key: 'saving', width: 16 },
        { header: 'What to do', key: 'todo', width: 60 },
        { header: 'URL', key: 'url', width: 60 },
      ],
      m.images,
      { title: 'Images to optimize', subtitle: `Together these can save about ${Math.round(m.imageSaving / 1024)} KB.`, tab: 'FF0EA5E9', color: (cell, key) => key === 'saving' && (cell.font = { bold: true, color: { argb: ARGB.good } }) },
    );
  }
  if (m.renderBlocking.length || m.unusedCss.length || m.unusedJs.length) {
    sheetTable(
      'CSS & JavaScript',
      [
        ...devCols,
        { header: 'Problem', key: 'problem', width: 22 },
        { header: 'Type', key: 'type', width: 8 },
        { header: 'File', key: 'file', width: 34 },
        { header: 'Added by', key: 'owner', width: 26 },
        { header: 'Size', key: 'size', width: 12 },
        { header: 'Unused / delay', key: 'amount', width: 18 },
        { header: 'Fix', key: 'fix', width: 44 },
        { header: 'URL', key: 'url', width: 60 },
      ],
      [
        ...m.renderBlocking.map((x) => ({ ...x, problem: 'Blocks first paint', amount: x.delay })),
        ...m.unusedCss.map((x) => ({ ...x, problem: 'Unused code', type: 'CSS', amount: x.unused, fix: 'Load only on pages that need it / remove unused rules' })),
        ...m.unusedJs.map((x) => ({ ...x, problem: 'Unused code', type: 'JS', amount: x.unused, fix: 'Delay until interaction / load only where needed' })),
      ],
      { title: 'CSS & JavaScript', subtitle: 'Render-blocking files and code that is downloaded but not used.', tab: 'FFF59E0B', color: (cell, key) => key === 'amount' && (cell.font = { bold: true, color: { argb: ARGB.poor } }) },
    );
  }
  if (m.thirdParties.length) {
    sheetTable(
      'Third parties',
      [
        { header: 'Service', key: 'name', width: 28 },
        { header: 'Type', key: 'category', width: 18 },
        { header: 'Download', key: 'size', width: 12 },
        { header: 'CPU time', key: 'cpu', width: 12 },
        { header: 'Advice', key: 'advice', width: 70 },
      ],
      m.thirdParties,
      { title: 'Third-party services', tab: 'FF8B5CF6' },
    );
  }
  if (m.compare) {
    sheetTable(
      'Before vs after',
      [
        { header: 'Item', key: 'name', width: 20 },
        { header: 'Before', key: 'before', width: 14 },
        { header: 'After', key: 'after', width: 14 },
        { header: 'Change', key: 'change', width: 14 },
      ],
      [...m.compare.scores, ...m.compare.metrics],
      {
        title: 'Before and after',
        subtitle: `Before: ${m.compare.before} · After: ${m.compare.after}`,
        tab: 'FF14B8A6',
        color: (cell, key, row) => key === 'change' && row.better !== null && (cell.font = { bold: true, color: { argb: row.better ? ARGB.good : ARGB.poor } }),
      },
    );
  }
  sheetTable('Glossary', [{ header: 'Term', key: 'term', width: 34 }, { header: 'What it means', key: 'text', width: 70 }], m.glossary, { title: 'What these terms mean', tab: 'FF64748B' });

  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
