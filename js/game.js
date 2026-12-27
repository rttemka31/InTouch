// Мини-игра «Генератор» (простая версия).
// Качаешь топливо → получаешь энергию → включаешь свет по очереди: квартира, подъезд, улица, район, город.
import { $, $$, load, save, on, fmtNum, fmtWh, fmtDur, esc, toast, vibrate, setText, setBar } from './util.js';
import * as G from './game-data.js';
import { tr, DEC } from './i18n.js';

let s = load('game', null);
if (!s) s = G.newGame();
else if (s.v !== 2) s = G.migrate(s);
{
  // новые объекты в обновлениях не должны ломать сохранение
  const fresh = G.newGame(s.cities);
  for (const k of ['prod', 'obj']) s[k] = Object.assign({}, fresh[k], s[k]);
}

let visible = false;
let fxBursts = [];

const persist = () => {
  if (window.__svReloading) return; // данные заменены из копии — не затираем их
  s.last = Date.now();
  save('game', s);
};

// ---------- цикл ----------
function tick() {
  const now = Date.now();
  const dt = (now - s.last) / 1000;
  s.last = now;
  if (dt <= 0) return;
  if (dt > 5) {
    const sec = Math.min(dt, G.OFFLINE_MAX_SEC);
    const e0 = s.made;
    G.step(s, sec);
    if (dt > 60 && s.made - e0 > 0) toast(tr('Пока тебя не было ({0}), генераторы выработали {1}', fmtDur(sec * 1000), fmtWh(s.made - e0)), 5000);
  } else G.step(s, dt);
  if (s.auto) autoLight();
  if (visible) updateUI();
}

function autoLight() {
  for (let i = 0; i < 5; i++) {
    const g = G.nextGoal(s);
    if (!g || s.energy < G.objCost(s, g.o)) return;
    lightNext(true);
  }
}

function afterLight() {
  while (G.stageDone(s, s.stage)) {
    const st = G.STAGES[s.stage];
    if (s.stage < G.STAGES.length - 1) {
      s.stage++;
      const nx = G.STAGES[s.stage];
      toast(tr('🎉 {0}: свет горит везде! Дальше: {1} {2}', st.name, nx.icon, nx.name), 5000);
      celebrate(6);
    } else {
      if (!s.won) {
        s.won = true;
        toast(tr('🏙️ Ты зажёг весь город! Можно начать новый город с бонусом.'), 6000);
        celebrate(20);
      }
      break;
    }
  }
}

function lightNext(quiet) {
  const g = G.nextGoal(s);
  if (!g) return;
  const cost = G.objCost(s, g.o);
  if (s.energy < cost) return;
  s.energy -= cost;
  s.obj[g.o.id]++;
  afterLight();
  if (!quiet) vibrate(20);
  persist();
  if (visible) { renderShop(); updateUI(); }
}

// Сколько штук купить и сколько это стоит: ×1, ×10 или «Макс» (сколько хватает энергии)
let buyQty = s.buyQty || 1;
function bulk(p) {
  const owned = s.prod[p.id];
  const unit = k => Math.ceil(p.cost * Math.pow(G.PROD_GROWTH, owned + k));
  if (buyQty === 'max') {
    let n = 0, total = 0;
    while (n < 1000 && total + unit(n) <= s.energy) { total += unit(n); n++; }
    return n ? { n, total } : { n: 1, total: unit(0) };
  }
  let total = 0;
  for (let k = 0; k < buyQty; k++) total += unit(k);
  return { n: buyQty, total };
}

function buyProducer(id) {
  const p = G.PRODUCERS.find(x => x.id === id);
  const { n, total } = bulk(p);
  if (s.energy < total) return;
  s.energy -= total;
  s.prod[id] += n;
  vibrate(12);
  persist();
  renderShop();
  updateUI();
}

function newCity() {
  if (!s.won) return;
  if (!confirm(tr('Начать новый город? Всё обнулится, но энергии будет в 1,5 раза больше навсегда.'))) return;
  const keep = { taps: s.taps, made: s.made, started: s.started, auto: s.auto };
  s = Object.assign(G.newGame(s.cities + 1), keep);
  toast(tr('🌆 Новый город! Бонус ×') + fmtNum(G.mult(s), 2));
  $('#gAuto').checked = !!s.auto;
  persist();
  renderShop();
  updateUI();
}

