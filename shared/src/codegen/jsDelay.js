// Standalone JavaScript delay generator: wraps any pasted snippet (<script> tags or plain JS) in
// self-contained code that runs it on interaction / timeout / idle / visibility – no SpeedLab
// library needed. Inline code runs as a global <script> (exactly like the original), so functions
// and variables it declares (gtag, dataLayer…) stay global.

export const JS_EVENTS = [
  { key: 'pointerdown', label: 'pointerdown', hint: 'mouse button or finger down' },
  { key: 'keydown', label: 'keydown', hint: 'any key' },
  { key: 'touchstart', label: 'touchstart', hint: 'touch screens' },
  { key: 'scroll', label: 'scroll', hint: 'page scroll' },
  { key: 'mousemove', label: 'mousemove', hint: 'mouse moves (desktop)' },
  { key: 'wheel', label: 'wheel', hint: 'mouse wheel / trackpad' },
  { key: 'click', label: 'click', hint: 'click or tap' },
];
export const DEFAULT_EVENTS = ['pointerdown', 'keydown', 'touchstart', 'scroll', 'mousemove', 'wheel'];

export const JS_TRIGGERS = {
  interaction: 'First user interaction',
  timeout: 'Fixed delay after page load',
  idle: 'When the browser is idle (after load)',
  load: 'Right after the page has loaded',
  visible: 'When an element scrolls into view',
};

const KEEP_ATTRS = /^(id|type|crossorigin|integrity|nonce|referrerpolicy|charset|data-[\w-]+)$/i;

