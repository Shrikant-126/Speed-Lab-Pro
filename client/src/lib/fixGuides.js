// Step-by-step "how to do it" guides for the fixes in "Why is each metric slow?".
// Returns { steps: string[], code: {title, language, code}[], links: {label, to}[] } for one culprit,
// tailored to the site's platform (WordPress / Shopify / plain HTML) and filled with the real file.

const fileOf = (u) => {
  try {
    return decodeURIComponent(new URL(u).pathname.split('/').pop() || u);
  } catch {
    return String(u || '').split('/').pop();
  }
};
const isUrl = (u) => /^https?:\/\//i.test(u || '');
const isCacheFile = (u) => /\/wp-content\/cache\/|\/cache\/min\/|\/litespeed\/|\/autoptimize\/|\/wp-rocket\//i.test(u || '');
const wpHandleHint = (kind) =>
  `Find the handle: open your page, right-click → View page source, search for the file name. The tag looks like <${kind === 'css' ? 'link' : 'script'} id="HANDLE-${kind}" …> – HANDLE (without “-${kind}”) is what you use below.`;

function renderBlockingCss(url, platform) {
  const file = fileOf(url);
  if (platform === 'wordpress') {
    if (isCacheFile(url)) {
      return {
        steps: [
          `This file (${file}) is created by your cache/optimisation plugin, so change the plugin's settings instead of code.`,
          'WP Rocket: Settings → File Optimization → CSS Files → turn on “Optimize CSS delivery” (Remove Unused CSS, or Load CSS asynchronously).',
          'LiteSpeed Cache: Page Optimization → CSS Settings → “Load CSS Asynchronously” = ON and “Generate Critical CSS” = ON.',
          'Autoptimize: Settings → CSS Options → “Eliminate render-blocking CSS” (Inline and Defer CSS) and paste critical CSS.',
          'Save, clear the plugin cache, then press Retest in SpeedLab and check the design.',
        ],
        code: [],
        links: [{ label: 'Generate critical CSS', to: '/css#css-tools' }, { label: 'See all render-blocking files', to: '/css#css-render-blocking' }],
      };
    }
    return {
      steps: [
        wpHandleHint('css'),
        'Easiest: in WP Rocket / LiteSpeed / Autoptimize turn on “Load CSS asynchronously” + critical CSS (see the plugin names above).',
        'Or with code: add the snippet to your child theme’s functions.php (or the Code Snippets plugin) and replace HANDLE.',
        'Keep CSS needed for the first screen (header, hero) loaded normally – load only below-the-fold styles this way, or inline critical CSS.',
        'Clear caches and Retest.',
      ],
      code: [
        {
          title: 'functions.php – load one stylesheet without blocking',
          language: 'php',
          code: `add_filter( 'style_loader_tag', function ( $tag, $handle ) {
	if ( 'HANDLE' !== $handle || is_admin() ) {   // HANDLE = id of the <link> without "-css"
		return $tag;
	}
	$async = str_replace( "media='all'", "media='print' onload=\\"this.media='all'\\"", $tag );
	return $async . '<noscript>' . $tag . '</noscript>';
}, 10, 2 );`,
        },
      ],
      links: [{ label: 'Generate critical CSS', to: '/css#css-tools' }],
    };
  }
  if (platform === 'shopify') {
    return {
      steps: [
        'Online Store → Themes → … → Edit code → open layout/theme.liquid.',
        `Find the line that loads ${file} (usually {{ '${file}' | asset_url | stylesheet_tag }}).`,
        'Replace it with the “After” code so it loads without blocking. Keep base.css (or the theme’s main CSS) as it is if it styles the first screen.',
        'Save, open the store in a private window to check the design, then Retest.',
      ],
      code: [
        { title: 'Before', language: 'liquid', code: `{{ '${file}' | asset_url | stylesheet_tag }}` },
        { title: 'After', language: 'liquid', code: `<link rel="stylesheet" href="{{ '${file}' | asset_url }}" media="print" onload="this.media='all'">\n<noscript>{{ '${file}' | asset_url | stylesheet_tag }}</noscript>` },
      ],
      links: [],
    };
  }
  return {
    steps: [
      'Open the HTML template that contains the <link> for this file (usually in <head>).',
      'Copy the CSS needed for the first screen into a <style> block in <head> (critical CSS – the “critical” npm package can extract it).',
      'Load the full file without blocking using the “After” code.',
    ],
    code: [
      { title: 'Before', language: 'html', code: `<link rel="stylesheet" href="${url}">` },
      { title: 'After', language: 'html', code: `<style>/* critical, above-the-fold CSS here */</style>\n<link rel="stylesheet" href="${url}" media="print" onload="this.media='all'">\n<noscript><link rel="stylesheet" href="${url}"></noscript>` },
    ],
    links: [{ label: 'Generate critical CSS', to: '/css#css-tools' }, { label: 'See all render-blocking files', to: '/css#css-render-blocking' }],
  };
}

