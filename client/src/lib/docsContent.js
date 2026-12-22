// SpeedLab Pro project documentation. One source for the in-app "Documentation" tab
// (Settings → Documentation) and its PDF download, so both always say the same thing.
//
// Block types: { p }, { list: [] }, { table: { head: [], rows: [[]] } }, { example }, { note }, { flow: [] }

export const DOCS_VERSION = '1.0';

export const DOCS = [
  {
    id: 'what',
    title: 'What is SpeedLab Pro?',
    blocks: [
      { p: 'SpeedLab Pro is a website performance analyzer and optimization tool. You enter a page URL, it measures how fast the page loads on mobile and desktop, explains in plain language what is slow and why, and gives ready-to-use fixes – image sizes, HTML/CSS/JavaScript code, Shopify Liquid and WordPress snippets.' },
      { p: 'It is built for agencies, developers and site owners who need more than a score: which image, which script, which plugin causes the problem, how much it costs, and exactly what to change.' },
      {
        list: [
          'Measures Core Web Vitals (LCP, CLS, INP) and lab metrics (FCP, TBT, Speed Index, TTFB).',
          'Finds the exact cause: oversized images, render-blocking CSS/JS, unused code, slow server, third-party scripts.',
          'Generates fixes: resized/converted images, critical CSS, cleaned stylesheets, preload hints, delayed scripts and platform code (Shopify / WordPress / HTML).',
          'Checks SEO and tracking setup (meta tags, sitemap, schema, GTM/GA4, broken links).',
          'Creates client-ready PDF reports – mobile and desktop in one report.',
        ],
      },
      { note: 'SpeedLab Pro does not use AI models (no Hugging Face, no LLM). All results come from Google Lighthouse / PageSpeed Insights, real-user data (Chrome UX Report), direct measurements and SpeedLab’s own rule-based analysis – so every number can be traced back to a measurement.' },
    ],
  },
  {
    id: 'how',
    title: 'How it works',
    blocks: [
      { p: 'Every scan follows the same pipeline:' },
      {
        flow: [
          ['1. You', 'Enter a URL in Website Analyzer and choose Mobile, Desktop or Both.'],
          ['2. API (Vercel)', 'Checks you are signed in, validates the URL (blocks private/internal addresses) and creates a scan job.'],
          ['3. Scan worker', 'Runs Lighthouse via Google PageSpeed Insights, fetches real-user data (CrUX), probes the server (TTFB, headers, robots.txt, sitemap) and measures images with Sharp. The full worker also opens the page in Chromium (Playwright).'],
          ['4. Analysis engine', 'The shared @speedlab/shared package turns the raw data into one report: metrics, LCP breakdown, images, CSS, JS, network, third parties, SEO and prioritised issues with fixes.'],
          ['5. Database (Supabase)', 'The report is saved to your account so you can reopen it, compare scans and generate reports later.'],
          ['6. Dashboard (React)', 'Every page in the sidebar reads the same report and shows one part of it.'],
        ],
      },
      { example: 'Example: you scan https://www.example.com with “Both”. Two jobs run (mobile + desktop), each takes about 30–60 seconds. When they finish, Overview shows the score, and Image Optimizer, CSS Analyzer etc. are filled from the same scan.' },
    ],
  },
  {
    id: 'stack',
    title: 'Technology stack – what and why',
    blocks: [
      {
        table: {
          head: ['Part', 'Technology', 'Why it is used'],
          rows: [
            ['Frontend (UI)', 'React 18 + Vite, Tailwind CSS v4, React Router, Recharts, Lucide icons', 'Fast single-page dashboard; Vite builds small files; Tailwind gives the dark/light design; Recharts draws the charts.'],
            ['API server', 'Node.js 22 + Express (helmet, rate limiting, multer)', 'Receives scan requests, checks login and limits, serves saved scans/reports, converts images.'],
            ['Analysis engine', '@speedlab/shared (plain JavaScript package)', 'Same code is used by the API, the worker and the browser, so numbers are identical everywhere.'],
            ['Scan worker', 'Node.js + Playwright/Chromium (Docker image) – or “inline” inside the API on Vercel', 'Runs the actual measurements. Chromium needs a real server, so the full worker runs in Docker.'],
            ['Performance data', 'Google PageSpeed Insights API (Lighthouse) + Chrome UX Report (CrUX) API', 'Lighthouse gives lab metrics and audits; CrUX gives real Chrome users’ data (what Google uses for ranking).'],
            ['Database', 'Supabase (PostgreSQL)', 'Stores scans, projects, reports, saved recommendations, performance budgets, automatic-scan schedules and alerts per user.'],
            ['Automatic scans & alert emails', 'Vercel Cron + Resend (email API)', 'A daily cron job runs the scans that are due; Resend sends the alert/summary emails.'],
            ['Login & auth emails', 'Supabase Auth', 'Email + password, magic link, password reset and optional Google/GitHub login – without building our own auth system. Supabase also sends the auth emails.'],
            ['Hosting', 'Vercel', 'Hosts the dashboard and the API; every push to GitHub “main” deploys automatically in about 1–2 minutes.'],
            ['Code hosting', 'GitHub', 'Source code, history, and the trigger for Vercel deployments.'],
            ['Image measurement', 'Sharp (server)', 'Re-encodes images to measure real WebP/AVIF/compressed sizes – savings are measured, not guessed.'],
            ['CSS / JS minifier', 'csso + terser (server)', 'Minify CSS and JavaScript from a URL or pasted code; sizes compared before/after and after gzip.'],
            ['CSS tools & CLS checker', 'htmlparser2 + css-select, css-tree + csso (server)', 'Parse the page HTML and stylesheets, match every CSS rule against the page to build critical CSS and remove unused rules, and find images/embeds without reserved space.'],
            ['Font tools', 'subset-font (HarfBuzz WASM) + fontverter (server)', 'Convert TTF/OTF/WOFF to WOFF2 and remove unused characters; download Google Fonts for self-hosting.'],
            ['In-browser tools', 'jSquash (Squoosh WASM codecs), ffmpeg.wasm', 'Convert images and compress videos inside your browser – files are not uploaded.'],
            ['Reports & exports', 'jsPDF, ExcelJS', 'jsPDF creates the PDF reports in the browser; ExcelJS powers the SEO checks Excel export/import.'],
          ],
        },
      },
      { p: 'Why Supabase for email: login, magic links and password resets need emails. Supabase Auth sends them automatically. The free built-in mailer is limited to about 2 emails per hour for the whole project; for more, connect your own SMTP service (e.g. Brevo, Resend) in Supabase → Authentication → Emails, then raise the limit in Authentication → Rate Limits.' },
      { p: 'Why Docker: Playwright needs a full Chromium browser (~300 MB). Vercel functions cannot run it, so the full worker is packaged with Docker (worker/Dockerfile, based on Microsoft’s Playwright image) and deployed to Railway, Render, Fly.io or any VM.' },
    ],
  },
  {
    id: 'modes',
    title: 'Lite mode (Vercel) vs Full mode (worker)',
    blocks: [
      {
        table: {
          head: ['Feature', 'Lite – Vercel only', 'Full – with Docker worker'],
          rows: [
            ['Lighthouse scores & metrics', 'Yes (PageSpeed Insights)', 'Yes (PageSpeed Insights or local Lighthouse)'],
            ['Real-user data (CrUX)', 'Yes', 'Yes'],
            ['Server probe, robots.txt, sitemap', 'Yes', 'Yes'],
            ['Image size measurement (Sharp)', 'Yes', 'Yes'],
            ['Rendered image sizes, above/below the fold', 'Only what Lighthouse reports', 'Yes – measured in Chromium'],
            ['Exact CSS/JS coverage, event listeners, DOM mutations', 'No', 'Yes'],
            ['Video analysis (autoplay, posters, preload)', 'Limited', 'Yes'],
          ],
        },
      },
      { p: 'Settings → System status shows which engines are active. On Vercel, “Playwright + Chrome DevTools Protocol” is shown as unavailable – that is expected in Lite mode, not an error. To enable it, deploy the worker and set WORKER_URL and WORKER_SECRET in Vercel.' },
    ],
  },
  {
    id: 'pages',
    title: 'Pages and tabs',
    blocks: [
      { p: 'Every page in the left menu explained. All pages (except Website Analyzer, History, Reports and Settings) show the scan that is currently selected at the top – switch Mobile/Desktop with the toggle in the header.' },
      { p: 'Section tabs: Core Web Vitals, LCP Analysis, CSS Analyzer, JavaScript Analyzer, Network Analysis and Third-Party Scripts show a tab bar under the summary cards (it stays at the top while scrolling). Every section below starts closed – only its title is shown. Click a tab to open that section and jump to it, click a section’s title or the arrow button at its top right to open or close it, or use “Open all / Close all”. Summary cards, “How to do it” links and links like /css#font-tools open the right section automatically.' },
      { example: 'Example: CSS Analyzer → tabs Unused CSS · Render-blocking · CSS tools · Minify CSS · Preload & hints · All stylesheets · Web fonts · Font tools · Recommendations → click “Font tools” → the Font tools card opens.' },
    ],
    children: [
      {
        id: 'p-overview', title: 'Overview', path: '/', summary: "Score, key metrics, screenshot and top issues of the selected scan.",
        blocks: [
          { p: 'The dashboard for the selected scan: performance score, LCP, FCP, TBT, CLS, Speed Index and page weight, a screenshot of the page, a filmstrip of how it loads, other Lighthouse scores and the top issues.' },
          { p: 'Buttons: “View N fixes” opens Optimization Suggestions, “Retest” scans the same URL again, “New scan” opens Website Analyzer.' },
          { p: '“Since your last scan” (at the bottom of the page, so it never pushes the content above it down while it loads; shown when the same URL and device was scanned before): performance score before → after, FCP, LCP, TBT, CLS and Speed Index with “faster / slower / no real change”, the problems fixed since the last scan and any new problems. “Full comparison” opens the before/after comparison in Scan History; “Fix checklist” opens Optimization Suggestions → Detailed issues.' },
          { example: 'Example: Performance 58 → 74 (+16), LCP 4.2 s → 2.6 s ▼ faster, “Fixed since last scan: Render-blocking stylesheets, Unused CSS”.' },
          { p: 'Metric colours: green = good, yellow = needs improvement, red = poor (page weight: up to 1.6 MB green, up to 4 MB yellow). Click a metric to jump to its fix: FCP, LCP, TBT, CLS and INP open the matching “Why is each metric slow?” tab in Core Web Vitals, Speed Index opens Optimization Suggestions and Page weight opens Network Analysis.' },
          { example: 'Example: score 65, LCP 2.93 s (orange), TBT 1.10 s (red) → the page shows content reasonably fast but JavaScript freezes it; start with the JavaScript Analyzer.' },
        ],
      },
      {
        id: 'p-analyzer', title: 'Website Analyzer', path: '/analyzer', summary: "Start a scan for Mobile, Desktop or both and follow its progress.",
        blocks: [
          { p: 'Start a scan: enter the URL, choose Mobile, Desktop or Both, then Analyze now. Progress for each device is shown live; results appear below with a Mobile vs Desktop comparison.' },
          { list: ['The URL and device choice are remembered until you change them or press Reset.', 'You must be signed in to scan.', 'Limit: 100 scans per hour per user (adjustable with SCAN_RATE_LIMIT).', 'After a scan, each result card warns “Over budget (N)” with the broken limits when the website has a performance budget (Projects → Performance budget); “Open budget” jumps there.'] },
          { p: 'Project dropdown (shown once you have projects): the scan is saved inside that project – a folder for one website or client. Choosing a project fills in its URL; typing or pasting a URL selects that website’s project automatically (http/https and www are ignored). If the URL and the project do not match, a warning offers “Use project URL” or “Save without project”. Projects only label scans – they do not change the results.' },
          { example: 'Example: https://www.winyahbayclub.com + Both → two results cards (mobile and desktop) with scores and metrics.' },
        ],
      },
      {
        id: 'p-projects', title: 'Projects', path: '/projects', summary: "One project per website or client – scan, filter, organise, and automatic weekly/daily scans with email alerts.",
        blocks: [
          { p: 'Create a project with the website URL (the name is optional – the domain is used). Each project has “Scan now” (opens Website Analyzer with its URL) and “View scans” (opens Scan History filtered to that project). Deleting a project keeps its scans, they just become unassigned.' },
          { p: 'In Website Analyzer, choosing a project fills in its URL, and typing a URL selects the matching project automatically.' },
          { example: 'Example: add https://haloluxe.com → “haloluxe.com” project → Scan now → both devices are scanned and saved in that project.' },
          { p: '“Performance budget”: limits for the website of the scan that is loaded – performance score (at least), FCP, LCP, TBT, CLS, Speed Index, page weight, JavaScript, CSS, image, font and third-party size and number of requests (at most). Each limit shows the scan’s value, the limit, a bar and a green tick or red warning; the header shows “N over budget” or “All within budget”. Until you set your own, the Google “Good” limits are used (score 90, LCP 2.5 s, TBT 200 ms, CLS 0.1, page 1.6 MB, JS 400 KB). “Edit budget” switches limits on/off, changes values (s, ms, KB, MB) and offers presets: Google “Good”, Strict and Relaxed; “Reset to default” removes your limits. Budgets are saved to your account per website (and cached in this browser), so automatic scans use them for alerts; mobile and desktop scans are checked against the same limits.' },
          { example: 'Example: budget LCP ≤ 2.5 s and JavaScript ≤ 400 KB → scan has LCP 3.4 s and JS 620 KB → card shows “2 over budget”, and the Website Analyzer result shows “Over budget (2): LCP 3.4 s (limit 2.5 s) · JavaScript size 620 KB (limit 400 KB)”.' },
          { p: 'Without a loaded scan the card shows “Open Website Analyzer” – scan the website first.' },
          { p: '“Automatic scans & email alerts” lists every project with its schedule (e.g. “Every Monday · mobile · email alerts”), the next run, the last run and its status (All good / Problems found / Failed). “Set up” / “Edit” opens the settings: Scan this website automatically (on/off), How often (Weekly or Daily), Day (for weekly), Device (Mobile, Desktop or Mobile + Desktop) and “Alert when the score drops by” (3–20 points, default 5).' },
          { p: 'Email alerts: “Send email alerts” on/off, “Also send to” (alerts always go to your login email; add up to 5 more addresses separated by commas – each gets its own email) and “When” – “Only when there is a problem” (score dropped by the chosen points, a limit of your own performance budget exceeded, or the scan failed) or “After every scan (summary)”. The email has the SpeedLab Pro logo, a “Needs your attention” (amber) or “All good” (green) box, and one card per device: the score in a coloured circle with the change since the last scan (▲ green / ▼ red), FCP, LCP, TBT and CLS tiles coloured by Google’s thresholds (green Good, amber Needs work, red Poor), budget limits exceeded, the top 3 issues and an “Open the full report” button.' },
          { p: 'Two steps at the bottom of the settings: Step 1 “Save the schedule” describes in plain words what will happen (e.g. “SpeedLab will scan Relevancerecovery automatically – every Monday (next: Mon, 21 Dec) and email a summary after every scan”) and has “Save settings”. Step 2 “Test it now (optional)” lists who will get the email and has “Scan now & send email” (just “Scan now” when email alerts are off): it saves, runs one scan immediately with the same checks and sends the email – about 1–2 minutes (the button shows “Scanning… (1–2 min)”). Below: “Remove automatic scan” and Close. Every result is saved to Scan History in that project.' },
          { p: 'Scans run once a day on the server (Vercel Cron, around 03:00 UTC) for every project that is due that day (dates are UTC). A score drop compares with the previous scan of the same website and device.' },
          { p: '“Recent alerts” lists the latest alerts with an icon per kind: score dropped (red/amber), budget exceeded (amber), scan failed (red), score improved (green) and a summary when nothing is wrong; “emailed” marks alerts that were sent by email. The project row shows a red “Email failed” badge when an email could not be delivered (the reason is shown next to it). Click an alert to open its scan. “Mark all read” clears the unread count.' },
          { example: 'Example: haloluxe.com weekly on Monday, mobile, drop 5 → last week 78, this Monday 66 → alert “haloluxe.com: Mobile score dropped 78 → 66” (critical, 12 points) and an email with the details.' },
        ],
      },
      {
        id: 'p-cwv', title: 'Core Web Vitals', path: '/core-web-vitals', summary: "Lab vs real-user Core Web Vitals and the elements that cause them.",
        blocks: [
          { p: 'Lab values (one simulated Lighthouse load) next to field values (75th percentile of real Chrome users, last 28 days). Google uses field data for ranking.' },
          { p: '“Why is each metric slow?” has a tab per metric – CLS, LCP, INP/TBT, FCP, TTFB – listing the exact elements or files Lighthouse blamed, cut out of the page screenshot, with the cause and the fix.' },
          { p: 'Each culprit has a “How to do it” button with step-by-step instructions and copy-ready code for your platform (WordPress: plugin settings + functions.php; Shopify: theme.liquid before/after; otherwise HTML), filled with the real file name, plus links to the right SpeedLab tool.' },
          { example: 'Example: CLS tab shows a banner image outlined in red with “Image without width/height – add width and height attributes”.' },
          { p: '“CLS debugger” card (below it):' },
          {
            table: {
              head: ['Tab', 'What it shows'],
              rows: [
                ['Shift map', 'The page screenshot with every element that shifted outlined in red and numbered, and elements that can shift (images without width/height) in orange. Hover a box or a list row to highlight its partner; each row has the selector, cause and fix.'],
                ['Missing sizes', 'Checks the live page HTML (sign-in required) for images, videos and iframes without width/height, ad slots without a reserved height and empty widget containers (reviews, banners) that JavaScript fills later. Image sizes are measured, so each item has Before and After code with the real width and height (and loading="lazy" removed for images on the first screen); embeds get an aspect-ratio box, ad slots and widgets a min-height. Also gives one CSS rule (img, video { max-width:100%; height:auto }) to keep images responsive. Items on the first screen are listed first.'],
              ],
            },
          },
          { example: 'Example: Missing sizes → <img src="/banner.webp" class="hero-img"> → After: <img src="/banner.webp" class="hero-img" width="1600" height="900"> · “Real size 1600 × 900px”.' },
        ],
      },
      {
        id: 'p-lcp', title: 'LCP Analysis', path: '/lcp', summary: "Why the main content is slow, split into its 4 phases.",
        blocks: [
          { p: 'Splits Largest Contentful Paint into its four parts: Time to first byte, Resource load delay, Resource load time and Element render delay. The largest part tells you what to fix.' },
          { p: 'Also shows the LCP element (image or text) highlighted on the screenshot and checks fetchpriority, lazy-loading and preload.' },
          { example: 'Example: “Resource load delay 900 ms” → the browser finds the hero image late; add fetchpriority="high" or preload it.' },
        ],
      },
      {
        id: 'p-images', title: 'Image Optimizer', path: '/images', summary: "Which images to resize, convert or lazy-load – and download them optimized.",
        blocks: [
          { p: 'Tab “Scan results”:' },
          {
            list: [
              'Lazy loading – above & below the fold: mobile and desktop side by side (the current device is highlighted). For each: a verdict (green “set up correctly”, amber “N images below the fold are not lazy (X KB loaded too early)” or “N images on the first screen are lazy”, red “No lazy loading on this page”), “Above the fold (first screen)” with how many load immediately and how many are lazy (should be 0), “Below the fold” with lazy ✓ and not lazy, and the method: native loading="lazy" or a JavaScript lazy library (data-src, lazyload class…). The badge says how the position was found: “Measured in Chrome” (Chrome image priority, Lighthouse offscreen images, the LCP image or the browser inspection), “Mostly measured” or “Estimated from HTML” (first 2 images on mobile / 4 on desktop and the start of the page). “Eager images – load immediately (N)” lists, without opening anything, every image that is not lazy-loaded for that device, with thumbnail, file name, loading="eager" / no loading attribute and size, split into “On the first screen ✓” (correct – logo, hero, LCP image) and “Below the fold – should be lazy” (biggest first; add loading="lazy" decoding="async"). “Show all images” lists every image with a thumbnail (hover for a bigger preview), Above/Below, its lazy setting, size and status (Loads immediately ✓, Lazy ✓, Not lazy, Lazy – should not be). Scans made before this feature show “run a new scan”.',
              'What to do – image by image: for each image whether to optimize it, the target size (e.g. resize 1361×768 → 1017×574 px), the target file size and KB saved. Tick images and press “Download” to get them compressed / converted to WebP as a ZIP – they keep their original width and height unless you tick “Resize to recommended size”.',
              'Which images to preload: which single image to preload / give fetchpriority, which to load eagerly or lazily – with HTML and platform code.',
              'Images table: every image with format, size, intrinsic → rendered size, issues and priority. Click a row for details and code.',
            ],
          },
          { p: 'Tab “Convert & optimize”: convert any JPG/PNG/WebP/GIF to WebP, AVIF or compressed JPEG/PNG inside your browser, with responsive widths and ready <picture> markup. Each image has its own Convert button (Reconvert after you change quality, formats or widths) and “Convert all” converts every new or changed image at once. Images and settings stay while you visit other pages and are cleared only by Remove / Clear all or when you open a scan of a different website.' },
          { example: 'Example: georgetown-img2.webp 166 KB → resize to 1017 px + quality 75 → ≈30 KB, saves 136 KB (82%).' },
        ],
      },
      {
        id: 'p-video', title: 'Video Optimizer', path: '/videos', summary: "Video and embed problems, plus in-browser video compression.",
        blocks: [
          { p: 'Tab “Scan results”: HTML and background videos, autoplay, posters, preload settings, mobile downloads and YouTube/Vimeo embeds (with click-to-play facade code).' },
          { p: 'Tab “Compress video”: add one or more videos and compress them in your browser (ffmpeg.wasm) – nothing is uploaded. Each video has its own Compress / Reconvert button, “Compress all” processes them one after another (with Cancel), and each result has Download, Poster and Preview & code. The list stays while you visit other pages until you remove it or open a scan of a different website.' },
          { example: 'Example: a 12 MB autoplay hero video → add a poster, preload="none" on mobile, compress to ~3 MB.' },
        ],
      },
      {
        id: 'p-css', title: 'CSS Analyzer', path: '/css', summary: "Unused and render-blocking CSS, who added it, web fonts, and a CSS minifier.",
        blocks: [
          { p: 'Stat cards (click to jump to the section), “Unused CSS – which files” grouped by 1st/3rd party with who added each file (plugin, theme, cache plugin), “Render-blocking resources” with the delay in ms and the fix, Preload & priority hints, all stylesheets and web fonts.' },
          { p: 'Preload & priority hints has its own tabs: Recommendations (what to preload, give fetchpriority, preconnect, load async or defer), Optimized <head> (a ready <head> block in the right order) and the code for your platform (Shopify Liquid or WordPress).' },
          { example: 'Example: fkcuh.css – Combined by cache plugin – 40.8 KB unused (91%) → enable “Remove unused CSS” in the cache plugin.' },
          { p: '“Fix it: CSS tools” card (sign-in required; the server downloads the page HTML and its stylesheets, up to 25 files):' },
          {
            table: {
              head: ['Tab', 'What it does'],
              rows: [
                ['Critical CSS', 'Builds the small CSS needed for the first screen and gives a ready <head> block: <style id="critical-css">…</style> plus preload/noscript lines that load the full stylesheets without blocking. Choose “First screen: small / normal / large”. Fonts (@font-face) and big embedded images stay in the full CSS; relative url() paths are made absolute. Steps are shown for WordPress (WP Rocket / LiteSpeed / Autoptimize critical-CSS box), Shopify (theme.liquid) or plain HTML. Download critical.css is also available.'],
                ['Remove unused CSS', 'Checks every rule against the page HTML, removes rules that match nothing, minifies and lets you download each cleaned file or all of them as a ZIP (same file names). Kept automatically: :hover/:focus states, ::before/::after, and classes JavaScript usually adds (open, active, sticky, menu, modal, swiper, slick…). “More options”: Always keep (your own class words) and up to 4 other pages that use the same CSS, so the files also work on product/blog/contact pages.'],
              ],
            },
          },
          { list: ['Works without a browser: “first screen” is estimated from the element order (header, menu, hero first).', 'A warning is shown when the page is built by JavaScript (little HTML) – cleaned files are then unreliable.', 'Always keep a backup and test menus, sliders, pop-ups, forms and the cart before replacing the live files; then Retest.', 'Shares the upload limit (30 runs per hour per user) with the font tools and the CLS checker.'] },
          { example: 'Example: theme.css 270 KB → cleaned 72 KB (73% removed); critical CSS 21 KB inlined → render-blocking CSS gone, FCP and LCP drop.' },
          { p: '“Minify CSS” card (sign-in required): “From URL” – paste the link of a .css file or pick one of the stylesheets found in this scan; “Paste code” – paste the CSS. Minify CSS removes spaces, comments and line breaks (csso) and shows original vs minified size, the saving in % and the size after gzip. Options: Maximum compression (also merges duplicate rules and may reorder them – test the page afterwards) and Keep license comments (/*! … */). Copy minified code or Download style.min.css. Up to 5 MB per file; a URL that returns an HTML page is refused.' },
          { example: 'Example: bootstrap.css 281 KB → 233 KB (−17%) – licence comment kept. Upload the .min.css in place of the original and clear the cache.' },
          { p: '“Fix it: Font tools” card (below Web fonts):' },
          {
            table: {
              head: ['Tab', 'What it does'],
              rows: [
                ['Font loading code', 'Built from this scan: preload tags for the 1–2 fonts requested first, font-display: swap for fonts that hide text, preconnect for Google Fonts and a size-adjusted fallback @font-face that stops the text jump when the font swaps in (better CLS).'],
                ['Convert & subset', 'Upload TTF, OTF, WOFF or WOFF2 (up to 4 MB each, 10 at a time) → WOFF2. Keep only the characters you need: Latin, Latin + Latin Extended, Latin + Devanagari (Hindi/Marathi), all characters, or only the text you type. Shows family, weight, style and size before/after; download each file or a ZIP with fonts, fonts.css (@font-face with font-display: swap and unicode-range) and preload.html.'],
                ['Self-host Google Fonts', 'Paste the fonts.googleapis.com URL from your site (found automatically from the scan when present) or family names like “Inter:wght@400;700, Roboto”, choose subsets, and download the WOFF2 files plus ready fonts.css and preload tags as a ZIP. Variable fonts are kept as one file with a weight range. Steps are shown for WordPress (OMGF / Perfmatters / WP Rocket or manual), Shopify and plain HTML.'],
              ],
            },
          },
          { example: 'Example: Arial Bold TTF 967 KB → Latin + Devanagari WOFF2 53 KB (−95%). Inter 400 + 700 from Google → one 47 KB latin file served from your own domain.' },
        ],
      },
      {
        id: 'p-js', title: 'JavaScript Analyzer', path: '/javascript', summary: "Unused, blocking and slow JavaScript, by file and owner, plus a JS minifier.",
        blocks: [
          { p: 'Scripts, JS size, unused JS, execution time and DOM size; unused JavaScript by file and owner; render-blocking scripts; main-thread work breakdown; long tasks; event listeners (full worker only).' },
          { example: 'Example: Google Maps JS 393 KB, 56% unused → load the map only when the visitor clicks it.' },
          { p: '“Minify JS” section (sign-in required): “From URL” – paste the link of a .js file or pick one of the scripts found in this scan; “Paste code” – paste the JavaScript. The server minifies it with terser (removes spaces and comments, shortens variable names, no unsafe changes; ES modules with import/export are detected) and shows original vs minified size, the saving in % and after gzip. Options: Remove console.log, Keep function & class names (for code that looks them up by name), Keep license comments. Copy minified code or Download app.min.js. Syntax errors are shown with line and column. Up to 5 MB per file.' },
          { example: 'Example: jquery.js 285 KB → 87 KB (−69.5%), 84 KB → 30 KB after gzip.' },
        ],
      },
      {
        id: 'p-console', title: 'Console', path: '/console', summary: "JavaScript errors, missing files and browser warnings – with the fix for each.",
        blocks: [
          { p: 'Everything the browser reported while the page loaded: console errors, uncaught exceptions, failed or missing files (404/5xx), deprecated browser features and DevTools issues (mixed content, cookies, CSP). Identical messages from the same file are grouped.' },
          { p: 'Each message shows the file and line, who added the file (plugin, theme, service), why it happens and how to fix it, plus a WordPress or Shopify tip when it applies. Filter by All, Errors, Warnings, Missing files or Browser issues.' },
          { example: 'Example: “Uncaught ReferenceError: jQuery is not defined” at app.js:12 → jQuery was deferred/delayed → exclude jquery from defer/delay in the cache plugin.' },
          { note: 'Only messages that appear during page load are collected; errors that need a click or scroll show up in F12 → Console on the live site.' },
        ],
      },
      {
        id: 'p-network', title: 'Network Analysis', path: '/network', summary: "Server speed, redirects, compression, caching and CDN.",
        blocks: [
          { p: 'Server response time (TTFB) breakdown, redirects, compression (gzip/Brotli), cache headers, CDN detection and the request waterfall. In the waterfall every image request shows a small thumbnail of the image; hover (or focus) it for a larger preview.' },
          { p: 'Page load timeline: a browser loading diagram – a wide HTML band (HTML download → HTML parsing paused while render-blocking CSS/JS loads → HTML parsing) with CSS download, script download + script execution, images and fonts bands below and FCP/LCP markers; totals per type (download time, size, JS execution, HTML/CSS parse time). “Show per-file timeline” lists every file; files marked BLOCKS delay the first paint.' },
          { example: 'Example: 2 redirects (http → https → www) add 400 ms → link directly to the final URL.' },
        ],
      },
      {
        id: 'p-third', title: 'Third-Party Scripts', path: '/third-party', summary: "Cost of analytics, chat, pixels and maps – and how to load them safely.",
        blocks: [
          { p: 'Every external service (analytics, tag managers, pixels, chat, reviews, maps) with its download size and CPU time, and a safe loading strategy (delay until interaction, facade, remove).' },
          { example: 'Example: Tawk.to chat 300 KB, 450 ms CPU → delay until first interaction (Code Generator → Delay / lazy scripts).' },
        ],
      },
      {
        id: 'p-seo', title: 'SEO & Analytics', path: '/seo', summary: "SEO and tracking checks in 12 tabs: on-page checks, tracking verification, site-wide audit, Search Console and real-user history.",
        blocks: [
          { p: 'SEO and tracking checks for the page. Failed and warning checks come first; click a check for the explanation, the fix and code. Results can be exported to Excel with Progress/Owner columns and imported back to track the team’s work.' },
          {
            table: {
              head: ['Inner tab', 'What it checks', 'Example finding'],
              rows: [
                ['All checks', 'Every check below in one list, worst first.', '24 checks: 2 failed, 5 warnings.'],
                ['On-page', 'Title tag, meta description, H1, heading hierarchy, image alt text, descriptive link text, indexable text.', 'Heading hierarchy: h1 → h3 skipped (“Waterfront Rentals”).'],
                ['Indexing & crawl', 'Page indexable (noindex), canonical, language, hreflang, HTTPS & mixed content, mobile viewport, charset & favicon, robots.txt, XML sitemap.', 'Canonical points to http:// instead of https://.'],
                ['Social', 'Open Graph tags (Facebook, LinkedIn, WhatsApp previews) and Twitter/X card.', 'og:image missing – shared links show no picture.'],
                ['Structured data', 'JSON-LD / schema.org blocks found on the page and their types.', 'Organization + WebSite found; no LocalBusiness schema.'],
                ['Analytics & GTM', 'Google Tag Manager, GA4, Consent Mode v2, duplicate GTM snippets, dataLayer usage, other tracking tags.', 'Two GTM containers (GTM-TW78WGJV, GTM-MLRSRZ3) – check for double tracking.'],
                ['Tracking verification', 'Uses the network requests of the scan to prove each tag really works: GTM, GA4, Google Ads, Meta Pixel, Clarity, Hotjar, TikTok, LinkedIn – loaded or not, hits sent (OK/failed), event names, duplicate page_view, Consent Mode state (gcs). The test does not click or accept cookies, so delayed/consent-gated tags show as “Not loaded”.', 'GA4 G-ABC123: page_view sent 2× – gtag.js and GTM both fire it.'],
                ['Broken links', 'Crawls up to 200 links on the page and reports 404/5xx; gives 301 redirect code for your platform.', '/old-offers returns 404 → redirect to /offers.'],
                ['Site audit', 'Click “Run site audit”: reads robots.txt/sitemap.xml (or the home-page links) and checks 25, 50 or 100 pages – missing/duplicate/long titles and descriptions, missing or multiple H1, noindex, canonical to another URL, thin content (<200 words), missing lang, images without alt, missing og:image, slow server (TTFB), errors and redirects. Click an issue for the pages; Export CSV.', 'Duplicate meta description (2) – /about and /contact share the same text.'],
                ['Search Console', 'Google Search Console data for this page and the whole site (last 28 days vs the 28 before): clicks, impressions, CTR, average position, daily chart, search queries, top pages, URL Inspection (indexed?, Google vs your canonical, last crawl, rich results) and sitemaps. Needs the one-time admin setup (GSC_SERVICE_ACCOUNT, GSC_ALLOWED_USERS); only allowed accounts see the data.', 'URL is on Google · 412 clicks (▲ 18%) · top query “savannah rooftop bar”.'],
                ['Real-user history', 'Google CrUX History: weekly 75th-percentile LCP, INP, CLS, FCP and TTFB from real Chrome users for about the last 6 months, mobile or desktop, with good/poor lines. Falls back to the whole website when the page has too few visitors.', 'LCP went from 3.4 s to 2.3 s after the image fix – now Good.'],
                ['Lighthouse SEO', 'Google Lighthouse’s own SEO audits.', 'Links are not crawlable (4 anchors without href).'],
              ],
            },
          },
        ],
      },
      {
        id: 'p-suggestions', title: 'Optimization Suggestions', path: '/suggestions', summary: "All problems as a PageSpeed-style list and as a detailed fix list.",
        blocks: [
          {
            table: {
              head: ['Inner tab', 'What it shows'],
              rows: [
                ['PageSpeed view', 'Insights and Diagnostics exactly like PageSpeed Insights (red/orange/grey, “Est savings”). Click a row to see the affected files, images and elements (with screenshots), a plain “How to fix” and a link to the detailed page. Filter by FCP / LCP / TBT / CLS.'],
                ['Detailed issues', 'SpeedLab’s own issue list with priority, root cause, impact, savings and copy-ready code for your platform. Filter by priority, category, metric; sort by time or byte savings. Includes the Fix checklist (below).'],
                ['Saved', 'Recommendations you saved, with a status (open / in progress / done / dismissed) – a simple fix to-do list.'],
              ],
            },
          },
          { example: 'Example: PageSpeed view → “Render-blocking requests – Est savings of 1,110 ms” → expand → 2 CSS files listed → How to fix → “See render-blocking files”.' },
          { p: 'Fix checklist (Detailed issues): fixes are detected automatically. Every issue the previous scan of the same page and device found that is gone from this scan is listed under “Fixed – verified by the latest scan” with “detected automatically” – you do not have to tick anything. The bar shows “N of M done (X fixed since the last scan)”, a progress bar, “Hide done” and “Retest to verify”.' },
          { p: '“Mark as done” is optional: use it for a fix you applied but have not retested yet (“Hide done” hides those). After the Retest a marked issue that is gone is listed as “you marked it”; one that is still found shows “Marked done · still detected” (clear caches and check the fix). “Clear marked” removes your ticks from the list. Marks are stored in this browser, separately for each page and device.' },
          { example: 'Example: last scan had 30 issues → you fix render-blocking CSS and image sizes → Retest → 28 issues remain and the checklist shows “2 of 30 done (2 fixed since the last scan)” with both listed as ✓ … · detected automatically.' },
        ],
      },
      {
        id: 'p-codegen', title: 'Code Generator', path: '/code-generator', summary: "Ready code for your platform: fixes, delayed scripts, uploads.",
        blocks: [
          {
            table: {
              head: ['Inner tab', 'What it does'],
              rows: [
                ['From scan', 'Fix code for every issue in the scan, for your platform (HTML, Shopify Liquid, WordPress).'],
                ['Platform optimizer', 'Theme-specific placement for Shopify (Dawn, Prestige…) or WordPress (Elementor, Divi… + cache plugin), or JavaScript framework fixes (React, Next.js…).'],
                ['Hosting & plugins', 'Detects your hosting from the server response headers and recommends the matching cache/CDN settings and plugins.'],
                ['Delay / lazy scripts', 'Enter GTM/GA4/Pixel/chat/maps IDs and when each should load; get one <script> block per script plus HTML, JavaScript (.js file), WordPress or Shopify code.'],
                ['JavaScript generator', 'Paste any snippet (<script> tags or plain JavaScript) on the left and choose when it runs: first user interaction (tick the events – pointerdown, keydown, touchstart, scroll, mousemove, wheel, click – plus a fallback in ms, 0 = never), a fixed delay after load, browser idle, right after load, or when an element (CSS selector) scrolls into view. The right side gives standalone code – no SpeedLab library or SpeedLabDelay needed – as an HTML <script> or a .js file, with where to add it. External files load in their original order before the inline code that needs them, and inline code runs in the global scope like the original (gtag, dataLayer keep working). Warnings for document.write, JSON-LD and non-script HTML.'],
                ['Upload project', 'Upload a .zip, files or a whole folder (HTML, Liquid, PHP, CSS, JS, images). SpeedLab proposes changes (minified CSS/JS, optimised images, markup fixes); you approve them and download the optimised project. Uploaded code is never executed.'],
              ],
            },
          },
          { note: 'Only the tabs and code for the scanned site’s platform are shown: a Shopify store gets Shopify code, a WordPress site gets WordPress code. Any other site (custom, React/Next.js, Wix… or platform not detected) gets no Shopify or WordPress tabs at all – only HTML / JavaScript code.' },
        ],
      },
      {
        id: 'p-history', title: 'Scan History', path: '/history', summary: "All saved scans; compare two scans before and after a fix.",
        blocks: [
          { p: 'All saved scans. Tick scans (or use the header checkbox to select all on the page) – the selection bar offers Compare (exactly 2), Delete selected and Clear selection. The comparison shows which scan is Before and which is After, with its device (Mobile / Desktop), date and performance score, and warns when mobile is compared with desktop.' },
          { p: 'By default the list shows only the website selected in the header (e.g. relevancerecovery.com, with or without www). Choose a project, click a project’s history icon, or type a URL to switch website; “Show all websites” lists every scan. Website projects are shown at the top (also on the Projects page).' },
          { example: 'Example: before LCP 4.1 s → after 2.3 s (−44%), images 2.1 MB → 0.9 MB.' },
          { note: 'Automatic cleanup: SpeedLab keeps the newest 50 scans of each page per device (e.g. the 50 latest mobile scans of example.com/). When a new scan is saved, older ones of that same page and device are deleted, so the database never fills up. Scans used by a saved PDF report are never deleted. The number can be changed with SCAN_KEEP_PER_PAGE (0 = keep everything).' },
        ],
      },
      {
        id: 'p-reports', title: 'Reports', path: '/reports', summary: "Client-ready PDF reports – mobile and desktop together.",
        blocks: [
          { p: 'Download a client-ready PDF report. Choose “Mobile + Desktop” to put both devices in one report, or “Only this scan” for a single device (with optional before/after comparison).' },
          { list: ['Cover with score gauges and verdict (Fast / Average / Slow).', 'Metric cards with what each metric means and its target.', 'What is already good and what to fix first (why / how / saving).', 'Images, render-blocking and unused CSS/JS, third parties, all issues and a glossary.'] },
        ],
      },
      {
        id: 'p-settings', title: 'Settings', path: '/settings', summary: "Appearance, defaults, account, system status and this documentation.",
        blocks: [
          { p: 'Tab “General”: appearance (light/dark/system), Install as an app, default device for scans, account (sign in/out), system status (which engines are available) and clearing local data.' },
          { p: 'Tab “Documentation”: this document, with a PDF download.' },
        ],
      },
    ],
  },
  {
    id: 'metrics',
    title: 'Metrics explained',
    blocks: [
      {
        table: {
          head: ['Metric', 'Meaning', 'Good'],
          rows: [
            ['FCP – First Contentful Paint', 'How fast the first thing appears on screen.', 'under 1.8 s'],
            ['LCP – Largest Contentful Paint', 'How fast the main content (biggest image or text) appears.', 'under 2.5 s'],
            ['CLS – Cumulative Layout Shift', 'How much the page jumps around while loading.', 'under 0.1'],
            ['INP – Interaction to Next Paint', 'How fast the page reacts to taps and clicks (real users only).', 'under 200 ms'],
            ['TBT – Total Blocking Time', 'How long JavaScript freezes the page (lab substitute for INP).', 'under 200 ms'],
            ['Speed Index', 'How quickly the page looks complete while loading.', 'under 3.4 s'],
            ['TTFB – Time to First Byte', 'How fast the server starts sending the page.', 'under 800 ms'],
          ],
        },
      },
    ],
  },
  {
    id: 'config',
    title: 'Configuration, limits and accounts',
    blocks: [
      {
        table: {
          head: ['Setting', 'Where', 'Purpose'],
          rows: [
            ['PAGESPEED_API_KEY', 'Vercel → Settings → Environment Variables (and .env locally)', 'Google PageSpeed Insights / CrUX quota. Without it scans hit the small anonymous quota (HTTP 429).'],
            ['SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY', 'Vercel (server) / worker', 'Database access for the API and worker.'],
            ['VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY', 'Vercel (build)', 'Login in the browser.'],
            ['WORKER_URL, WORKER_SECRET', 'Vercel + worker', 'Connect the full Docker worker (enables Playwright).'],
            ['SCAN_RATE_LIMIT (100/h)', 'Vercel', 'Scans per user per hour.'],
            ['IMAGE_RATE_LIMIT (200/h)', 'Vercel', 'Image conversions per user per hour.'],
            ['MINIFY_RATE_LIMIT (120/h)', 'Vercel', 'Minify CSS / Minify JS requests per hour (files up to 5 MB).'],
            ['UPLOAD_RATE_LIMIT (30/h)', 'Vercel', 'Project uploads, broken-link checks, CSS tools, font tools and the CLS checker – per hour.'],
            ['SCAN_KEEP_PER_PAGE', 'Vercel (optional)', 'Auto-cleanup of Scan History: how many scans to keep per page and device (default 50; 0 = keep all). Older scans are deleted after each new scan; scans used by saved PDF reports are kept. Keeps the Supabase database (500 MB on the free plan) from filling up.'],
            ['CRON_SECRET', 'Vercel', 'Required for automatic scans: protects /api/cron/auto-scan (Vercel Cron sends it automatically).'],
            ['SMTP_USER, SMTP_PASS', 'Vercel', 'Alert emails through Gmail (or another SMTP server): SMTP_USER = the Gmail address, SMTP_PASS = a Google “App Password” (16 letters; needs 2-Step Verification). Can email any address, no domain needed (about 500 emails/day). Used first when set. Optional: SMTP_HOST (default smtp.gmail.com), SMTP_PORT (587), SMTP_FROM.'],
            ['RESEND_API_KEY', 'Vercel', 'Alternative: sends alert emails through Resend. Without a verified domain Resend only delivers to the Resend account’s own email. Without SMTP and Resend, alerts are only shown in the app.'],
            ['ALERT_EMAIL_FROM', 'Vercel', 'Resend sender, e.g. “SpeedLab <alerts@your-domain.com>” (domain verified in Resend). Default onboarding@resend.dev.'],
            ['GSC_SERVICE_ACCOUNT', 'Vercel', 'Google Search Console tab: the whole JSON key of a Google Cloud service account (Search Console API enabled). Add the service account email as a Restricted user to each Search Console property. Never paste it in chat or commit it.'],
            ['GSC_ALLOWED_USERS', 'Vercel', 'Comma-separated login emails allowed to see Search Console data (everyone else gets “not allowed”). The real-user history (CrUX) tab uses PAGESPEED_API_KEY (or CRUX_API_KEY).'],
            ['APP_URL', 'Vercel (optional)', 'Website address used for links in emails (default: the Vercel production URL).'],
          ],
        },
      },
      { list: ['Secrets go in Vercel environment variables or a local .env file – never in .env.example or the code (they would be published on GitHub).', 'Automatic scans need the database tables from supabase/migrations/2026-12-11_auto_scan_alerts.sql (run it once in the Supabase SQL editor). On the Vercel Hobby plan the cron job runs once a day; it scans up to about 4 projects per run (the rest run the next day).', 'Password reset: Sign in → “Forgot password?” → email link → /reset-password.', 'Social login buttons (Google, GitHub, Microsoft) appear automatically once the provider is enabled in Supabase → Authentication → Sign In / Providers.'] },
    ],
  },
  {
    id: 'faq',
    title: 'FAQ',
    blocks: [
      {
        table: {
          head: ['Question', 'Answer'],
          rows: [
            ['Why is my score different from PageSpeed Insights?', 'Lab tests vary between runs (network, server load). Scan 2–3 times and compare trends, not single numbers.'],
            ['Why does a page say “Position unknown” or “Browser inspection unavailable”?', 'The site runs in Lite mode on Vercel; that data needs the full Docker worker.'],
            ['Why did I not receive the sign-in / reset email?', 'Supabase’s free mailer sends ~2 emails per hour. Use password sign-in, or connect your own SMTP in Supabase.'],
            ['How do I deploy changes?', 'Push to GitHub “main” – Vercel deploys automatically in 1–2 minutes. Hard-refresh the browser (Ctrl+Shift+R) to see them.'],
            ['Can I install it as an app?', 'Yes. SpeedLab Pro is an installable web app (PWA). Click “Install app” in the header or Settings → General, or use the browser: Chrome/Edge install icon in the address bar, Android “Add to Home screen”, iPhone Safari Share → “Add to Home Screen”. It then opens from a desktop / home-screen icon in its own window and always loads the latest deploy.'],
            ['Does it use AI?', 'No. Results are measured (Lighthouse, CrUX, Sharp) and analysed with fixed rules, so they are repeatable and explainable.'],
          ],
        },
      },
    ],
  },
];

/** Flat list of sections (pages are children of “Pages and tabs”) for the table of contents. */
export function docsOutline() {
  return DOCS.flatMap((s) => [{ id: s.id, title: s.title, level: 1 }, ...(s.children || []).map((c) => ({ id: c.id, title: c.title, level: 2 }))]);
}