/** Split pasted input into ordered steps: { src, attrs } for external scripts, { code } for inline JS. */
export function parseSnippet(input) {
  const text = String(input || '').trim();
  const steps = [];
  const warnings = [];
  if (!text) return { steps, warnings, other: '' };
  if (!/<script[\s>]/i.test(text)) {
    steps.push({ code: text });
  } else {
    const re = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
    let m;
    let rest = text;
    while ((m = re.exec(text))) {
      rest = rest.replace(m[0], '');
      const attrs = {};
      const attrRe = /([\w:-]+)(?:\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
      let a;
      while ((a = attrRe.exec(m[1]))) attrs[a[1].toLowerCase()] = a[3] ?? a[4] ?? a[5] ?? '';
      const type = (attrs.type || '').toLowerCase();
      if (type && !['text/javascript', 'module', 'application/javascript'].includes(type)) {
        warnings.push(`A <script type="${attrs.type}"> was left out – it is data (e.g. JSON-LD), not code, and does not slow the page down. Keep it as it is.`);
        continue;
      }
      const kept = Object.fromEntries(Object.entries(attrs).filter(([k]) => KEEP_ATTRS.test(k) && !(k === 'type' && type !== 'module')));
      if (attrs.src) steps.push({ src: attrs.src, attrs: kept });
      else if (m[2].trim()) steps.push({ code: m[2].trim(), attrs: kept });
    }
    const other = rest.replace(/<!--[\s\S]*?-->/g, '').trim();
    if (other) warnings.push('The paste also contains HTML that is not a <script> (for example <noscript>, <div> or <iframe>). Keep that HTML where it was – only the scripts are delayed.');
    if (!steps.length) warnings.push('No <script> found in the pasted HTML.');
    return { steps, warnings, other };
  }
  return { steps, warnings, other: '' };
}

// Safe inside a JS string and inside an HTML <script> block.
const str = (s) => JSON.stringify(String(s)).replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

function describe({ trigger, events, fallbackMs, delayMs, selector }) {
  const s = (ms) => `${Math.round(ms / 100) / 10} s`;
  switch (trigger) {
    case 'timeout': return `runs ${s(delayMs)} after the page has loaded`;
    case 'idle': return 'runs when the browser is idle after the page has loaded';
    case 'load': return 'runs right after the page has loaded';
    case 'visible': return `runs when ${selector || 'the element'} scrolls into view`;
    default: return `runs on the first ${events.join(' / ')}${fallbackMs > 0 ? ` – or ${s(fallbackMs)} after load if the visitor does nothing` : ''}`;
  }
}

/**
 * @param {string} input pasted <script> tags or plain JavaScript
 * @param {{ trigger?: string, events?: string[], fallbackMs?: number, delayMs?: number, selector?: string }} opts
 */
export function buildStandaloneJs(input, opts = {}) {
  const trigger = JS_TRIGGERS[opts.trigger] ? opts.trigger : 'interaction';
  const events = (opts.events || DEFAULT_EVENTS).filter((e) => JS_EVENTS.some((x) => x.key === e));
  const fallbackMs = Math.max(0, Math.round(Number(opts.fallbackMs ?? 5000) || 0));
  const delayMs = Math.max(0, Math.round(Number(opts.delayMs ?? 3000) || 0));
  const selector = String(opts.selector || '').trim();
  const { steps, warnings } = parseSnippet(input);

  if (trigger === 'interaction' && !events.length) warnings.push('Choose at least one event – otherwise the code only runs after the fallback timeout.');
  if (trigger === 'visible' && !selector) warnings.push('Enter the CSS selector of the element (e.g. #footer or .reviews).');
  if (steps.some((st) => st.code && /document\.write\s*\(/.test(st.code))) {
    warnings.push('The code uses document.write(), which does nothing after the page has loaded. Ask the provider for an async version of the snippet.');
  }
  if (!steps.length) return { steps, warnings, js: '', html: '', when: describe({ trigger, events, fallbackMs, delayMs, selector }) };

  const stepLines = steps.map((st) => {
    const attrs = st.attrs && Object.keys(st.attrs).length ? `, attrs: { ${Object.entries(st.attrs).map(([k, v]) => `${str(k)}: ${str(v)}`).join(', ')} }` : '';
    return st.src ? `    { src: ${str(st.src)}${attrs} }` : `    { code: ${str(st.code)}${attrs} }`;
  });

  const runner = `  // Your scripts, in their original order. External files load one after another,
  // so inline code that needs them runs only when they are ready.
  var steps = [
${stepLines.join(',\n')}
  ];
  function runSteps(i) {
    if (i >= steps.length) return;
    var step = steps[i], s = document.createElement('script');
    if (step.attrs) for (var k in step.attrs) s.setAttribute(k, step.attrs[k]);
    if (step.src) {
      s.src = step.src;
      s.onload = s.onerror = function () { runSteps(i + 1); };
      document.head.appendChild(s);
    } else {
      s.text = step.code; // runs immediately, in the global scope – like the original <script>
      document.head.appendChild(s);
      runSteps(i + 1);
    }
  }`;

  const afterLoad = `  function afterLoad(fn) {
    if (document.readyState === 'complete') fn();
    else window.addEventListener('load', fn);
  }`;

  let start;
  switch (trigger) {
    case 'timeout':
      start = `${afterLoad}
  afterLoad(function () { setTimeout(function () { runSteps(0); }, ${delayMs}); });`;
      break;
    case 'idle':
      start = `${afterLoad}
  afterLoad(function () {
    if ('requestIdleCallback' in window) requestIdleCallback(function () { runSteps(0); }, { timeout: 3000 });
    else setTimeout(function () { runSteps(0); }, 1500);
  });`;
      break;
    case 'load':
      start = `${afterLoad}
  afterLoad(function () { runSteps(0); });`;
      break;
    case 'visible':
      start = `  function watch() {
    var el = document.querySelector(${str(selector || 'body')});
    if (!el) return;
    if (!('IntersectionObserver' in window)) return runSteps(0);
    var io = new IntersectionObserver(function (entries) {
      if (entries[0].isIntersecting) { io.disconnect(); runSteps(0); }
    }, { rootMargin: '200px' });
    io.observe(el);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch);
  else watch();`;
      break;
    default:
      start = `  var EVENTS = [${events.map((e) => `'${e}'`).join(', ')}];
  var started = false, timer = null;
  function start() {
    if (started) return;
    started = true;
    clearTimeout(timer);
    EVENTS.forEach(function (e) { window.removeEventListener(e, start, { passive: true }); });
    runSteps(0);
  }
  EVENTS.forEach(function (e) { window.addEventListener(e, start, { passive: true }); });${
    fallbackMs > 0
      ? `
${afterLoad}
  // Fallback: run anyway if the visitor does nothing for ${fallbackMs} ms after load.
  afterLoad(function () { timer = setTimeout(start, ${fallbackMs}); });`
      : ''
  }`;
  }

  const when = describe({ trigger, events, fallbackMs, delayMs, selector });
  const js = `/* Delayed script – generated by SpeedLab Pro. Standalone: no library needed.
 * ${when.charAt(0).toUpperCase() + when.slice(1)}. */
(function () {
${runner}

${start}
})();`;
  const html = `<!-- Delayed script (${when}) -->\n<script>\n${js}\n</script>`;
  return { steps, warnings, js, html, when };
}
