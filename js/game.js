// Мини-игра «Генератор»: качаешь топливо, генератор делает энергию,
// энергией включаешь свет — сначала в квартире, потом во всём городе.
import { $, $$, load, save, on, fmtNum, fmtWh, fmtDur, esc, toast, vibrate, beep } from './util.js';
import * as G from './game-data.js';

let s = load('game', null);
if (!s || s.v !== 1) s = G.newGame();
// новые объекты в обновлениях не должны ломать старое сохранение
{
  const fresh = G.newGame(s.cities);
  for (const k of ['prod', 'bank', 'obj']) s[k] = Object.assign({}, fresh[k], s[k]);
}

let tab = 'light';
let visible = false;
let eRate = 0; // сглаженная выработка, Вт·ч/с
let fxBursts = [];

const persist = () => {
  if (window.__svReloading) return; // данные заменены из копии — не затираем их
  s.last = Date.now();
  save('game', s);
};

// ---------- цикл игры ----------
function simulate(sec) {
  const n = Math.min(3000, Math.max(1, Math.ceil(sec / 5)));
  const dt = sec / n;
  for (let i = 0; i < n; i++) G.step(s, dt);
}

function tick() {
  const now = Date.now();
  const dt = (now - s.last) / 1000;
  s.last = now;
  if (dt <= 0) return;
  const before = s.made;
  if (dt > 5) {
    const sec = Math.min(dt, G.OFFLINE_MAX_SEC);
    const c0 = s.coins, e0 = s.made;
    simulate(sec);
    if (dt > 60) toast(`Пока тебя не было (${fmtDur(sec * 1000)}): +${fmtNum(s.coins - c0)} 💰, выработано ${fmtWh(s.made - e0)}`, 5000);
  } else {
    G.step(s, dt);
    eRate = eRate * 0.8 + ((s.made - before) / dt) * 0.2;
  }
  if (visible) updateUI();
}

// ---------- покупки ----------
function nextStageCheck() {
  while (G.stageDone(s, s.stage)) {
    const st = G.STAGES[s.stage];
    if (s.stage < G.STAGES.length - 1) {
      s.stage++;
      const nx = G.STAGES[s.stage];
      toast(`🎉 ${st.name}: свет горит везде! Открыто: ${nx.icon} ${nx.name}`, 5000);
      celebrate(6);
    } else if (!s.won) {
      s.won = true;
      toast('🏙️ Ты зажёг весь город! Можно начать новый город с бонусом.', 6000);
      celebrate(20);
      break;
    } else break;
  }
}

function buy(kind, id) {
  let ok = false;
  if (kind === 'obj') {
    const o = G.STAGES.flatMap(st => st.objs).find(x => x.id === id);
    const cost = G.objCost(s, o);
    if (s.obj[id] < o.max && s.energy >= cost) { s.energy -= cost; s.obj[id]++; ok = true; }
    if (ok) nextStageCheck();
  } else if (kind === 'prod') {
    const p = G.PRODUCERS.find(x => x.id === id);
    const cost = G.prodCost(s, p);
    if (s.coins >= cost) { s.coins -= cost; s.prod[id]++; ok = true; }
  } else if (kind === 'bank') {
    const b = G.BANKS.find(x => x.id === id);
    const cost = G.bankCost(s, b);
    if (s.coins >= cost) { s.coins -= cost; s.bank[id]++; ok = true; }
  } else if (kind === 'gen') {
    const g = G.GENS[s.genLvl + 1];
    if (g && s.coins >= g.cost) { s.coins -= g.cost; s.genLvl++; ok = true; toast('⚙️ Новый генератор: ' + g.name + ' ' + g.kw); }
  } else if (kind === 'eff') {
    const c = G.effCost(s);
    if (s.coins >= c) { s.coins -= c; s.effLvl++; ok = true; }
  } else if (kind === 'tap') {
    const c = G.tapCost(s);
    if (s.coins >= c) { s.coins -= c; s.tapLvl++; ok = true; }
  } else if (kind === 'prestige') {
    if (s.won && confirm('Начать новый город? Всё обнулится, но вся добыча и доходы станут в 1,5 раза больше навсегда.')) {
      const keep = { taps: s.taps, made: s.made, started: s.started };
      s = Object.assign(G.newGame(s.cities + 1), keep);
      toast('🌆 Новый город! Бонус ×' + fmtNum(G.mult(s), 2));
      ok = true;
    }
  }
  if (ok) { vibrate(15); persist(); renderShop(); updateUI(); }
}