// ---------- интерфейс ----------
function bestProducer() {
  // самый выгодный генератор из доступных сейчас (цена за единицу выработки)
  let best = null;
  G.PRODUCERS.forEach((p, i) => {
    if (i > revealCount() - 1) return;
    const r = G.prodCost(s, p) / p.e;
    if (!best || r < best.r) best = { id: p.id, r };
  });
  return best && best.id;
}

function revealCount() {
  let hi = 0;
  G.PRODUCERS.forEach((p, i) => { if (s.prod[p.id] > 0) hi = i + 1; });
  return Math.min(G.PRODUCERS.length, hi + 2);
}

let lastBest = null;
function renderShop() {
  const best = bestProducer();
  lastBest = best;
  $('#gShop').innerHTML = G.PRODUCERS.slice(0, revealCount()).map(p => {
    const b = bulk(p);
    return `<li${p.id === best ? ' class="best"' : ''}><div class="s-i">${p.icon}</div>` +
      `<div><div class="s-n">${esc(p.name)}${p.id === best ? tr(' <span class="tag">выгодно</span>') : ''}</div>` +
      `<div class="s-d">+${fmtWh(p.e * G.mult(s))}${tr('/с · есть')} ${s.prod[p.id]}</div></div>` +
      `<button class="btn" data-buy="${p.id}" ${s.energy < b.total ? 'disabled' : ''}><span class="bq">${tr('Купить')}${b.n > 1 ? ' ×' + b.n : ''}</span><small>⚡ ${fmtWh(b.total)}</small></button></li>`;
  }).join('');
}

function updateUI() {
  const eps = G.perSec(s);
  setText($('#gEnergy'), fmtWh(s.energy));
  setText($('#gRate'), eps > 0 ? '+' + fmtWh(eps) + tr(' в секунду') : tr('Нажимай кнопку ниже, чтобы добыть энергию'));
  setText($('#gTapAmt'), '+' + fmtWh(G.tapPower(s)));

  const g = G.nextGoal(s);
  const goal = $('#gGoal');
  if (g) {
    const cost = G.objCost(s, g.o);
    const have = s.obj[g.o.id];
    setText($('#gGoalIcon'), g.o.icon);
    setText($('#gGoalName'), g.o.name + (g.o.max > 1 ? ` ${have + 1}/${g.o.max}` : ''));
    setText($('#gGoalInfo'), tr('{0} из {1} · даст +{2}/с', fmtWh(Math.min(s.energy, cost)), fmtWh(cost), fmtWh(g.o.y * G.mult(s))));
    setBar($('#gGoalBar'), s.energy / cost);
    const btn = $('#gGoalBtn');
    setText(btn, s.energy >= cost ? tr('Включить!') : eps > 0 ? tr('Ещё {0}', fmtDur(((cost - s.energy) / eps) * 1000)) : tr('Копи энергию'));
    btn.disabled = s.energy < cost;
    btn.dataset.act = 'light';
    goal.classList.toggle('ready', s.energy >= cost);
  } else {
    setText($('#gGoalIcon'), '🏆');
    setText($('#gGoalName'), tr('Весь город светится!'));
    setText($('#gGoalInfo'), tr('Начни новый город: энергии станет ×1,5 навсегда'));
    setBar($('#gGoalBar'), 1);
    const btn = $('#gGoalBtn');
    setText(btn, tr('Новый город'));
    btn.disabled = false;
    btn.dataset.act = 'city';
    goal.classList.add('ready');
  }

  const st = G.STAGES[s.stage];
  const p = G.stageProgress(s, s.stage);
  setText($('#stageTitle'), s.won ? tr('🏙️ Город сияет!') + (s.cities ? tr(' Городов: ') + s.cities : '') : `${st.icon} ${st.name}`);
  setText($('#stagePct'), s.won ? '100%' : Math.floor(p * 100) + '%');
  setBar($('#stageBar'), s.won ? 1 : p);

  if (bestProducer() !== lastBest) renderShop();
  else $$('#gShop [data-buy]').forEach(b => {
    const k = bulk(G.PRODUCERS.find(x => x.id === b.dataset.buy));
    const dis = s.energy < k.total;
    if (b.disabled !== dis) b.disabled = dis;
    // в режиме «Макс» количество меняется вместе с энергией
    if (buyQty === 'max') {
      const label = tr('Купить') + (k.n > 1 ? ' ×' + k.n : '');
      const q = b.querySelector('.bq');
      if (q.textContent !== label) { q.textContent = label; b.querySelector('small').textContent = '⚡ ' + fmtWh(k.total); }
    }
  });
}

