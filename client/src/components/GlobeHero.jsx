// Decorative rotating dotted globe for the Analyzer hero: land dots, and curved arcs that jump
// between cities with a small label on arrival. Drag with mouse or finger to rotate it.
// Pure canvas, no libraries; pauses when hidden.
import { useEffect, useRef } from 'react';

// Land mask: one row per latitude band (from -58° every 2.6°): [dotsInRow, start, length, start, length, …]
// Generated once from a global land mask (coarse grid), run-length encoded.
const LAND = [[73],[79,24,1],[84],[89,26,2],[93,27,3],[98,29,2,94,2],[102,30,3,92,1],[106,31,4,104,1],[110,32,6,98,3,108,1],[114,34,6,94,1,101,4],[117,35,7,64,4,96,4,101,7],[121,37,7,66,5,99,13],[124,38,7,67,6,101,14],[126,38,9,68,7,78,2,103,13],[129,39,11,69,8,80,2,106,12],[131,40,11,70,9,82,1,110,9],[133,39,13,71,10,83,2,113,4,119,1],[134,39,13,72,10,85,1,115,3],[136,39,15,73,10],[137,39,16,74,9,114,1,116,1,122,1,124,1],[138,38,18,74,10,120,1,122,5,128,1],[138,38,16,73,11,108,2,113,1,115,1,117,1,120,4],[138,38,12,72,13,107,2,111,3,119,1],[138,39,11,73,13,107,2,112,2],[138,39,10,71,16,106,1,108,1,113,1],[137,39,7,64,23,99,1,106,1,116,1],[137,36,1,40,5,63,25,98,1,108,1],[135,35,1,40,1,61,23,96,1,104,1,106,2,112,1,114,1],[134,33,3,61,21,83,3,95,2,103,5],[132,29,5,60,20,82,4,93,3,101,4,110,1],[130,27,3,32,1,37,1,59,19,80,6,91,5,99,4],[128,26,3,34,2,58,19,78,7,89,16],[125,25,4,34,1,57,23,86,18],[122,22,1,24,4,33,1,57,15,73,5,79,23],[119,21,12,56,43],[116,20,12,55,7,69,28,100,1],[113,18,15,56,4,68,26,96,1,99,2],[109,17,14,52,2,63,27,92,1],[105,16,15,50,3,57,3,61,29,93,1],[101,16,15,48,4,53,1,55,3,62,26,90,1],[96,15,16,48,8,58,27],[92,15,13,29,1,31,1,45,37],[87,13,16,42,35],[82,11,11,23,4,39,2,43,29,73,1],[77,4,1,10,10,22,3,37,1,40,2,43,25,72,1],[71,4,1,8,9,20,2,38,1,40,24,65,1,67,1],[66,3,13,19,1,24,1,34,2,37,28],[60,3,12,18,1,21,2,26,1,32,28],[55,0,1,3,12,16,2,19,3,30,2,33,5,39,16],[49,2,6,9,1,11,1,14,1,18,3,27,2,35,11,48,1],[43,6,3,11,2,15,4,30,7,38,1],[37,8,2,13,4,24,1,27,3],[31,5,2,8,6,24,1],[25,6,5]];

const CITIES = [
  ['Miami, US', 25.8, -80.2], ['New York, US', 40.7, -74.0], ['San Francisco, US', 37.8, -122.4], ['Toronto, CA', 43.7, -79.4],
  ['São Paulo, BR', -23.5, -46.6], ['London, UK', 51.5, -0.1], ['Berlin, DE', 52.5, 13.4], ['Paris, FR', 48.9, 2.35],
  ['Dubai, AE', 25.2, 55.3], ['Mumbai, IN', 19.1, 72.9], ['Delhi, IN', 28.6, 77.2], ['Bengaluru, IN', 12.97, 77.6],
  ['Singapore, SG', 1.35, 103.8], ['Tokyo, JP', 35.7, 139.7], ['Sydney, AU', -33.9, 151.2], ['Lagos, NG', 6.5, 3.4],
];
const METRIC_TAGS = ['LCP check', 'CLS check', 'Speed scan', 'Mobile test', 'Desktop test', 'INP check'];

const RAD = Math.PI / 180;
const toVec = (lat, lon) => {
  const la = lat * RAD;
  const lo = lon * RAD;
  return [Math.cos(la) * Math.sin(lo), Math.sin(la), Math.cos(la) * Math.cos(lo)];
};