// ---------- интерфейс ----------
function row({ icon, name, desc, btn, kind, id, cls = '', disabled = false, cost = '' }) {
  return `<li class="${cls}"><div class="s-i">${icon}</div><div><div class="s-n">${esc(name)}</div><div class="s-d">${desc}</div></div>` +
    (btn ? `<button class="btn" data-kind="${kind}" data-id="${id || ''}" ${disabled ? 'disabled' : ''}>${btn}${cost ? `<small>${cost}</small>` : ''}</button>` : '<div></div>') + '</li>';
}

function revealIndex(list, counts) {
  let hi = 0;
  list.forEach((x, i) => { if (counts[x.id] > 0) hi = i + 1; });
  return hi;
}

function renderShop() {
  const ul = $('#gShop');
  let html = '';
  const cap = G.capacity(s);
  if (tab === 'light') {
    if (s.won) {
      html += row({ icon: '🏆', name: 'Весь город светится!', desc: 'Начни новый город: всё обнулится, зато добыча и доходы станут ×1,5 навсегда.', btn: 'Новый город', kind: 'prestige', cls: 'win' });
    }
    for (let i = s.stage; i >= 0; i--) {
      const st = G.STAGES[i];
      html += `<li class="sep">${st.icon} ${esc(st.name)} — ${Math.round(G.stageProgress(s, i) * 100)}%</li>`;
      for (const o of st.objs) {
        const have = s.obj[o.id];
        const done = have >= o.max;
        const cost = G.objCost(s, o);
        const tooBig = !done && cost > cap;
        const desc = `+${fmtNum(o.y * G.mult(s))} 💰/с · ${o.max > 1 ? `${have}/${o.max}` : done ? 'горит' : 'не горит'}` +
          (tooBig ? `<br><span style="color:var(--warn)">Не влезает: нужна ёмкость ${fmtWh(cost)} → вкладка «Заряд»</span>` : '');
        html += row({
          icon: o.icon, name: o.name, desc, cls: done ? 'done' : '',
          btn: done ? '✓' : 'Включить', cost: done ? '' : '⚡ ' + fmtWh(cost),
          kind: 'obj', id: o.id, disabled: done || s.energy < cost,
        });
      }
    }
    if (s.stage < G.STAGES.length - 1) {
      const nx = G.STAGES[s.stage + 1];
      html = `<li class="locked"><div class="s-i">🔒</div><div><div class="s-n">Дальше: ${esc(nx.name)}</div><div class="s-d">Включи всё в разделе «${esc(G.STAGES[s.stage].name)}»</div></div><div></div></li>` + html;
    }
  } else if (tab === 'fuel') {
    html += row({
      icon: '🖐️', name: 'Сильнее качать', desc: `Сейчас +${fmtNum(G.tapFuel(s))} л за нажатие · ур. ${s.tapLvl}`,
      btn: 'Улучшить', cost: '💰 ' + fmtNum(G.tapCost(s)), kind: 'tap', disabled: s.coins < G.tapCost(s),
    });
    const shown = Math.min(G.PRODUCERS.length, revealIndex(G.PRODUCERS, s.prod) + 2);
    G.PRODUCERS.slice(0, shown).forEach(p => {
      const c = G.prodCost(s, p);
      html += row({ icon: p.icon, name: p.name, desc: `+${fmtNum(p.f * G.mult(s))} л/с · есть ${s.prod[p.id]}`, btn: 'Купить', cost: '💰 ' + fmtNum(c), kind: 'prod', id: p.id, disabled: s.coins < c });
    });
  } else if (tab === 'gen') {
    const g = G.GENS[s.genLvl];
    html += row({ icon: '⚙️', name: `${g.name} ${g.kw}`, desc: `Сжигает до ${fmtNum(G.burnRate(s))} л/с · ${fmtNum(G.whPerL(s))} Вт·ч с литра<br>Максимум ${fmtWh(G.burnRate(s) * G.whPerL(s))} в секунду` });
    const nx = G.GENS[s.genLvl + 1];
    if (nx) {
      html += row({ icon: '🆕', name: `${nx.name} ${nx.kw}`, desc: `До ${fmtNum(nx.b * G.mult(s))} л/с · ${fmtNum(nx.e * (1 + G.EFF.bonus * s.effLvl))} Вт·ч/л<br>Не забудь про топливо: ему нужно больше`, btn: 'Купить', cost: '💰 ' + fmtNum(nx.cost), kind: 'gen', disabled: s.coins < nx.cost });
    } else {
      html += row({ icon: '🏁', name: 'Лучший генератор уже стоит', desc: 'Дальше только КПД' });
    }
    const ec = G.effCost(s);
    html += row({ icon: '🔧', name: 'Тюнинг и ТО', desc: `+15% энергии с каждого литра · ур. ${s.effLvl}`, btn: 'Улучшить', cost: '💰 ' + fmtNum(ec), kind: 'eff', disabled: s.coins < ec });
  } else if (tab === 'bank') {
    html += `<li class="sep">Ёмкость сейчас: ${fmtWh(cap)}. Без места генератор встаёт, а дорогие объекты не помещаются.</li>`;
    const shown = Math.min(G.BANKS.length, revealIndex(G.BANKS, s.bank) + 2);
    G.BANKS.slice(0, shown).forEach(b => {
      const c = G.bankCost(s, b);
      html += row({ icon: b.icon, name: b.name, desc: `+${fmtWh(b.c)} ёмкости · есть ${s.bank[b.id]}`, btn: 'Купить', cost: '💰 ' + fmtNum(c), kind: 'bank', id: b.id, disabled: s.coins < c });
    });
  }
  ul.innerHTML = html;
}

