// "Install app" (PWA): a compact header button and the Settings card with per-device instructions.
import { useState } from 'react';
import { Download, CheckCircle2, Smartphone, Monitor, Share } from 'lucide-react';
import { useInstallApp } from '../lib/pwa.js';
import { Card, CardHeader, Button } from './ui.jsx';

/** Header button – only shown when the browser offers installation. */
export function InstallAppButton() {
  const { canInstall, installed, install } = useInstallApp();
  if (!canInstall || installed) return null;
  return (
    <button
      type="button"
      onClick={install}
      title="Install SpeedLab Pro as an app (desktop / mobile icon)"
      className="inline-flex items-center gap-1.5 rounded-lg border border-brand-400/50 bg-brand-400/10 px-2.5 py-1.5 text-xs font-semibold text-brand-700 transition hover:bg-brand-400/20 dark:text-brand-300"
    >
      <Download size={14} /> <span className="hidden sm:inline">Install app</span>
    </button>
  );
}

/** Settings → General card. */
export function InstallAppCard() {
  const { canInstall, installed, ios, install } = useInstallApp();
  const [done, setDone] = useState(false);
  return (
    <Card id="install-app">
      <CardHeader title="Install as an app" subtitle="Open SpeedLab Pro from an icon on your desktop or phone, in its own window" icon={Download} />
      <div className="space-y-4 p-5 text-sm text-slate-600 dark:text-slate-300">
        {installed || done ? (
          <p className="flex items-center gap-2 font-medium text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 size={16} /> {installed ? 'You are using the installed app.' : 'Installed – look for the SpeedLab icon on your desktop / home screen.'}
          </p>
        ) : canInstall ? (
          <Button icon={Download} onClick={async () => setDone(await install())}>Install SpeedLab Pro</Button>
        ) : ios ? (
          <p className="flex flex-wrap items-center gap-1">
            On iPhone / iPad (Safari): tap <Share size={14} className="inline" /> <b>Share</b> → <b>Add to Home Screen</b> → <b>Add</b>.
          </p>
        ) : (
          <p>Your browser does not offer the install button right now – use one of the ways below.</p>
        )}
        <ul className="space-y-1.5 text-xs text-slate-500 dark:text-slate-400">
          <li className="flex gap-2"><Monitor size={14} className="mt-0.5 shrink-0" /> <span><b>Windows / Mac / Linux (Chrome or Edge):</b> click the install icon at the right end of the address bar, or menu ⋮ → <i>Cast, save and share → Install page as app</i> (Edge: <i>Apps → Install this site as an app</i>).</span></li>
          <li className="flex gap-2"><Smartphone size={14} className="mt-0.5 shrink-0" /> <span><b>Android (Chrome):</b> menu ⋮ → <i>Add to Home screen</i> → <i>Install</i>.</span></li>
          <li className="flex gap-2"><Share size={14} className="mt-0.5 shrink-0" /> <span><b>iPhone / iPad (Safari):</b> Share → <i>Add to Home Screen</i>.</span></li>
        </ul>
        <p className="text-xs text-slate-500 dark:text-slate-400">The app always loads the latest version after each deploy and needs an internet connection for scans.</p>
      </div>
    </Card>
  );
}