function renderBlockingJs(url, platform) {
  const file = fileOf(url);
  const isJquery = /jquery(\.min)?\.js/i.test(file);
  const jqNote = isJquery ? 'This is jQuery: defer it only if no inline <script> on the page uses jQuery/$ before it loads – otherwise those scripts break. Test sliders, menus and forms.' : null;
  if (platform === 'wordpress') {
    return {
      steps: [
        isJquery ? 'jQuery’s WordPress handle is “jquery-core” (already filled in below).' : wpHandleHint('js'),
        jqNote,
        'Easiest: WP Rocket → File Optimization → “Load JavaScript deferred”, or LiteSpeed → Page Optimization → JS Settings → “Load JS Deferred” = Deferred.',
        'Or with code (WordPress 6.3+): add the snippet to functions.php / Code Snippets and replace HANDLE.',
        'Clear caches and Retest; check menus, sliders and forms.',
      ].filter(Boolean),
      code: [
        {
          title: 'functions.php – defer one script',
          language: 'php',
          code: isJquery
            ? `add_action( 'wp_enqueue_scripts', function () {
	wp_script_add_data( 'jquery-core', 'strategy', 'defer' );   // WordPress' handle for jquery.min.js
}, 99 );`
            : `add_action( 'wp_enqueue_scripts', function () {
	wp_script_add_data( 'HANDLE', 'strategy', 'defer' );   // HANDLE = id of the <script> without "-js"
}, 99 );`,
        },
      ],
      links: [{ label: 'Delay / lazy-load third-party scripts', to: '/code-generator?tab=delay' }],
    };
  }
  if (platform === 'shopify') {
    return {
      steps: [
        'Edit code → open layout/theme.liquid (or the section/snippet that loads this file).',
        `Find the <script> that loads ${file} and add defer to it.`,
        'Save and test add-to-cart, menus and the product page, then Retest.',
      ],
      code: [
        { title: 'Before', language: 'liquid', code: `<script src="{{ '${file}' | asset_url }}"></script>` },
        { title: 'After', language: 'liquid', code: `<script src="{{ '${file}' | asset_url }}" defer="defer"></script>` },
      ],
      links: [],
    };
  }
  return {
    steps: [jqNote, 'Add defer to the <script> tag (keeps the order of scripts, runs after the HTML is parsed).', 'If the script is not needed for the first screen (chat, analytics), delay it until user interaction instead.'].filter(Boolean),
    code: [
      { title: 'Before', language: 'html', code: `<script src="${url}"></script>` },
      { title: 'After', language: 'html', code: `<script src="${url}" defer></script>` },
    ],
    links: [{ label: 'Delay third-party scripts', to: '/code-generator?tab=delay' }],
  };
}

