// Analyzer hero headline: alternates every minute between the original headline and
// "Test your website speed …", whose highlighted site type rotates (WordPress, Shopify, …).
// Both versions share one grid cell so the form below never jumps.
import { useEffect, useState } from 'react';

const SITE_TYPES = ['WordPress', 'Shopify', 'e-commerce', 'WooCommerce', 'business', 'blog', 'landing page', 'React / Next.js'];
const SWITCH_MS = 60_000;
const WORD_MS = 2_500;

const reduceMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export default function HeroHeadline() {
  const [variant, setVariant] = useState(0);
  const [word, setWord] = useState(0);
  const [wordVisible, setWordVisible] = useState(true);

  useEffect(() => {
    const t = setInterval(() => setVariant((v) => (v + 1) % 2), SWITCH_MS);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (variant !== 1) return undefined;
    const still = reduceMotion();
    let hide;
    const t = setInterval(() => {
      if (still) {
        setWord((w) => (w + 1) % SITE_TYPES.length);
        return;
      }
      setWordVisible(false);
      hide = setTimeout(() => {
        setWord((w) => (w + 1) % SITE_TYPES.length);
        setWordVisible(true);
      }, 250);
    }, WORD_MS);
    return () => {
      clearInterval(t);
      clearTimeout(hide);
    };
  }, [variant]);

  const layer = (i) => `col-start-1 row-start-1 transition-opacity duration-700 ${variant === i ? 'opacity-100' : 'pointer-events-none opacity-0'}`;

  return (
    <div className="grid">
      <div className={layer(0)} aria-hidden={variant !== 0}>
        <h1 className="mt-4 text-3xl font-extrabold leading-tight tracking-tight sm:text-[42px]">
          How fast is your website <span className="bg-gradient-to-r from-brand-200 via-brand-300 to-teal-200 bg-clip-text text-transparent">really?</span>
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/75 sm:text-base">
          Get real Core Web Vitals, an exact LCP breakdown, and prioritised fixes with ready-to-paste HTML, CSS, JavaScript, Shopify Liquid and WordPress code.
        </p>
      </div>
      <div className={layer(1)} aria-hidden={variant !== 1}>
        <h1 className="mt-4 text-3xl font-extrabold leading-tight tracking-tight sm:text-[42px]">Test your website speed</h1>
        <p className="mt-1 text-xl font-bold leading-tight sm:text-[28px]">
          <span className="bg-gradient-to-r from-brand-200 via-brand-300 to-teal-200 bg-clip-text text-transparent">Find out why it’s slow. Then fix it.</span>
        </p>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/75 sm:text-base">
          SpeedLab Pro tests your{' '}
          <span
            className={`inline-block font-semibold text-brand-300 transition-all duration-200 ${wordVisible ? 'translate-y-0 opacity-100' : '-translate-y-1 opacity-0'}`}
          >
            {SITE_TYPES[word]}
          </span>{' '}
          website’s speed and performance and shows you exactly how to optimize it.
        </p>
      </div>
    </div>
  );
}
