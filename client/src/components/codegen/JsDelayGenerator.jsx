// "JavaScript generator" tab: paste any script → choose when it should run → get standalone
// delay code (no SpeedLab library). Logic: @speedlab/shared/codegen → buildStandaloneJs.
import { useMemo, useState } from 'react';
import { FileCode2, MapPin, AlertTriangle } from 'lucide-react';
import { buildStandaloneJs, JS_EVENTS, JS_TRIGGERS, DEFAULT_EVENTS } from '@speedlab/shared/codegen';
import { Card, CardHeader, Tabs, Notice, Select, cx } from '../ui.jsx';
import CodeBlock from '../CodeBlock.jsx';

const EXAMPLE = `<!-- Example: paste your own snippet here -->
<script async src="https://www.googletagmanager.com/gtag/js?id=G-XXXXXXXXXX"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
  gtag('config', 'G-XXXXXXXXXX');
</script>`;

export default function JsDelayGenerator() {
  const [input, setInput] = useState(EXAMPLE);
  const [trigger, setTrigger] = useState('interaction');
  const [events, setEvents] = useState(DEFAULT_EVENTS);
  const [fallbackMs, setFallbackMs] = useState(5000);
  const [delayMs, setDelayMs] = useState(3000);
  const [selector, setSelector] = useState('#footer');
  const [format, setFormat] = useState('html');

  const out = useMemo(() => buildStandaloneJs(input, { trigger, events, fallbackMs, delayMs, selector }), [input, trigger, events, fallbackMs, delayMs, selector]);
  const toggle = (k) => setEvents((list) => (list.includes(k) ? list.filter((x) => x !== k) : [...list, k]));
  const label = 'mb-1 block text-xs font-medium text-slate-500 dark:text-slate-400';

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card>
        <CardHeader icon={FileCode2} title="1. Your code and when it should run" subtitle="Paste the <script> tags (or plain JavaScript) you got from the provider – Google, Facebook, chat widget, anything." />
        <div className="space-y-4 p-5">
          <div>
            <span className={label}>Your code</span>
            <textarea
              className="input min-h-[220px] w-full font-mono text-xs"
              spellCheck={false}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="<script src=&quot;https://…&quot;></script>"
            />
            <p className="mt-1 text-xs text-slate-500">Several &lt;script&gt; tags are fine – they keep their order. JSON-LD and other non-code HTML are left out (keep those as they are).</p>
          </div>

          <div>
            <span className={label}>Run the code</span>
            <Select className="w-full" value={trigger} onChange={setTrigger} options={Object.entries(JS_TRIGGERS).map(([value, l]) => ({ value, label: l }))} />
          </div>

          {trigger === 'interaction' && (
            <>
              <div>
                <span className={label}>Interaction events (any one starts the code)</span>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {JS_EVENTS.map((e) => (
                    <label
                      key={e.key}
                      className={cx(
                        'flex cursor-pointer items-start gap-2 rounded-lg border px-2.5 py-2 text-sm',
                        events.includes(e.key) ? 'border-brand-400 bg-brand-500/10' : 'border-slate-200 dark:border-white/10',
                      )}
                    >
                      <input type="checkbox" className="mt-0.5" checked={events.includes(e.key)} onChange={() => toggle(e.key)} />
                      <span className="min-w-0">
                        <span className="block font-mono text-xs font-semibold">{e.label}</span>
                        <span className="block text-[11px] text-slate-500">{e.hint}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <span className={label}>Fallback – run anyway after (ms, 0 = never)</span>
                <input type="number" min="0" step="500" className="input w-40" value={fallbackMs} onChange={(e) => setFallbackMs(Math.max(0, Number(e.target.value) || 0))} />
                <p className="mt-1 text-xs text-slate-500">Counted from page load. Use 0 to run only on interaction (bots and visitors who do nothing never load it).</p>
              </div>
            </>
          )}
          {trigger === 'timeout' && (
            <div>
              <span className={label}>Delay after page load (ms)</span>
              <input type="number" min="0" step="500" className="input w-40" value={delayMs} onChange={(e) => setDelayMs(Math.max(0, Number(e.target.value) || 0))} />
            </div>
          )}
          {trigger === 'visible' && (
            <div>
              <span className={label}>Element (CSS selector)</span>
              <input className="input w-full" value={selector} onChange={(e) => setSelector(e.target.value)} placeholder="#footer, .reviews, #map" />
              <p className="mt-1 text-xs text-slate-500">The code runs when this element is about 200 px from the screen – good for chat, reviews, maps and comments lower on the page.</p>
            </div>
          )}
        </div>
      </Card>

      <div className="min-w-0 space-y-5">
        <Card>
          <CardHeader title="2. Generated code" subtitle={out.when ? `Standalone – no library needed. ${out.when.charAt(0).toUpperCase()}${out.when.slice(1)}.` : 'Paste your code on the left.'} actions={<Tabs tabs={[{ key: 'html', label: 'HTML <script>' }, { key: 'js', label: '.js file' }]} value={format} onChange={setFormat} />} />
          <div className="space-y-3 p-5">
            {out.warnings.map((w) => (
              <Notice key={w} tone="warn">{w}</Notice>
            ))}
            {out.js ? (
              <CodeBlock code={format === 'html' ? out.html : out.js} language={format === 'html' ? 'html' : 'javascript'} filename={format === 'html' ? 'delayed-script.html' : 'delayed-script.js'} maxHeight={520} tone="after" />
            ) : (
              <p className="text-sm text-slate-500">Nothing to generate yet.</p>
            )}
          </div>
        </Card>
        {out.js && (
          <Card>
            <CardHeader icon={MapPin} title="3. Where to add it" />
            <ol className="list-decimal space-y-1.5 p-5 pl-10 text-sm text-slate-700 dark:text-slate-300">
              <li>Remove the original snippet you pasted (otherwise it loads twice).</li>
              {format === 'html' ? (
                <li>Paste the generated &lt;script&gt; just before the closing &lt;/body&gt; tag (footer) – WordPress: a footer code plugin or wp_footer; Shopify: layout/theme.liquid before &lt;/body&gt;.</li>
              ) : (
                <li>Save it as delayed-script.js on your site and add &lt;script src="/delayed-script.js" defer&gt;&lt;/script&gt; before &lt;/body&gt;.</li>
              )}
              <li>Open the page, do nothing for a moment, then scroll – in DevTools → Network the provider’s file appears only after the interaction (or the fallback time).</li>
            </ol>
            <p className="flex items-start gap-2 px-5 pb-5 text-xs text-slate-500">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" />
              Analytics loaded this way do not count visitors who leave without any interaction. Keep consent banners and A/B-testing scripts undelayed.
            </p>
          </Card>
        )}
      </div>
    </div>
  );
}
