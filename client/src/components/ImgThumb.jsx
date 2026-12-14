// Small image thumbnail (loaded straight from the website) with a larger preview on hover/focus.
// The preview is rendered in a portal so cards with overflow/transform never clip it.
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { ImageOff } from 'lucide-react';
import { cx } from './ui.jsx';

export default function ImgThumb({ src, size = 24, className }) {
  const [failed, setFailed] = useState(false);
  const [pos, setPos] = useState(null);
  if (!src || !/^https?:\/\//i.test(src)) return null;

  const show = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const w = 220;
    const left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8);
    const below = r.bottom + 8 + 220 < window.innerHeight;
    setPos({ left, top: below ? r.bottom + 6 : undefined, bottom: below ? undefined : window.innerHeight - r.top + 6 });
  };

  return (
    <>
      <span
        className={cx('inline-flex shrink-0 items-center justify-center overflow-hidden rounded border border-slate-200 bg-slate-100 align-middle dark:border-white/10 dark:bg-slate-800', className)}
        style={{ width: size, height: size }}
        onMouseEnter={show}
        onMouseLeave={() => setPos(null)}
        onFocus={show}
        onBlur={() => setPos(null)}
        tabIndex={0}
        aria-label="Image preview"
      >
        {failed ? (
          <ImageOff size={Math.round(size * 0.55)} className="text-slate-400" />
        ) : (
          <img src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="h-full w-full object-cover" />
        )}
      </span>
      {pos && !failed &&
        createPortal(
          <div
            className="pointer-events-none fixed z-[100] rounded-lg border border-slate-200 bg-white p-1.5 shadow-xl dark:border-white/10 dark:bg-slate-900"
            style={{ left: pos.left, top: pos.top, bottom: pos.bottom }}
          >
            <img src={src} alt="" referrerPolicy="no-referrer" className="block max-h-[200px] max-w-[208px] object-contain" style={{ background: 'repeating-conic-gradient(#e5e7eb 0% 25%, #fff 0% 50%) 50% / 12px 12px' }} />
          </div>,
          document.body,
        )}
    </>
  );
}
