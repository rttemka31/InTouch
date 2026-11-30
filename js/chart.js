// Линейный график на canvas, который можно листать пальцем вбок.
// Точки идут через равные промежутки; подписи оси Y закреплены слева.
import { cssVar, fmtTime, fmtDay, dayStart } from './util.js';

const PAD_L = 40, PAD_R = 10, PAD_T = 8, PAD_B = 22;

export function lineChart(canvas, pts, opt = {}) {
  const box = canvas.parentElement; // .chart-scroll
  const viewW = box.clientWidth;
  const h = canvas.clientHeight || 150;
  if (!viewW) return;
  const step = opt.step || 6;
  const n = pts.length;
  const w = Math.min(5000, Math.max(viewW, PAD_L + PAD_R + Math.max(0, n - 1) * step));
  const atEnd = box.scrollLeft + viewW >= box.scrollWidth - 24 || !canvas.dataset.drawn;

  const dpr = Math.min(2.5, window.devicePixelRatio || 1);
  canvas.style.width = w + 'px';
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const c = canvas.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);

  const text = cssVar('--muted'), grid = cssVar('--line'), color = opt.color || cssVar('--accent');
  const bad = cssVar('--bad');
  const extra = opt.extra || [];
  const vals = pts.concat(...extra.map(e => e.pts)).filter(p => p.v != null).map(p => p.v);
  let min = Math.min(...vals, Infinity), max = Math.max(...vals, -Infinity);
  if (opt.band) { min = Math.min(min, opt.band[0]); max = Math.max(max, opt.band[1]); }
  if (!isFinite(min) || !isFinite(max)) { min = 0; max = 100; }
  if (max - min < 1e-9) max = min + 10;
  const span = max - min;
  min -= span * 0.1; max += span * 0.1;
  if (opt.floor0) min = Math.max(0, min);

  const plotW = w - PAD_L - PAD_R;
  // если точек мало — растягиваем их на всю ширину
  const dx = n > 1 ? plotW / (n - 1) : 0;
  const offset = n > 1 ? 0 : plotW / 2;
  const tx = i => PAD_L + offset + i * dx;
  const ty = v => PAD_T + (1 - (v - min) / (max - min)) * (h - PAD_T - PAD_B);

  // сетка
  c.strokeStyle = grid;
  c.lineWidth = 1;
  const ticks = [];
  for (let i = 0; i <= 2; i++) {
    const v = min + ((max - min) * i) / 2;
    const y = Math.round(ty(v)) + 0.5;
    ticks.push({ v, y });
    c.beginPath(); c.moveTo(PAD_L, y); c.lineTo(w - PAD_R, y); c.stroke();
  }

  if (opt.band) {
    c.fillStyle = cssVar('--good-soft');
    const y1 = ty(opt.band[1]), y0 = ty(opt.band[0]);
    c.fillRect(PAD_L, y1, plotW, y0 - y1);
  }

  // подписи времени снизу
  c.font = '11.5px system-ui, sans-serif';
  c.fillStyle = text;
  c.textBaseline = 'alphabetic';
  if (n) {
    const every = Math.max(1, Math.ceil(64 / Math.max(dx, 1)));
    const today = dayStart(Date.now());
    for (let i = n - 1; i >= 0; i -= every) {
      const t = pts[i].t;
      const label = opt.timeFmt ? opt.timeFmt(t) : (dayStart(t) !== today ? fmtDay(t) + ' ' : '') + fmtTime(t);
      c.textAlign = i === n - 1 ? 'right' : 'center';
      const x = Math.max(PAD_L + 20, tx(i));
      c.fillText(label, i === n - 1 ? Math.min(w - 2, tx(i) + 6) : x, h - 5);
      if (every > 1 && dayStart(t) !== today) i -= every; // длинные подписи реже
    }
  }

  // линии
  const line = (list, col) => {
    c.strokeStyle = col;
    c.lineWidth = 2;
    c.lineJoin = 'round';
    c.beginPath();
    let pen = false;
    list.forEach((p, i) => {
      if (p.v == null) { pen = false; return; }
      const x = tx(i), y = ty(p.v);
      if (!pen) { c.moveTo(x, y); pen = true; } else c.lineTo(x, y);
    });
    c.stroke();
  };
  extra.forEach(e => line(e.pts, e.color));
  line(pts, color);

  pts.forEach((p, i) => {
    if (p.v == null) {
      c.fillStyle = bad;
      c.globalAlpha = 0.75;
      c.fillRect(tx(i) - Math.max(1.5, dx / 2), PAD_T, Math.max(3, dx), h - PAD_T - PAD_B);
      c.globalAlpha = 1;
    } else if (opt.dots || (opt.band && (p.v < opt.band[0] || p.v > opt.band[1]))) {
      const out = opt.band && (p.v < opt.band[0] || p.v > opt.band[1]);
      c.fillStyle = out ? bad : color;
      c.beginPath(); c.arc(tx(i), ty(p.v), out ? 4 : 3, 0, Math.PI * 2); c.fill();
    }
  });

  if (!n) {
    c.fillStyle = text; c.textAlign = 'center'; c.font = '14px system-ui, sans-serif';
    c.fillText(opt.empty || 'Пока нет данных', viewW / 2 + 10, h / 2);
  }

  // закреплённая ось Y
  if (opt.axis) {
    opt.axis.style.height = h + 'px';
    const fmt = opt.fmt || (v => Math.round(v));
    opt.axis.innerHTML = n ? ticks.map(t => `<span style="top:${t.y}px">${fmt(t.v)}</span>`).join('') : '';
  }
  canvas.dataset.drawn = '1';
  if (atEnd) box.scrollLeft = box.scrollWidth;
}