// Быстрое обновление: только цифры и доступность кнопок.
function updateShopButtons() {
  $$('#gShop button[data-kind]').forEach(b => {
    const k = b.dataset.kind, id = b.dataset.id;
    let dis = false;
    if (k === 'obj') {
      const o = G.STAGES.flatMap(st => st.objs).find(x => x.id === id);
      dis = s.obj[id] >= o.max || s.energy < G.objCost(s, o);
    } else if (k === 'prod') dis = s.coins < G.prodCost(s, G.PRODUCERS.find(x => x.id === id));
    else if (k === 'bank') dis = s.coins < G.bankCost(s, G.BANKS.find(x => x.id === id));
    else if (k === 'gen') dis = !G.GENS[s.genLvl + 1] || s.coins < G.GENS[s.genLvl + 1].cost;
    else if (k === 'eff') dis = s.coins < G.effCost(s);
    else if (k === 'tap') dis = s.coins < G.tapCost(s);
    if (b.disabled !== dis) b.disabled = dis;
  });
}

function genStatus() {
  const cap = G.capacity(s);
  const fps = G.fuelPerSec(s);
  if (s.energy >= cap - 1e-6) return ['warn', 'накопители полны'];
  if (s.fuel < 0.01 && fps <= 0) return ['bad', 'нет топлива, качай!'];
  if (s.fuel < 0.5 && fps < G.burnRate(s)) return ['warn', 'топлива мало'];
  return ['good', 'работает'];
}

