// Page sections: a tab bar at the top of an analysis page and collapsible cards below it.
// Every section starts closed; clicking a tab (or a stat card / "#id" link / jumpTo(id))
// opens that section and scrolls to it. Clicking a card header opens or closes it.
//
//   <SectionsProvider sections={[{ id: 'css-unused', label: 'Unused CSS' }, …]}>
//     <SectionNav />
//     <Section id="css-unused"><UnusedFilesCard id="css-unused" … /></Section>
//     <Section id="css-recs" title="Recommendations">…not a card…</Section>
//   </SectionsProvider>

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ChevronsDownUp, ChevronsUpDown } from 'lucide-react';
import { Card, CardHeader, FoldContext, cx } from './ui.jsx';

const SectionsContext = createContext(null);
export const OPEN_EVENT = 'speedlab:open-section';

export function SectionsProvider({ sections, children }) {
  const [open, setOpen] = useState(() => new Set());
  const ids = useMemo(() => sections.map((s) => s.id), [sections]);
  const toggle = useCallback((id) => setOpen((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  }), []);
  const openOne = useCallback((id) => setOpen((prev) => (prev.has(id) ? prev : new Set(prev).add(id))), []);

  // jumpTo('some-id') → open the section that has this id or contains the element.
  useEffect(() => {
    const onOpen = (e) => {
      const target = e.detail?.id;
      if (!target) return;
      let id = ids.includes(target) ? target : null;
      if (!id) id = document.getElementById(target)?.closest('[data-section]')?.getAttribute('data-section') || null;
      if (id && ids.includes(id)) openOne(id);
    };
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, [ids, openOne]);

  const value = useMemo(() => ({ sections, open, toggle, openOne, setOpen }), [sections, open, toggle, openOne]);
  return <SectionsContext.Provider value={value}>{children}</SectionsContext.Provider>;
}

/** Scroll to a section after it has rendered open. */
function scrollToSection(id) {
  setTimeout(() => {
    const el = document.getElementById(`sec-${id}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, 60);
}

export function SectionNav({ className }) {
  const ctx = useContext(SectionsContext);
  if (!ctx) return null;
  const { sections, open, openOne, setOpen } = ctx;
  const allOpen = sections.every((s) => open.has(s.id));
  return (
    <nav className={cx('sticky top-16 z-20 -mx-1 flex items-center gap-2 rounded-2xl border border-slate-200/70 bg-white/90 p-1.5 backdrop-blur dark:border-white/[0.06] dark:bg-[#0b1214]/90', className)} aria-label="Page sections">
      <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto" role="tablist">
        {sections.map((s) => (
          <button
            key={s.id}
            type="button"
            role="tab"
            aria-selected={open.has(s.id)}
            onClick={() => {
              openOne(s.id);
              scrollToSection(s.id);
            }}
            className={cx(
              'shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition',
              open.has(s.id) ? 'bg-brand-300 text-[#04090a] shadow-sm' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-slate-200',
            )}
          >
            {s.label}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={() => setOpen(allOpen ? new Set() : new Set(sections.map((s) => s.id)))}
        className="flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-white/[0.06]"
        title={allOpen ? 'Close all sections' : 'Open all sections'}
      >
        {allOpen ? <ChevronsDownUp size={14} /> : <ChevronsUpDown size={14} />}
        <span className="hidden sm:inline">{allOpen ? 'Close all' : 'Open all'}</span>
      </button>
    </nav>
  );
}

/**
 * One collapsible section. Cards inside get the open/close button in their header.
 * Give `title` (and optional `icon`, `subtitle`) when the content is not a card itself –
 * it is then wrapped in a card with that header.
 */
export function Section({ id, title, icon, subtitle, children, className }) {
  const ctx = useContext(SectionsContext);
  const isOpen = ctx ? ctx.open.has(id) : true;
  const fold = useMemo(() => (ctx ? { open: isOpen, toggle: () => ctx.toggle(id) } : null), [ctx, isOpen, id]);
  return (
    <div data-section={id} id={`sec-${id}`} className={cx('min-w-0 scroll-mt-32', className)}>
      <FoldContext.Provider value={fold}>
        {title ? (
          <Card>
            <CardHeader title={title} icon={icon} subtitle={subtitle} />
            <div className="space-y-3 p-5">{children}</div>
          </Card>
        ) : (
          children
        )}
      </FoldContext.Provider>
    </div>
  );
}
