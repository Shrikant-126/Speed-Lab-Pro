import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FolderKanban, Target, ScanSearch } from 'lucide-react';
import { api } from '../lib/api.js';
import ProjectsManager from '../components/ProjectsManager.jsx';
import { AutoScans, RecentAlerts } from '../components/AutoScans.jsx';
import BudgetCard from '../components/BudgetCard.jsx';
import { useHashJump } from '../components/ResourceBreakdown.jsx';
import { useApp } from '../context/AppContext.jsx';
import { PageHeader, Notice, Card, CardHeader, Button } from '../components/ui.jsx';

export default function Projects() {
  const { report } = useApp();
  const [projects, setProjects] = useState(null);
  useHashJump();
  const load = useCallback(() => api('/projects').then(setProjects).catch(() => setProjects([])), []);
  useEffect(() => {
    load();
  }, [load]);
  return (
    <div className="space-y-6">
      <PageHeader icon={FolderKanban} title="Projects" description="Create a project for each website or client. Choosing a project in Website Analyzer fills in its URL, Scan History can show only that project's scans, and automatic scans can check it every week and email you when something gets worse." />
      <ProjectsManager projects={projects} reload={load} />
      {report ? (
        <BudgetCard report={report} />
      ) : (
        <Card id="budget" className="scroll-mt-20">
          <CardHeader icon={Target} title="Performance budget" subtitle="Limits for a website – scan it first to compare the results with its budget" />
          <div className="p-5">
            <Link to="/analyzer">
              <Button size="sm" icon={ScanSearch}>Open Website Analyzer</Button>
            </Link>
          </div>
        </Card>
      )}
      <AutoScans projects={projects} />
      <RecentAlerts />
      <Notice>Tip: “Scan now” opens Website Analyzer with the project’s URL; “View scans” opens Scan History filtered to that project.</Notice>
    </div>
  );
}