function renderStats() {
  $('#gStats').innerHTML =
    `<div class="stat"><b>${fmtDur(Date.now() - s.started)}</b><small>${tr('в игре')}</small></div>` +
    `<div class="stat"><b>${fmtNum(s.taps)}</b><small>${tr('нажатий')}</small></div>` +
    `<div class="stat"><b>${fmtWh(s.made)}</b><small>${tr('выработано')}</small></div>`;
}

function onTap(e) {
  e.preventDefault();
  const amt = G.tapPower(s);
  s.energy += amt;
  s.made += amt;
  s.taps++;
  vibrate(6);
  const f = document.createElement('div');
  f.className = 'floater';
  f.textContent = '+' + fmtWh(amt);
  // с клавиатуры координат нажатия нет — цифра всплывает над самой кнопкой
  const r = !e.clientX && e.currentTarget && e.currentTarget.getBoundingClientRect ? e.currentTarget.getBoundingClientRect() : null;
  f.style.left = (e.clientX || (r ? r.left + r.width / 2 : window.innerWidth / 2)) + 'px';
  f.style.top = (e.clientY || (r ? r.top + r.height / 2 : 300)) - 20 + 'px';
  document.body.appendChild(f);
  setTimeout(() => f.remove(), 900);
  if (s.auto) autoLight();
  updateUI();
}

// ---------- сцена: ночной город ----------
const scene = { c: null, w: 0, h: 0, L: null, smoke: [], lastFrame: 0 };

function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(a, r) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

function windows(bx, by, bw, bh, ww, wh, gx, gy, pad = 4) {
  const out = [];
  const cols = Math.max(1, Math.floor((bw - pad * 2 + gx) / (ww + gx)));
  const rows = Math.max(1, Math.floor((bh - pad * 2 + gy) / (wh + gy)));
  const ox = bx + (bw - (cols * (ww + gx) - gx)) / 2;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push({ x: ox + c * (ww + gx), y: by + pad + r * (wh + gy), w: ww, h: wh });
  return out;
}

