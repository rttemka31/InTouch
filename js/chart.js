// Простой линейный график на canvas: подстраивается под тему и плотность экрана.
import { cssVar, fmtTime } from './util.js';

export function lineChart(canvas, pts, opt = {}) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const c = canvas.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);

  const text = cssVar('--muted'), grid = cssVar('--line'), color = opt.color || cssVar('--accent');
  const bad = cssVar('--bad');
  const padL = 34, padR = 8, padT = 8, padB = 18;
  const vals = pts.filter(p => p.v != null).map(p => p.v);
  let min = opt.min ?? Math.min(...vals, Infinity);
  let max = opt.max ?? Math.max(...vals, -Infinity);
  if (opt.band) { min = Math.min(min, opt.band[0]); max = Math.max(max, opt.band[1]); }
  if (!isFinite(min) || !isFinite(max)) { min = 0; max = 100; }
  if (max - min < 1e-9) { max = min + 1; }
  const span = max - min;
  min -= span * 0.08; max += span * 0.08;
  if (opt.floor0) min = Math.max(0, min);

  const t0 = opt.t0 ?? (pts.length ? pts[0].t : Date.now() - 6e4);
  const t1 = opt.t1 ?? (pts.length ? pts[pts.length - 1].t : Date.now());
  const tx = t => padL + ((t - t0) / Math.max(1, t1 - t0)) * (w - padL - padR);
  const ty = v => padT + (1 - (v - min) / (max - min)) * (h - padT - padB);

  c.font = '10px system-ui, sans-serif';
  c.fillStyle = text;
  c.strokeStyle = grid;
  c.lineWidth = 1;
  // сетка: три горизонтальные линии
  for (let i = 0; i <= 2; i++) {
    const v = min + ((max - min) * i) / 2;
    const y = Math.round(ty(v)) + 0.5;
    c.beginPath(); c.moveTo(padL, y); c.lineTo(w - padR, y); c.stroke();
    c.textAlign = 'right'; c.textBaseline = 'middle';
    c.fillText(Math.round(v), padL - 5, y);
  }
  c.textAlign = 'left'; c.textBaseline = 'alphabetic';
  if (pts.length) {
    c.fillText(fmtTime(t0), padL, h - 4);
    c.textAlign = 'right';
    c.fillText(fmtTime(t1), w - padR, h - 4);
  }

  // зона нормы
  if (opt.band) {
    c.fillStyle = cssVar('--good-soft');
    const y1 = ty(opt.band[1]), y0 = ty(opt.band[0]);
    c.fillRect(padL, y1, w - padL - padR, y0 - y1);
  }

  // линия
  c.strokeStyle = color;
  c.lineWidth = 2;
  c.lineJoin = 'round';
  c.beginPath();
  let pen = false;
  for (const p of pts) {
    if (p.v == null) { pen = false; continue; }
    const x = tx(p.t), y = ty(p.v);
    if (!pen) { c.moveTo(x, y); pen = true; } else c.lineTo(x, y);
  }
  c.stroke();

  // точки и провалы
  for (const p of pts) {
    if (p.v == null) {
      c.fillStyle = bad;
      c.fillRect(tx(p.t) - 1, padT, 2, h - padT - padB);
    } else if (opt.dots || (opt.band && (p.v < opt.band[0] || p.v > opt.band[1]))) {
      const out = opt.band && (p.v < opt.band[0] || p.v > opt.band[1]);
      c.fillStyle = out ? bad : color;
      c.beginPath(); c.arc(tx(p.t), ty(p.v), out ? 3.5 : 2.5, 0, Math.PI * 2); c.fill();
    }
  }

  if (!pts.length) {
    c.fillStyle = text; c.textAlign = 'center'; c.font = '12px system-ui, sans-serif';
    c.fillText(opt.empty || 'Пока нет данных', w / 2, h / 2);
  }
}