let shopTimer = 0;
function updateUI() {
  const cap = G.capacity(s);
  const fps = G.fuelPerSec(s);
  $('#gFuel').textContent = fmtNum(s.fuel) + ' л';
  $('#gFuelRate').textContent = fps > 0 ? '+' + fmtNum(fps) + ' л/с' : 'топливо';
  $('#gEnergy').textContent = fmtWh(s.energy);
  $('#gEnergyCap').textContent = 'из ' + fmtWh(cap);
  $('#gCoins').textContent = fmtNum(s.coins);
  const cps = G.coinsPerSec(s);
  $('#gCoinsRate').textContent = cps > 0 ? '+' + fmtNum(cps) + '/с' : 'монеты';
  $('#gCapBar').style.width = Math.min(100, (s.energy / cap) * 100) + '%';
  $('#gTapAmt').textContent = '+' + fmtNum(G.tapFuel(s)) + ' л';
  const g = G.GENS[s.genLvl];
  const [cls, txt] = genStatus();
  $('#gGenLine').innerHTML = `⚙️ ${esc(g.name)} · <span class="st ${cls}">${txt}</span> · ${fmtWh(Math.max(0, eRate))}/с`;

  const done = s.won;
  const st = G.STAGES[s.stage];
  const p = G.stageProgress(s, s.stage);
  $('#stageTitle').textContent = done ? '🏙️ Город сияет!' + (s.cities ? ' Городов: ' + s.cities : '') : `${st.icon} ${st.name} · ${Math.round(p * 100)}%`;
  $('#stageBar').style.width = (done ? 100 : p * 100) + '%';

  if (++shopTimer % 2 === 0) updateShopButtons();
}

function renderStats() {
  $('#gStats').innerHTML =
    `<div class="stat"><b>${fmtDur(Date.now() - s.started)}</b><small>в игре</small></div>` +
    `<div class="stat"><b>${fmtNum(s.taps)}</b><small>нажатий</small></div>` +
    `<div class="stat"><b>${fmtWh(s.made)}</b><small>выработано</small></div>`;
}

function onTap(e) {
  e.preventDefault();
  const amt = G.tapFuel(s);
  s.fuel += amt;
  s.taps++;
  vibrate(6);
  const f = document.createElement('div');
  f.className = 'floater';
  f.textContent = '+' + fmtNum(amt) + ' л';
  f.style.left = (e.clientX || window.innerWidth / 2) + 'px';
  f.style.top = (e.clientY || 300) - 20 + 'px';
  document.body.appendChild(f);
  setTimeout(() => f.remove(), 900);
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
  const ground = H - 20;
  const L = { ground, stars: [], far: [], mid: [], near: [], lamps: [], pools: [[], [], [], [], []] };
  for (let i = 0; i < 50; i++) L.stars.push({ x: r() * W, y: r() * (ground - 100), s: r() * 1.2 + 0.3, p: r() * 6.3 });

  // дальний город (этап 5)
  for (let x = -4; x < W;) {
    const w = 12 + r() * 20, h = 40 + r() * 60;
    L.far.push({ x, y: ground - 22 - h, w, h: h + 22 });
    L.pools[4].push(...windows(x, ground - 22 - h, w, h, 2, 2, 3, 4, 3));
    x += w + 1 + r() * 2;
  }
  L.tower = { x: W * 0.8, top: ground - 165 };

  // район (этап 4)
  for (let x = -8; x < W;) {
    const w = 24 + r() * 26, h = 50 + r() * 45;
    L.mid.push({ x, y: ground - 10 - h, w, h: h + 10 });
    L.pools[3].push(...windows(x, ground - 10 - h, w, h, 3, 4, 4, 5, 4));
    x += w + 3 + r() * 8;
  }

  // главный дом (этапы 1–2)
  const mw = Math.min(168, W * 0.44), mh = 122;
  const mx = Math.round(W / 2 - mw / 2), my = ground - mh;
  L.main = { x: mx, y: my, w: mw, h: mh };
  const floors = 5, cols = 6, ww = Math.min(14, (mw - 40) / cols - 6), wh = 11;
  const stairX = mx + mw / 2 - 4;
  L.mainWins = [];
  for (let f = 0; f < floors; f++) {
    for (let c = 0; c < cols; c++) {
      const half = c < cols / 2;
      const inner = mw / 2 - 14;
      const step = inner / (cols / 2);
      const x = half ? mx + 8 + c * step : stairX + 14 + (c - cols / 2) * step;
      L.mainWins.push({ x, y: my + 12 + f * 22, w: ww, h: wh, floor: f, col: c });
    }
  }
  L.stairs = Array.from({ length: floors }, (_, f) => ({ x: stairX, y: my + 15 + f * 22, w: 8, h: 7 }));
  L.door = { x: stairX - 3, y: ground - 14, w: 14, h: 14 };
  // моя квартира — третий этаж, три окна слева
  L.myWins = L.mainWins.filter(w => w.floor === 2 && w.col < 3);
  L.pools[1] = shuffle(L.mainWins.filter(w => !L.myWins.includes(w)), r);

  // соседние дома (этап 3)
  const gap = 10;
  const houses = [
    { x: mx - gap - 62, w: 62, h: 92 }, { x: mx - gap * 2 - 62 - 54, w: 54, h: 76 },
    { x: mx + mw + gap, w: 62, h: 88 }, { x: mx + mw + gap * 2 + 62, w: 56, h: 100 },
  ];
  houses.forEach(hs => {
    hs.y = ground - hs.h;
    L.near.push(hs);
    L.pools[2].push(...windows(hs.x, hs.y, hs.w, hs.h, 6, 7, 5, 7, 7));
  });
  // фонари вдоль дороги
  for (let i = 0; i < 10; i++) L.lamps.push({ x: (W / 10) * (i + 0.5), y: ground + 2 });
  L.gen = { x: mx - 34, y: ground - 14 };
  for (let i = 1; i < 5; i++) shuffle(L.pools[i], r);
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
  scene.c.setTransform(dpr, 0, 0, dpr, 0, 0);
  scene.w = w; scene.h = h;
  scene.L = layout(w, h);
}