function fontDisplay(url, platform) {
  const google = /fonts\.(googleapis|gstatic)\.com/i.test(url || '');
  return {
    steps: [
      google ? 'This font comes from Google Fonts: add &display=swap to the Google Fonts URL.' : 'Find the @font-face rule for this font in your CSS.',
      'Add font-display: swap so text is shown immediately in a fallback font.',
      platform === 'wordpress' ? 'Elementor: Settings → Advanced → “Google Fonts Load” = Swap. WP Rocket/LiteSpeed also have “Optimize Google Fonts / display swap”.' : null,
      platform === 'shopify' ? 'Shopify theme fonts already use font_face with font_display: "swap" – check custom @font-face rules in your CSS assets.' : null,
      'Optionally preload the 1–2 fonts used above the fold.',
    ].filter(Boolean),
    code: [
      google
        ? { title: 'Google Fonts link', language: 'html', code: '<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&display=swap" rel="stylesheet">' }
        : { title: '@font-face', language: 'css', code: `@font-face {\n  font-family: 'YourFont';\n  src: url('${isUrl(url) ? url : 'your-font.woff2'}') format('woff2');\n  font-display: swap;\n}` },
    ],
    links: [{ label: 'Font tools (convert, self-host, preload code)', to: '/css#font-tools' }],
  };
}

function lcpGuide(item, platform) {
  const img = item.related?.[0];
  const steps = [
    'Make sure the hero/LCP image is a normal <img> in the HTML (not a CSS background or added by JavaScript).',
    'Do not lazy-load it: remove loading="lazy" and add fetchpriority="high".',
    'Serve a correctly sized WebP/AVIF file (Image Optimizer shows the right size and can create it).',
    platform === 'shopify' ? 'Shopify: in the hero section use image_tag with loading: "eager" and fetchpriority: "high".' : null,
  ].filter(Boolean);
  const code = [
    { title: 'HTML', language: 'html', code: `<img src="${img || 'hero.webp'}" width="1200" height="800" fetchpriority="high" loading="eager" decoding="async" alt="">` },
  ];
  if (platform === 'shopify') code.push({ title: 'Shopify section', language: 'liquid', code: "{{ section.settings.image | image_url: width: 1500 | image_tag: loading: 'eager', fetchpriority: 'high', widths: '600, 900, 1200, 1500' }}" });
  else if (img) code.push({ title: '<head> preload (if it is a CSS background)', language: 'html', code: `<link rel="preload" as="image" href="${img}" fetchpriority="high">` });
  return { steps, code, links: [{ label: 'Open LCP Analysis', to: '/lcp' }, { label: 'Open Image Optimizer', to: '/images' }] };
}

function clsGuide(item) {
  const c = item.cause || '';
  if (/width\/height/i.test(c)) {
    return {
      steps: ['Add width and height attributes with the image’s real size (CSS can still make it responsive).', 'Or give its container a CSS aspect-ratio.'],
      code: [{ title: 'HTML', language: 'html', code: '<img src="photo.webp" width="800" height="600" alt="" style="height:auto;max-width:100%">' }],
      links: [{ label: 'Get the fixed tags with real sizes (CLS debugger)', to: '/core-web-vitals#cls-tools' }],
    };
  }
  if (/font/i.test(c)) {
    return {
      steps: ['Preload the font used above the fold.', 'Use font-display: optional, or a size-adjusted fallback so the text does not jump when the font arrives.'],
      code: [{ title: 'CSS', language: 'css', code: "@font-face {\n  font-family: 'YourFont Fallback';\n  src: local('Arial');\n  size-adjust: 105%;\n  ascent-override: 92%;\n}\nbody { font-family: 'YourFont', 'YourFont Fallback', sans-serif; }" }],
      links: [{ label: 'Font tools – preload & fallback code', to: '/css#font-tools' }],
    };
  }
  if (/popup/i.test(c)) {
    return {
      steps: ['Show the popup as a fixed overlay that never pushes page content.', 'Animate it with opacity/transform, and open it after user interaction or a delay instead of during load.'],
      code: [{ title: 'CSS', language: 'css', code: '.popup { position: fixed; inset: auto 16px 16px auto; transform: translateY(20px); opacity: 0; transition: transform .3s, opacity .3s; }\n.popup.is-open { transform: none; opacity: 1; }' }],
      links: [{ label: 'Open the shift map', to: '/core-web-vitals#cls-tools' }],
    };
  }
  if (/animation/i.test(c)) {
    return {
      steps: ['Animate only transform and opacity – never top, left, height, width or margin.'],
      code: [{ title: 'CSS', language: 'css', code: '/* before */ .box { transition: top .3s; }\n/* after  */ .box { transition: transform .3s; } .box.moved { transform: translateY(20px); }' }],
      links: [{ label: 'Open the shift map', to: '/core-web-vitals#cls-tools' }],
    };
  }
  return {
    steps: ['Find the element that appears or grows late (banner, slider, reviews/app widget, announcement bar).', 'Reserve its space from the start with a fixed min-height (or aspect-ratio), or render it in the initial HTML.'],
    code: [{ title: 'CSS', language: 'css', code: '.announcement-bar, .hero-slider, .reviews-widget {\n  min-height: 48px; /* use the element’s real height */\n}' }],
    links: [{ label: 'Open the shift map', to: '/core-web-vitals#cls-tools' }],
  };
}