const LAND_POINTS = (() => {
  const pts = [];
  LAND.forEach((row, r) => {
    const lat = -58 + r * 2.6;
    const n = row[0];
    for (let k = 1; k < row.length; k += 2) {
      for (let i = row[k]; i < row[k] + row[k + 1]; i += 1) pts.push(toVec(lat, -180 + ((i + 0.5) * 360) / n));
    }
  });
  return pts;
})();

/** Rotate a unit vector by spin (around Y) and tilt (around X). */
function rotate([x, y, z], spin, tilt) {
  const cs = Math.cos(spin);
  const ss = Math.sin(spin);
  const x1 = x * cs + z * ss;
  const z1 = -x * ss + z * cs;
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  return [x1, y * ct - z1 * st, y * st + z1 * ct];
}

function slerp(a, b, t) {
  const dot = Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
  const om = Math.acos(dot);
  if (om < 1e-4) return a;
  const s = Math.sin(om);
  const k1 = Math.sin((1 - t) * om) / s;
  const k2 = Math.sin(t * om) / s;
  return [a[0] * k1 + b[0] * k2, a[1] * k1 + b[1] * k2, a[2] * k1 + b[2] * k2];
}

export default function GlobeHero({ className = '' }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let w = 0;
    let h = 0;
    let dpr = 1;
    let raf = 0;
    let visible = true;
    let spin = -1.2;
    let tilt = 0.38;
    // Drag to rotate (mouse / touch / pen) with a little inertia afterwards.
    let dragging = false;
    let px = 0;
    let py = 0;
    let vel = 0;
    const ARC_GROW = 2.2;
    const ARC_END = 4.6;
    const arcs = [];
    let lastSpawn = 0;
    let last = performance.now();

    const resize = () => {
      const r = canvas.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = r.width;
      h = r.height;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const pickPair = () => {
      // Prefer cities on the visible side so the arc is seen.
      const front = CITIES.filter(([, la, lo]) => rotate(toVec(la, lo), spin + 0.5, tilt)[2] > 0.15);
      const pool = front.length >= 2 ? front : CITIES;
      const a = pool[Math.floor(Math.random() * pool.length)];
      let b = pool[Math.floor(Math.random() * pool.length)];
      for (let i = 0; b === a && i < 5; i += 1) b = pool[Math.floor(Math.random() * pool.length)];
      return [a, b];
    };

    const draw = (now) => {
      const dt = Math.min(64, now - last);
      last = now;
      if (!dragging) {
        if (Math.abs(vel) > 0.00002) {
          spin += vel * dt;
          vel *= Math.pow(0.94, dt / 16);
        } else if (!reduce) spin += dt * 0.00012;
      }
      const R = Math.min(w, h) * 0.46;
      const cx = w * 0.56;
      const cy = h * 0.5;
      ctx.clearRect(0, 0, w, h);

      // glow behind the globe
      const g = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 1.15);
      g.addColorStop(0, 'rgba(194,238,42,0.10)');
      g.addColorStop(1, 'rgba(194,238,42,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 1.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(194,238,42,0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.stroke();

      // land dots
      for (const p of LAND_POINTS) {
        const [x, y, z] = rotate(p, spin, tilt);
        if (z < -0.05) continue;
        const a = 0.15 + 0.75 * Math.max(0, z);
        ctx.fillStyle = `rgba(214,240,140,${a.toFixed(3)})`;
        ctx.fillRect(cx + x * R - 0.9, cy - y * R - 0.9, 1.8, 1.8);
      }

      // spawn arcs
      if (!reduce && now - lastSpawn > 2800 && arcs.length < 3) {
        lastSpawn = now;
        const [a, b] = pickPair();
        arcs.push({ a: toVec(a[1], a[2]), b: toVec(b[1], b[2]), to: b[0], tag: METRIC_TAGS[Math.floor(Math.random() * METRIC_TAGS.length)], start: now });
      }

      const project = (v, lift = 1) => {
        const [x, y, z] = rotate(v, spin, tilt);
        return { x: cx + x * R * lift, y: cy - y * R * lift, z };
      };

      for (let i = arcs.length - 1; i >= 0; i -= 1) {
        const arc = arcs[i];
        const age = (now - arc.start) / 1000;
        const grow = Math.min(1, age / ARC_GROW);
        // ease-in-out so the arc lifts off and lands softly
        const eased = grow < 0.5 ? 2 * grow * grow : 1 - Math.pow(-2 * grow + 2, 2) / 2;
        const fade = age > ARC_END ? Math.max(0, 1 - (age - ARC_END) / 1.0) : 1;
        if (fade <= 0) {
          arcs.splice(i, 1);
          continue;
        }
        const dist = Math.acos(Math.min(1, arc.a[0] * arc.b[0] + arc.a[1] * arc.b[1] + arc.a[2] * arc.b[2]));
        const height = 0.12 + dist * 0.18;
        const steps = 48;
        ctx.lineWidth = 1.6;
        ctx.lineCap = 'round';
        let prev = null;
        for (let s = 0; s <= steps * eased; s += 1) {
          const t = s / steps;
          const pt = project(slerp(arc.a, arc.b, t), 1 + Math.sin(Math.PI * t) * height);
          if (prev && pt.z > -0.2 && prev.z > -0.2) {
            const alpha = (0.25 + 0.75 * t) * fade;
            ctx.strokeStyle = `rgba(52,211,153,${alpha.toFixed(3)})`;
            ctx.beginPath();
            ctx.moveTo(prev.x, prev.y);
            ctx.lineTo(pt.x, pt.y);
            ctx.stroke();
          }
          prev = pt;
        }
        // moving head
        if (grow < 1 && prev) {
          ctx.fillStyle = `rgba(194,238,42,${fade})`;
          ctx.beginPath();
          ctx.arc(prev.x, prev.y, 2.6, 0, Math.PI * 2);
          ctx.fill();
        }
        // start point
        const sp = project(arc.a);
        if (sp.z > 0) {
          ctx.fillStyle = `rgba(52,211,153,${0.8 * fade})`;
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
        // arrival pulse + label
        if (grow >= 1) {
          const ep = project(arc.b);
          if (ep.z > 0) {
            const pr = (age - ARC_GROW) * 12;
            ctx.strokeStyle = `rgba(52,211,153,${Math.max(0, 0.7 - pr / 40) * fade})`;
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.arc(ep.x, ep.y, 3 + pr, 0, Math.PI * 2);
            ctx.stroke();
            ctx.fillStyle = `rgba(52,211,153,${fade})`;
            ctx.beginPath();
            ctx.arc(ep.x, ep.y, 3, 0, Math.PI * 2);
            ctx.fill();
            const labelA = Math.min(1, (age - ARC_GROW) / 0.4) * fade;
            ctx.font = '600 11px Inter Variable, system-ui, sans-serif';
            const tw = Math.max(ctx.measureText(arc.to).width, (ctx.font = '400 10px Inter Variable, system-ui, sans-serif', ctx.measureText(arc.tag).width));
            const bx = Math.min(w - tw - 22, ep.x + 10);
            const by = ep.y - 34;
            ctx.globalAlpha = labelA;
            ctx.fillStyle = 'rgba(10,18,20,0.85)';
            ctx.strokeStyle = 'rgba(194,238,42,0.35)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(bx, by, tw + 18, 32, 8);
            else ctx.rect(bx, by, tw + 18, 32);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#f1f5f9';
            ctx.font = '600 11px Inter Variable, system-ui, sans-serif';
            ctx.fillText(arc.to, bx + 9, by + 14);
            ctx.fillStyle = 'rgba(194,238,42,0.9)';
            ctx.font = '400 10px Inter Variable, system-ui, sans-serif';
            ctx.fillText(arc.tag, bx + 9, by + 26);
            ctx.globalAlpha = 1;
          }
        }
      }
      if ((!reduce || dragging || Math.abs(vel) > 0.00002) && visible) raf = requestAnimationFrame(draw);
    };

    const start = () => {
      cancelAnimationFrame(raf);
      last = performance.now();
      raf = requestAnimationFrame(draw);
    };
    resize();
    start();
    const ro = new ResizeObserver(() => {
      resize();
      if (reduce) start();
    });
    ro.observe(canvas);
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting && document.visibilityState === 'visible';
      if (visible) start();
    });
    io.observe(canvas);
    const down = (e) => {
      dragging = true;
      vel = 0;
      px = e.clientX;
      py = e.clientY;
      canvas.setPointerCapture?.(e.pointerId);
      canvas.style.cursor = 'grabbing';
      start();
    };
    const move = (e) => {
      if (!dragging) return;
      const dx = e.clientX - px;
      const dy = e.clientY - py;
      px = e.clientX;
      py = e.clientY;
      const k = 1 / Math.max(120, Math.min(w, h) * 0.46);
      spin += dx * k;
      tilt = Math.max(-0.35, Math.min(1.0, tilt + dy * k));
      vel = (dx * k) / 16;
    };
    const up = (e) => {
      if (!dragging) return;
      dragging = false;
      canvas.releasePointerCapture?.(e.pointerId);
      canvas.style.cursor = 'grab';
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);

    const onVis = () => {
      visible = document.visibilityState === 'visible';
      if (visible) start();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" title="Drag to rotate" className={`block h-full w-full cursor-grab touch-none select-none ${className}`} />;
}