function layout(W, H) {
  const r = rng(7);
  const ground = H - 26;
  const L = { ground, stars: [], far: [], mid: [], near: [], lamps: [], pools: [[], [], [], [], []] };
  for (let i = 0; i < 45; i++) L.stars.push({ x: r() * W, y: r() * (ground - 130), s: r() * 1.4 + 0.6, p: r() * 6.3 });

  // дальний город (этап 5)
  for (let x = -6; x < W;) {
    const w = 22 + r() * 22, h = 60 + r() * 60;
    L.far.push({ x, y: ground - 30 - h, w, h: h + 30 });
    L.pools[4].push(...windows(x, ground - 30 - h, w, h, 4, 4, 4, 6, 5));
    x += w + 2 + r() * 3;
  }
  L.tower = { x: W * 0.82, top: ground - 205 };

  // район (этап 4)
  for (let x = -10; x < W;) {
    const w = 36 + r() * 26, h = 75 + r() * 45;
    L.mid.push({ x, y: ground - 12 - h, w, h: h + 12 });
    L.pools[3].push(...windows(x, ground - 12 - h, w, h, 6, 7, 6, 8, 6));
    x += w + 5 + r() * 10;
  }

  // главный дом (этапы 1–2)
  const mw = Math.min(220, W * 0.52), mh = 158;
  const mx = Math.round(W / 2 - mw / 2), my = ground - mh;
  L.main = { x: mx, y: my, w: mw, h: mh };
  const floors = 5, cols = 6;
  const stairX = mx + mw / 2 - 5;
  const inner = mw / 2 - 18;
  const step = inner / (cols / 2);
  const ww = Math.min(20, step - 7), wh = 16;
  L.mainWins = [];
  for (let f = 0; f < floors; f++) {
    for (let c = 0; c < cols; c++) {
      const x = c < cols / 2 ? mx + 9 + c * step : stairX + 18 + (c - cols / 2) * step;
      L.mainWins.push({ x, y: my + 14 + f * 28, w: ww, h: wh, floor: f, col: c });
    }
  }
  L.stairs = Array.from({ length: floors }, (_, f) => ({ x: stairX, y: my + 18 + f * 28, w: 10, h: 9 }));
  L.door = { x: stairX - 4, y: ground - 18, w: 18, h: 18 };
  L.myWins = L.mainWins.filter(w => w.floor === 2 && w.col < 3);
  L.pools[1] = shuffle(L.mainWins.filter(w => !L.myWins.includes(w)), r);

  // соседние дома (этап 3)
  const gap = 10;
  const houses = [
    { x: mx - gap - 78, w: 78, h: 120 }, { x: mx - gap * 2 - 78 - 70, w: 70, h: 100 },
    { x: mx + mw + gap, w: 78, h: 112 }, { x: mx + mw + gap * 2 + 78, w: 72, h: 128 },
  ];
  houses.forEach(hs => {
    hs.y = ground - hs.h;
    L.near.push(hs);
    L.pools[2].push(...windows(hs.x, hs.y, hs.w, hs.h, 10, 11, 7, 10, 9));
  });
  for (let i = 0; i < 10; i++) L.lamps.push({ x: (W / 10) * (i + 0.5), y: ground + 2 });
  L.gen = { x: mx - 46, y: ground - 20 };
  for (let i = 2; i < 5; i++) shuffle(L.pools[i], r);
  const rects = [...L.far, ...L.mid, ...L.near, L.main];
  L.openStars = L.stars.filter(st => !rects.some(b => st.x + st.s > b.x && st.x < b.x + b.w && st.y + st.s > b.y) &&
    !(Math.abs(st.x - L.tower.x) < 14 && st.y > L.tower.top - 6) && !(st.x > W - 58 && st.y < 54));
  return L;
}

function resizeScene() {
  const c = $('#scene');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = c.clientWidth, h = c.clientHeight;
  if (!w) return;
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  scene.c = c.getContext('2d');
  // на высоком холсте (компьютер) всё увеличиваем, чтобы город не был мелким
  const k = Math.max(1, h / 270);
  scene.c.setTransform(dpr * k, 0, 0, dpr * k, 0, 0);
  scene.w = w / k; scene.h = h / k;
  scene.L = layout(scene.w, scene.h);
  // неподвижная часть города рисуется сюда и только когда что-то меняется
  if (!scene.bg) scene.bg = document.createElement('canvas');
  scene.bg.width = c.width;
  scene.bg.height = c.height;
  scene.bgc = scene.bg.getContext('2d');
  scene.bgc.setTransform(dpr * k, 0, 0, dpr * k, 0, 0);
  scene.key = '';
}

function celebrate(n) {
  for (let i = 0; i < n; i++) {
    setTimeout(() => {
      if (!scene.w) return;
      const x = scene.w * (0.15 + Math.random() * 0.7), y = 30 + Math.random() * 70;
      const hue = Math.floor(Math.random() * 360);
      const parts = Array.from({ length: 32 }, (_, k) => {
        const a = (k / 32) * Math.PI * 2, sp = 1 + Math.random() * 1.6;
        return { x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1 };
      });
      fxBursts.push({ hue, parts });
    }, i * 350);
  }
}

