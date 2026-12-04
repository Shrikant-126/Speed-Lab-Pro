// Website projects: create, list and delete projects (a project = one website / client).
// Used on the Projects page and at the top of Scan History.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FolderPlus, Trash2, ScanSearch, History as HistoryIcon } from 'lucide-react';
import { api } from '../lib/api.js';
import { Card, CardHeader, Button, ErrorState, Skeleton } from './ui.jsx';

const hostOf = (u) => {
  try {
    return new URL(/^https?:\/\//i.test(u) ? u : `https://${u}`).host;
  } catch {
    return u;
  }
};

export default function ProjectsManager({ projects, reload, compact = false, onSelect = null, activeId = '' }) {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const create = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const u = url.trim();
      await api('/projects', { method: 'POST', body: { name: name.trim() || hostOf(u), url: /^https?:\/\//i.test(u) ? u : `https://${u}` } });
      setName('');
      setUrl('');
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async (id) => {
    if (!window.confirm('Delete this project? Its scans are kept but unassigned.')) return;
    try {
      await api(`/projects/${id}`, { method: 'DELETE' });
      reload();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <Card>
      <CardHeader icon={FolderPlus} title="Website projects" subtitle="One project per website or client – scans are saved inside it" />
      <div className="space-y-4 p-5">
        <form onSubmit={create} className="flex flex-wrap gap-2">
          <input className="input min-w-[200px] flex-[2]" placeholder="https://example.com" value={url} onChange={(e) => setUrl(e.target.value)} required />
          <input className="input min-w-[160px] flex-1" placeholder="Project name (optional)" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
          <Button type="submit" icon={FolderPlus} loading={busy}>Add project</Button>
        </form>
        {error && <ErrorState message={error} />}
        {projects === null ? (
          <Skeleton className="h-10" />
        ) : projects.length ? (
          <ul className={compact ? 'grid gap-2 sm:grid-cols-2 xl:grid-cols-3' : 'divide-y divide-slate-100 dark:divide-slate-800'}>
            {projects.map((p) => (
              <li key={p.id} className={compact ? 'flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 dark:border-white/[0.08]' : 'flex flex-wrap items-center justify-between gap-3 py-3'}>
                <div className="min-w-0">
                  <p className="truncate font-medium text-slate-900 dark:text-white">{p.name}</p>
                  <p className="truncate text-xs text-slate-500">{p.url}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Link to={`/analyzer?url=${encodeURIComponent(p.url)}`} title="Open Website Analyzer with this URL">
                    <Button size="sm" variant={compact ? 'ghost' : 'secondary'} icon={ScanSearch}>{compact ? '' : 'Scan now'}</Button>
                  </Link>
                  {onSelect ? (
                    <Button size="sm" variant={activeId === p.id ? 'primary' : 'ghost'} icon={HistoryIcon} onClick={() => onSelect(p)} title="Show only this project's scans" aria-label={`Show scans of ${p.name}`} />
                  ) : (
                    <Link to={`/history?project=${p.id}`} title="Show only this project's scans">
                      <Button size="sm" variant={compact ? 'ghost' : 'secondary'} icon={HistoryIcon}>{compact ? '' : 'View scans'}</Button>
                    </Link>
                  )}
                  <Button size="sm" variant="ghost" icon={Trash2} onClick={() => remove(p.id)} aria-label={`Delete project ${p.name}`} />
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">No projects yet – add the website you work on most.</p>
        )}
      </div>
    </Card>
  );
}
