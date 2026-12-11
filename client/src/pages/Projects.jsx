import { useCallback, useEffect, useState } from 'react';
import { FolderKanban } from 'lucide-react';
import { api } from '../lib/api.js';
import ProjectsManager from '../components/ProjectsManager.jsx';
import { AutoScans, RecentAlerts } from '../components/AutoScans.jsx';
import { PageHeader, Notice } from '../components/ui.jsx';

export default function Projects() {
  const [projects, setProjects] = useState(null);
  const load = useCallback(() => api('/projects').then(setProjects).catch(() => setProjects([])), []);
  useEffect(() => {
    load();
  }, [load]);
  return (
    <div className="space-y-6">
      <PageHeader icon={FolderKanban} title="Projects" description="Create a project for each website or client. Choosing a project in Website Analyzer fills in its URL, Scan History can show only that project's scans, and automatic scans can check it every week and email you when something gets worse." />
      <ProjectsManager projects={projects} reload={load} />
      <AutoScans projects={projects} />
      <RecentAlerts />
      <Notice>Tip: “Scan now” opens Website Analyzer with the project’s URL; “View scans” opens Scan History filtered to that project.</Notice>
    </div>
  );
}