function drawStatic(prog, total) {
  const c = scene.bgc, L = scene.L;
  const W = scene.w, H = scene.h, gr = L.ground;
  c.clearRect(0, 0, W, H);

  const sky = c.createLinearGradient(0, 0, 0, gr);
  sky.addColorStop(0, '#060a18');
  sky.addColorStop(1, '#161d3a');
  c.fillStyle = sky;
  c.fillRect(0, 0, W, H);
  if (total > 0.02) {
    const glow = c.createRadialGradient(W / 2, gr + 50, 10, W / 2, gr + 50, W * 0.85);
    glow.addColorStop(0, `rgba(255,170,70,${0.35 * total})`);
    glow.addColorStop(1, 'rgba(255,170,70,0)');
    c.fillStyle = glow;
    c.fillRect(0, 0, W, H);
  }
  c.fillStyle = '#ece6cf';
  c.beginPath(); c.arc(W - 40, 36, 15, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#070b1a';
  c.beginPath(); c.arc(W - 33, 30, 13, 0, Math.PI * 2); c.fill();

  const lit = '#ffd27a', dark = 'rgba(160,175,210,0.12)';
  const pool = (i, color = lit) => {
    const p = L.pools[i];
    const n = Math.round(prog(i) * p.length);
    for (let k = 0; k < p.length; k++) {
      const w = p[k];
      c.fillStyle = k < n ? color : dark;
      c.fillRect(w.x, w.y, w.w, w.h);
    }
  };

  c.fillStyle = '#10152b';
  L.far.forEach(b => c.fillRect(b.x, b.y, b.w, b.h));
  c.strokeStyle = '#1e2648';
  c.lineWidth = 3;
  c.beginPath(); c.moveTo(L.tower.x, gr); c.lineTo(L.tower.x, L.tower.top); c.stroke();
  c.lineWidth = 1.5;
  c.beginPath(); c.moveTo(L.tower.x - 12, gr - 30); c.lineTo(L.tower.x, L.tower.top + 50); c.lineTo(L.tower.x + 12, gr - 30); c.stroke();
  pool(4, 'rgba(255,210,122,0.85)');

  c.fillStyle = '#161c36';
  L.mid.forEach(b => c.fillRect(b.x, b.y, b.w, b.h));
  pool(3);

  c.fillStyle = '#1d2443';
  L.near.forEach(b => c.fillRect(b.x, b.y, b.w, b.h));
  pool(2);

  const m = L.main;
  c.fillStyle = '#252d4e';
  c.fillRect(m.x, m.y, m.w, m.h);
  c.fillStyle = '#2f3860';
  c.fillRect(m.x - 4, m.y - 5, m.w + 8, 6);
  pool(1);
  const stairsOn = s.obj.stairs > 0;
  L.stairs.forEach(w => { c.fillStyle = stairsOn ? '#fff1c4' : dark; c.fillRect(w.x, w.y, w.w, w.h); });
  c.fillStyle = '#141a30';
  c.fillRect(L.door.x, L.door.y, L.door.w, L.door.h);
  if (stairsOn) {
    c.fillStyle = 'rgba(255,230,160,0.95)';
    c.fillRect(L.door.x + 6, L.door.y - 5, 6, 3);
  }

  // моя квартира: окна разгораются по мере покупок
  const p0 = prog(0);
  L.myWins.forEach((w, k) => {
    const a = Math.max(0, Math.min(1, p0 * 3 - k));
    c.fillStyle = dark;
    c.fillRect(w.x, w.y, w.w, w.h);
    if (a > 0) {
      c.fillStyle = `rgba(255,210,122,${0.25 + 0.75 * a})`;
      c.fillRect(w.x, w.y, w.w, w.h);
    }
  });

  c.fillStyle = '#0b0f1d';
  c.fillRect(0, gr, W, H - gr);
  c.fillStyle = 'rgba(255,255,255,0.1)';
  for (let x = 8; x < W; x += 30) c.fillRect(x, gr + 15, 14, 2);

  const lampsOn = s.obj.streetlamp || 0;
  L.lamps.forEach((l, i) => {
    c.fillStyle = '#2c3354';
    c.fillRect(l.x - 1.5, l.y - 34, 3, 34);
    const on = i < lampsOn;
    if (on) {
      const g = c.createRadialGradient(l.x, l.y - 34, 1, l.x, l.y - 34, 24);
      g.addColorStop(0, 'rgba(255,215,140,0.6)');
      g.addColorStop(1, 'rgba(255,215,140,0)');
      c.fillStyle = g;
      c.fillRect(l.x - 24, l.y - 58, 48, 48);
    }
    c.fillStyle = on ? '#ffe2a0' : '#3b4262';
    c.fillRect(l.x - 4, l.y - 37, 8, 4);
  });
}

// Каждый кадр: готовая картинка города + то, что движется (звёзды, огоньки, дым, салют).
function drawScene(t, k) {
  const c = scene.c, L = scene.L;
  if (!c || !L) return;
  const prog = i => (s.stage > i || s.won ? 1 : s.stage === i ? G.stageProgress(s, i) : 0);
  const total = (prog(0) + prog(1) + prog(2) + prog(3) + prog(4)) / 5;
  const key = [0, 1, 2, 3, 4].map(i => Math.round(prog(i) * L.pools[i].length)).join(',') + '|' + Math.round(prog(0) * 300) +
    '|' + (s.obj.stairs > 0) + '|' + (s.obj.streetlamp || 0) + '|' + Math.round(total * 40);
  if (key !== scene.key) { scene.key = key; drawStatic(prog, total); }
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.drawImage(scene.bg, 0, 0);
  c.restore();

  for (const st of L.openStars) {
    c.globalAlpha = 0.4 + 0.4 * Math.sin(t / 900 + st.p);
    c.fillStyle = '#fff';
    c.fillRect(st.x, st.y, st.s, st.s);
  }
  c.globalAlpha = 1;
  if (s.obj.tvtower > 0 && Math.floor(t / 700) % 2) {
    c.fillStyle = '#ff4040';
    c.beginPath(); c.arc(L.tower.x, L.tower.top, 3.5, 0, Math.PI * 2); c.fill();
  }
  const [wa, wb] = L.myWins;
  if (s.obj.tv > 0 && wb) {
    c.fillStyle = `rgba(110,160,255,${0.3 + 0.2 * Math.sin(t / 130) * Math.sin(t / 370)})`;
    c.fillRect(wb.x, wb.y, wb.w, wb.h);
  }
  if (s.obj.router > 0 && wa) {
    c.fillStyle = Math.floor(t / 300) % 3 ? '#40ff8a' : '#0a5';
    c.fillRect(wa.x + wa.w - 4, wa.y + wa.h - 4, 3, 3);
  }

  // генератор: работает, если есть хоть какая-то выработка
  const m = L.main;
  const gx = L.gen.x, gy = L.gen.y;
  const running = G.perSec(s) > 0 || performance.now() - lastTapAt < 600;
  c.fillStyle = '#c0392b';
  c.fillRect(gx, gy, 30, 20);
  c.fillStyle = '#7f2117';
  c.fillRect(gx + 4, gy + 4, 12, 12);
  c.fillStyle = '#333';
  c.fillRect(gx + 22, gy - 7, 4, 8);
  if (running) {
    c.fillStyle = '#3cf07c';
    c.fillRect(gx + 20, gy + 6, 4, 4);
    if (Math.random() < 0.3 * k) scene.smoke.push({ x: gx + 24, y: gy - 8, r: 2.5, a: 0.55 });
    c.strokeStyle = `rgba(255,210,122,${0.5 + 0.3 * Math.sin(t / 150)})`;
  } else c.strokeStyle = '#2c3354';
  c.lineWidth = 1.5;
  c.beginPath(); c.moveTo(gx + 30, gy + 6); c.quadraticCurveTo(gx + 40, gy + 16, m.x, gy + 2); c.stroke();
  // k — во сколько раз этот кадр длиннее обычного (40 мс): скорость движения не зависит от частоты кадров
  for (const p of scene.smoke) {
    p.y -= 0.6 * k; p.x += 0.2 * k; p.r += 0.15 * k; p.a -= 0.008 * k;
    if (p.a > 0) { c.fillStyle = `rgba(180,185,200,${p.a})`; c.beginPath(); c.arc(p.x, p.y, p.r, 0, Math.PI * 2); c.fill(); }
  }
  scene.smoke = scene.smoke.filter(p => p.a > 0);

  for (const b of fxBursts) {
    for (const p of b.parts) {
      p.x += p.vx * k; p.y += p.vy * k; p.vy += 0.03 * k; p.life -= 0.014 * k;
      if (p.life > 0) { c.fillStyle = `hsla(${b.hue},100%,65%,${p.life})`; c.fillRect(p.x, p.y, 3, 3); }
    }
  }
  fxBursts = fxBursts.filter(b => b.parts.some(p => p.life > 0));
}

let lastTapAt = 0;
let frameQueued = false;
function frame(t) {
  frameQueued = false;
  if (!visible) return;
  const busy = fxBursts.length || performance.now() - lastTapAt < 1500;
  // на экранах 90–144 Гц больше 60 кадров не рисуем: глаз разницы не заметит, а батарея — да
  if (busy && scene.lastFrame && t - scene.lastFrame < 15) { frameQueued = true; requestAnimationFrame(frame); return; }
  const dt = scene.lastFrame ? Math.min(250, t - scene.lastFrame) : 40;
  scene.lastFrame = t;
  drawScene(t, dt / 40);
  // пока игрок жмёт и летят искры — плавные 60 кадров; в покое хватает 20 (дым и огоньки двигаются медленно)
  if (busy) { frameQueued = true; requestAnimationFrame(frame); } else setTimeout(queueFrame, 50);
}
function queueFrame() {
  if (frameQueued || !visible) return;
  frameQueued = true;
  requestAnimationFrame(frame);
}

function show(isVisible) {
  const was = visible;
  visible = isVisible && !document.hidden;
  if (visible && !was) {
    resizeScene();
    renderShop();
    renderStats();
    updateUI();
    $('#gAuto').checked = !!s.auto;
    scene.lastFrame = 0;
    queueFrame();
    tick();
  }
}

export function init() {
  tick();
  const tap = $('#gTap');
  tap.addEventListener('pointerdown', e => { lastTapAt = performance.now(); onTap(e); });
  tap.addEventListener('contextmenu', e => e.preventDefault());
  tap.addEventListener('click', e => { if (e.detail === 0) { lastTapAt = performance.now(); onTap(e); } });
  $('#gGoalBtn').addEventListener('click', e => {
    if (e.currentTarget.dataset.act === 'city') newCity(); else lightNext(false);
  });
  $('#gShop').addEventListener('click', e => {
    const b = e.target.closest('button[data-buy]');
    if (b && !b.disabled) buyProducer(b.dataset.buy);
  });
  const seg = $('#gBuyMode');
  const markQty = () => seg.querySelectorAll('button').forEach(x => x.classList.toggle('on', String(buyQty) === x.dataset.q));
  markQty();
  seg.addEventListener('click', e => {
    const q = e.target.closest('[data-q]')?.dataset.q;
    if (!q) return;
    buyQty = q === 'max' ? 'max' : Number(q);
    s.buyQty = buyQty;
    persist();
    markQty();
    renderShop();
  });
  $('#gAuto').addEventListener('change', e => {
    s.auto = e.target.checked;
    persist();
    if (s.auto) { autoLight(); toast(tr('Свет будет включаться сам, как только хватит энергии')); }
  });
  $('#gReset').addEventListener('click', () => {
    if (!confirm(tr('Точно начать игру с нуля? Прогресс пропадёт.'))) return;
    s = G.newGame();
    s.buyQty = buyQty;
    $('#gAuto').checked = false;
    persist();
    renderShop();
    renderStats();
    updateUI();
  });
  on('tab', t => show(t === 'game'));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { persist(); visible = false; } else show($('#tab-game').classList.contains('active'));
  });
  window.addEventListener('pagehide', persist);
  window.addEventListener('resize', () => { if (visible) resizeScene(); });
  // игра открыта — считаем 4 раза в секунду, иначе хватит раза в 2 секунды
  const loop = () => { tick(); setTimeout(loop, visible ? 250 : 2000); };
  setTimeout(loop, 250);
  setInterval(persist, 5000);
  setInterval(() => { if (visible) renderStats(); }, 5000);
}