function celebrate(n) {
  for (let i = 0; i < n; i++) {
    setTimeout(() => {
      if (!scene.w) return;
      const x = scene.w * (0.15 + Math.random() * 0.7), y = 30 + Math.random() * 60;
      const hue = Math.floor(Math.random() * 360);
      const parts = Array.from({ length: 28 }, (_, k) => {
        const a = (k / 28) * Math.PI * 2, sp = 0.8 + Math.random() * 1.4;
        return { x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1 };
      });
      fxBursts.push({ hue, parts });
    }, i * 350);
  }
}

function drawScene(t) {
  const c = scene.c, L = scene.L;
  if (!c || !L) return;
  const W = scene.w, H = scene.h, gr = L.ground;
  const prog = i => (s.stage > i || s.won ? 1 : s.stage === i ? G.stageProgress(s, i) : 0);
  const total = (prog(0) + prog(1) + prog(2) + prog(3) + prog(4)) / 5;

  // небо
  const sky = c.createLinearGradient(0, 0, 0, gr);
  sky.addColorStop(0, '#060a18');
  sky.addColorStop(1, '#151b36');
  c.fillStyle = sky;
  c.fillRect(0, 0, W, H);
  if (total > 0.02) {
    const glow = c.createRadialGradient(W / 2, gr + 40, 10, W / 2, gr + 40, W * 0.8);
    glow.addColorStop(0, `rgba(255,170,70,${0.32 * total})`);
    glow.addColorStop(1, 'rgba(255,170,70,0)');
    c.fillStyle = glow;
    c.fillRect(0, 0, W, H);
  }
  for (const st of L.stars) {
    c.globalAlpha = 0.35 + 0.35 * Math.sin(t / 900 + st.p);
    c.fillStyle = '#fff';
    c.fillRect(st.x, st.y, st.s, st.s);
  }
  c.globalAlpha = 1;
  c.fillStyle = '#e9e4cf';
  c.beginPath(); c.arc(W - 34, 30, 11, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#060a18';
  c.beginPath(); c.arc(W - 29, 26, 10, 0, Math.PI * 2); c.fill();

  const lit = '#ffd27a', dark = 'rgba(160,175,210,0.10)';
  const pool = (i, color = lit) => {
    const p = L.pools[i];
    const n = Math.round(prog(i) * p.length);
    for (let k = 0; k < p.length; k++) {
      const w = p[k];
      c.fillStyle = k < n ? color : dark;
      c.fillRect(w.x, w.y, w.w, w.h);
    }
  };

  // дальний город
  c.fillStyle = '#0f1428';
  L.far.forEach(b => c.fillRect(b.x, b.y, b.w, b.h));
  // телевышка
  c.strokeStyle = '#1b2240';
  c.lineWidth = 2;
  c.beginPath(); c.moveTo(L.tower.x, gr); c.lineTo(L.tower.x, L.tower.top); c.stroke();
  c.lineWidth = 1;
  c.beginPath(); c.moveTo(L.tower.x - 9, gr - 22); c.lineTo(L.tower.x, L.tower.top + 40); c.lineTo(L.tower.x + 9, gr - 22); c.stroke();
  pool(4, 'rgba(255,210,122,0.85)');
  if (s.obj.tvtower > 0 && Math.floor(t / 700) % 2) {
    c.fillStyle = '#ff4040';
    c.beginPath(); c.arc(L.tower.x, L.tower.top, 2.5, 0, Math.PI * 2); c.fill();
  }

  // район
  c.fillStyle = '#151b33';
  L.mid.forEach(b => c.fillRect(b.x, b.y, b.w, b.h));
  pool(3);

  // соседние дома
  c.fillStyle = '#1c2340';
  L.near.forEach(b => c.fillRect(b.x, b.y, b.w, b.h));
  pool(2);

  // главный дом
  const m = L.main;
  c.fillStyle = '#242c4c';
  c.fillRect(m.x, m.y, m.w, m.h);
  c.fillStyle = '#2d365c';
  c.fillRect(m.x - 3, m.y - 4, m.w + 6, 5);
  pool(1);
  const stairsOn = s.obj.stairs > 0;
  L.stairs.forEach(w => { c.fillStyle = stairsOn ? '#fff1c4' : dark; c.fillRect(w.x, w.y, w.w, w.h); });
  c.fillStyle = '#141a30';
  c.fillRect(L.door.x, L.door.y, L.door.w, L.door.h);
  if (stairsOn) {
    c.fillStyle = 'rgba(255,230,160,0.9)';
    c.fillRect(L.door.x + 5, L.door.y - 4, 4, 2);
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
  const [wa, wb] = L.myWins;
  if (s.obj.tv > 0 && wb) {
    c.fillStyle = `rgba(110,160,255,${0.25 + 0.2 * Math.sin(t / 130) * Math.sin(t / 370)})`;
    c.fillRect(wb.x, wb.y, wb.w, wb.h);
  }
  if (s.obj.router > 0 && wa) {
    c.fillStyle = Math.floor(t / 300) % 3 ? '#40ff8a' : '#0a5';
    c.fillRect(wa.x + wa.w - 3, wa.y + wa.h - 3, 2, 2);
  }

  // земля и дорога
  c.fillStyle = '#0b0f1d';
  c.fillRect(0, gr, W, H - gr);
  c.fillStyle = 'rgba(255,255,255,0.08)';
  for (let x = 6; x < W; x += 26) c.fillRect(x, gr + 12, 12, 2);

  // фонари
  const lampsOn = s.obj.streetlamp || 0;
  L.lamps.forEach((l, i) => {
    c.fillStyle = '#2a3150';
    c.fillRect(l.x - 1, l.y - 26, 2, 26);
    const on = i < lampsOn;
    if (on) {
      const g = c.createRadialGradient(l.x, l.y - 26, 1, l.x, l.y - 26, 18);
      g.addColorStop(0, 'rgba(255,215,140,0.55)');
      g.addColorStop(1, 'rgba(255,215,140,0)');
      c.fillStyle = g;
      c.fillRect(l.x - 18, l.y - 44, 36, 36);
    }
    c.fillStyle = on ? '#ffe2a0' : '#39405e';
    c.fillRect(l.x - 3, l.y - 28, 6, 3);
  });

  // генератор и дым
  const gx = L.gen.x, gy = L.gen.y;
  const running = genStatus()[0] !== 'bad' && s.energy < G.capacity(s) - 1e-6 && s.fuel > 0.001;
  c.fillStyle = '#c0392b';
  c.fillRect(gx, gy, 22, 14);
  c.fillStyle = '#7f2117';
  c.fillRect(gx + 3, gy + 3, 9, 8);
  c.fillStyle = '#333';
  c.fillRect(gx + 16, gy - 5, 3, 6);
  if (running) {
    c.fillStyle = '#3cf07c';
    c.fillRect(gx + 15, gy + 4, 3, 3);
    if (Math.random() < 0.25 + s.genLvl * 0.05) scene.smoke.push({ x: gx + 17.5, y: gy - 6, r: 2, a: 0.5 });
    // провод к дому
    c.strokeStyle = `rgba(255,210,122,${0.5 + 0.3 * Math.sin(t / 150)})`;
  } else c.strokeStyle = '#2a3150';
  c.lineWidth = 1;
  c.beginPath(); c.moveTo(gx + 22, gy + 4); c.quadraticCurveTo(gx + 30, gy + 12, m.x, gy + 2); c.stroke();
  for (const p of scene.smoke) {
    p.y -= 0.5; p.x += 0.15; p.r += 0.12; p.a -= 0.008;
    if (p.a > 0) { c.fillStyle = `rgba(180,185,200,${p.a})`; c.beginPath(); c.arc(p.x, p.y, p.r, 0, Math.PI * 2); c.fill(); }
  }
  scene.smoke = scene.smoke.filter(p => p.a > 0);

  // салют
  for (const b of fxBursts) {
    for (const p of b.parts) {
      p.x += p.vx; p.y += p.vy; p.vy += 0.025; p.life -= 0.014;
      if (p.life > 0) { c.fillStyle = `hsla(${b.hue},100%,65%,${p.life})`; c.fillRect(p.x, p.y, 2, 2); }
    }
  }
  fxBursts = fxBursts.filter(b => b.parts.some(p => p.life > 0));
}

function frame(t) {
  if (!visible) return;
  if (t - scene.lastFrame > 40) { // ~25 кадров в секунду, бережём батарею
    scene.lastFrame = t;
    drawScene(t);
  }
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
    requestAnimationFrame(frame);
  }
}

export function init() {
  tick();
  const tap = $('#gTap');
  tap.addEventListener('pointerdown', onTap);
  tap.addEventListener('contextmenu', e => e.preventDefault());
  $('#gSeg').addEventListener('click', e => {
    const b = e.target.closest('[data-g]');
    if (!b) return;
    tab = b.dataset.g;
    $$('#gSeg button').forEach(x => x.classList.toggle('on', x === b));
    renderShop();
  });
  $('#gShop').addEventListener('click', e => {
    const b = e.target.closest('button[data-kind]');
    if (b && !b.disabled) buy(b.dataset.kind, b.dataset.id);
  });
  $('#gReset').addEventListener('click', () => {
    if (!confirm('Точно начать игру с нуля? Прогресс пропадёт.')) return;
    s = G.newGame();
    persist();
    renderShop();
    renderStats();
    updateUI();
    beep('click');
  });
  on('tab', t => show(t === 'game'));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { persist(); visible = false; } else show($('#tab-game').classList.contains('active'));
  });
  window.addEventListener('pagehide', persist);
  window.addEventListener('resize', () => { if (visible) resizeScene(); });
  setInterval(tick, 250);
  setInterval(persist, 5000);
  setInterval(() => { if (visible) renderStats(); }, 5000);
}

export function resetGame() { s = G.newGame(); persist(); }