function ttfbGuide(item, platform) {
  if (/redirect/i.test(item.cause || '')) {
    return {
      steps: ['Use the final URL everywhere (https + www or non-www + trailing slash) in menus, ads and links.', 'Make the redirect a single hop (http → final https URL) on the server/CDN.'],
      code: [{ title: '.htaccess – one redirect to https://www', language: 'apache', code: 'RewriteEngine On\nRewriteCond %{HTTPS} off [OR]\nRewriteCond %{HTTP_HOST} !^www\\. [NC]\nRewriteRule ^ https://www.example.com%{REQUEST_URI} [L,R=301]' }],
      links: [{ label: 'Open Network Analysis', to: '/network' }],
    };
  }
  return {
    steps: [
      platform === 'wordpress' ? 'Turn on full-page caching (WP Rocket, LiteSpeed Cache or your host’s cache) and a CDN (e.g. Cloudflare APO).' : 'Serve cached HTML from a CDN edge and enable page caching.',
      'Enable Brotli or gzip compression for HTML.',
      'Reduce server work: fewer plugins/apps on the page, no heavy queries on every request; upgrade slow hosting.',
    ],
    code: [],
    links: [{ label: 'Open Network Analysis', to: '/network' }, { label: 'Hosting & plugin advice', to: '/code-generator?tab=hosting' }],
  };
}

function tbtGuide(item) {
  return {
    steps: [
      `Find what loads ${isUrl(item.title) ? fileOf(item.title) : 'this script'} (a plugin, app or tracking tag).`,
      'If it is not needed for the first screen (chat, analytics, pixels, maps): delay it until the first user interaction.',
      'Otherwise load it with defer, remove it on pages that do not need it, or replace it with a lighter alternative.',
    ],
    code: [],
    links: [{ label: 'Delay / lazy scripts (generate the code)', to: '/code-generator?tab=delay' }, { label: 'Open JavaScript Analyzer', to: '/javascript' }],
  };
}

export function fixGuide(item, metric, platform) {
  const c = item.cause || '';
  if (/Render-blocking stylesheet/i.test(c)) return renderBlockingCss(item.title, platform);
  if (/Render-blocking script/i.test(c)) return renderBlockingJs(item.title, platform);
  if (/font-display/i.test(c)) return fontDisplay(item.title, platform);
  if (metric === 'lcp') return lcpGuide(item, platform);
  if (metric === 'cls') return clsGuide(item);
  if (metric === 'ttfb') return ttfbGuide(item, platform);
  if (metric === 'tbt') return tbtGuide(item);
  return null;
}
