// Раздел «Сеть»: есть ли интернет, пинг, скорость, журнал пропаданий.
import {
  $, load, save, settings, saveSettings, on, emit, DOWN, UP, fmtDur, fmtDurShort, fmtDayTime, fmtTime, fmtSpeed, esc,
  alertUser, prevSeen, toast, setText, setCls, setHTML, setAlarm,
} from './util.js';
import { lineChart } from './chart.js';
import { tr, DEC } from './i18n.js';
import { iconText, emptyState, SKELETON as SK } from './icons.js';

const TARGETS = [
  'https://www.gstatic.com/generate_204',
  'https://www.cloudflare.com/cdn-cgi/trace',
];
const SPEED_DOWN = 'https://speed.cloudflare.com/__down?bytes=';
const SPEED_UP = 'https://speed.cloudflare.com/__up';
const MAX_SAMPLES = 360; // примерно час при проверке раз в 10 с

const fin = x => typeof x === 'number' && isFinite(x);
export const net = {
  online: null, // true / false / null — ещё не знаем
  since: Date.now(),
  ping: null,
  // испорченные записи (например, из подправленной копии) отбрасываем, чтобы не сломать графики
  samples: load('netSamples', []).filter(p => p && fin(p.t)), // {t, v}
  log: load('netLog', []).filter(r => r && fin(r.s)), // {s, e, a}
  speeds: load('netSpeeds', []).filter(x => x && fin(x.t) && fin(x.d)), // {t, d, u, p}
  probes: [], // первая попытка каждой проверки: {t, ok} — для потерь
  hourly: load('netHourly', {}), // 'ГГГГ-ММ-ДД-ЧЧ' -> {n, sum, fail} — статистика по часам
};

// ---------- потери пакетов и джиттер ----------
// На компьютере точнее считает сервер (настоящий ICMP-пинг), на телефоне — по проверкам браузера.
let pcProbe = null;
export function setPcProbe(stats) { pcProbe = stats ? { ...stats, at: Date.now() } : null; }

export function stability() {
  if (pcProbe && Date.now() - pcProbe.at < 15e3 && pcProbe.n >= 5) {
    return { loss: pcProbe.loss, jitter: pcProbe.jitter, n: pcProbe.n, src: 'pc' };
  }
  const pr = net.probes.slice(-60);
  const ok = net.samples.filter(s => s.v != null).slice(-20).map(s => s.v);
  let jitter = null;
  if (ok.length > 2) {
    let sum = 0;
    for (let i = 1; i < ok.length; i++) sum += Math.abs(ok[i] - ok[i - 1]);
    jitter = Math.round((sum / (ok.length - 1)) * 10) / 10;
  }
  const loss = pr.length >= 5 ? Math.round((pr.filter(p => !p.ok).length / pr.length) * 1000) / 10 : null;
  return { loss, jitter, n: pr.length, src: 'browser' };
}

export function stabilityWord(st) {
  if (!st || st.loss == null) return { cls: '', text: tr('собираю данные') };
  if (st.loss >= 5) return { cls: 'bad', text: tr('теряются пакеты') };
  if (st.loss >= 1 || (st.jitter != null && st.jitter > 30)) return { cls: 'warn', text: tr('пинг скачет') };
  return { cls: 'good', text: tr('стабильно') };
}

const hourKey = ts => { const d = new Date(ts); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate() + '-' + d.getHours(); };
function addHourly(ts, ms) {
  const k = hourKey(ts);
  const b = net.hourly[k] || (net.hourly[k] = { n: 0, sum: 0, fail: 0 });
  if (ms == null) b.fail++; else { b.n++; b.sum += ms; }
  // храним 4 недели
  const keys = Object.keys(net.hourly);
  if (keys.length > 24 * 29) {
    const cutoff = ts - 28 * 864e5;
    for (const key of keys) {
      const [y, m, d, h] = key.split('-').map(Number);
      if (new Date(y, m - 1, d, h).getTime() < cutoff) delete net.hourly[key];
    }
  }
  netDirty = true;
}

// Замеры и почасовая статистика пишутся в память телефона раз в минуту (и при сворачивании),
// а не после каждой проверки: меньше работы для телефона и его памяти.
let netDirty = false;
export function flushNet() {
  if (!netDirty || window.__svReloading) return; // данные заменены из копии или очищены — не затираем
  netDirty = false;
  save('netSamples', net.samples);
  save('netHourly', net.hourly);
}

let timer = null;
let checking = false;
let lastTick = Date.now();

async function probe(url, timeout = 6000) {
  const ctrl = new AbortController();
  const tm = setTimeout(() => ctrl.abort(), timeout);
  const t0 = performance.now();
  try {
    await fetch(url + (url.includes('?') ? '&' : '?') + '_=' + Date.now(), {
      mode: 'no-cors', cache: 'no-store', signal: ctrl.signal,
    });
    return Math.round(performance.now() - t0);
  } catch (e) {
    return null;
  } finally {
    clearTimeout(tm);
  }
}

export async function check() {
  if (checking) return;
  checking = true;
  const now = Date.now();
  // если между проверками прошло много времени — телефон спал
  const gap = now - lastTick > Math.max(90e3, settings.netInterval * 3000);
  const gapFrom = lastTick;
  lastTick = now;
  let ms = null;
  if (navigator.onLine !== false) {
    ms = await probe(TARGETS[0]);
    net.probes.push({ t: Date.now(), ok: ms != null });
    if (net.probes.length > 120) net.probes.shift();
    if (ms == null) ms = await probe(TARGETS[1]);
  } else {
    net.probes.push({ t: Date.now(), ok: false });
  }
  checking = false;
  setOnline(ms != null, ms, gap ? gapFrom : null);
}

function setOnline(isOn, ms, gapFrom) {
  const now = Date.now();
  net.ping = ms;
  net.samples.push({ t: now, v: ms });
  if (net.samples.length > MAX_SAMPLES) net.samples.splice(0, net.samples.length - MAX_SAMPLES);
  addHourly(now, ms);
  const logLen = net.log.length;
  let logChanged = false;

  const open = net.log.length && net.log[net.log.length - 1].e == null ? net.log[net.log.length - 1] : null;
  if (!isOn && !open) {
    // интернет пропал (если телефон спал — момент неизвестен, берём середину)
    const s = gapFrom ? Math.round((gapFrom + now) / 2) : now;
    net.log.push({ s, e: null, a: gapFrom ? 1 : 0 });
    logChanged = true;
    if (net.online === true) alertUser(tr('📵 Интернет пропал'), tr('Проверяю дальше…'), { tag: 'net', sound: 'down' });
    net.since = s;
  } else if (isOn && open) {
    open.e = gapFrom ? Math.round((gapFrom + now) / 2) : now;
    if (gapFrom) open.a = 1;
    logChanged = true;
    if (net.online === false) {
      alertUser(tr('📶 Интернет вернулся'), tr('Его не было ') + fmtDur(open.e - open.s), { tag: 'net', sound: 'up' });
    }
    net.since = open.e;
  } else if (net.online == null) {
    net.since = open ? open.s : (net.log.length ? net.log[net.log.length - 1].e : now);
  }
  if (net.log.length > 300) net.log.splice(0, net.log.length - 300);
  if (logChanged || net.log.length !== logLen) save('netLog', net.log);
  net.online = isOn;
  slowCheck();
  emit('net');
  render();
}

export function restart() {
  clearInterval(timer);
  timer = setInterval(check, settings.netInterval * 1000);
}

// ---------- «интернет тормозит» ----------
let slowSince = 0;
let slowAlerted = 0;
function slowCheck() {
  if (!settings.slowAlert || !net.online) { slowSince = 0; return; }
  const last = net.samples.slice(-4);
  const slow = last.length === 4 && last.every(x => x.v != null && x.v > 400);
  if (!slow) { slowSince = 0; return; }
  if (!slowSince) slowSince = Date.now();
  if (Date.now() - slowAlerted > 30 * 60e3) {
    slowAlerted = Date.now();
    alertUser(tr('🐢 Интернет тормозит'), tr('Пинг держится выше 400 мс, сейчас ') + net.ping + tr(' мс'), { tag: 'slow', sound: 'info' });
  }
}

// ---------- тест скорости ----------
let speedBusy = false;
async function speedTest(auto = false) {
  if (speedBusy) return;
  speedBusy = true;
  const btn = $('#spStart');
  btn.disabled = true;
  const dEl = $('#spDown'), uEl = $('#spUp');
  dEl.textContent = '…'; uEl.textContent = '—';
  let down = null, up = null;
  try {
    btn.textContent = tr('Меряю загрузку…');
    down = await measureDown(v => (dEl.textContent = fmtSpeed(v)));
    dEl.textContent = fmtSpeed(down);
    btn.textContent = tr('Меряю отдачу…');
    uEl.textContent = '…';
    up = await measureUp();
    uEl.textContent = up != null ? fmtSpeed(up) : '—';
  } catch (e) {
    if (down == null) dEl.textContent = '—';
    uEl.textContent = '—';
    if (!auto) toast(tr('Не получилось измерить скорость. Возможно, сервер теста недоступен в твоей сети.'), 5000);
  }
  if (down != null) {
    net.speeds.unshift({ t: Date.now(), d: down, u: up, p: net.ping, a: auto ? 1 : 0 });
    net.speeds = net.speeds.slice(0, 30);
    save('netSpeeds', net.speeds);
  }
  btn.disabled = false;
  btn.textContent = tr('Измерить скорость');
  speedBusy = false;
  renderSpeeds();
}

async function measureDown(onProgress) {
  const ctrl = new AbortController();
  // сервер может молчать или «зависнуть» посреди передачи — дольше 10 секунд не ждём
  const tm = setTimeout(() => ctrl.abort(), 10000);
  let t0 = performance.now();
  let bytes = 0;
  try {
    const res = await fetch(SPEED_DOWN + 15e6 + '&_=' + Date.now(), { cache: 'no-store', signal: ctrl.signal });
    if (!res.ok || !res.body) throw new Error('bad response');
    const reader = res.body.getReader();
    t0 = performance.now();
    let lastUi = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      const dt = performance.now() - t0;
      if (dt - lastUi > 200) { onProgress((bytes * 8) / dt / 1000); lastUi = dt; }
      if (dt > 7000) { ctrl.abort(); break; }
    }
  } catch (e) {
    // оборвалось на середине — посчитаем по тому, что успело скачаться
    if (bytes < 1e5) throw e;
  } finally { clearTimeout(tm); }
  const dt = performance.now() - t0;
  if (bytes < 1e5) throw new Error('too little');
  return (bytes * 8) / dt / 1000;
}

async function measureUp() {
  const size = 3e6;
  const data = new Uint8Array(size);
  for (let i = 0; i < size; i += 4096) data[i] = (i * 31) & 255;
  const ctrl = new AbortController();
  const tm = setTimeout(() => ctrl.abort(), 15000);
  const t0 = performance.now();
  try {
    await fetch(SPEED_UP + '?_=' + Date.now(), { method: 'POST', body: data, mode: 'no-cors', cache: 'no-store', signal: ctrl.signal });
  } catch (e) {
    return null;
  } finally { clearTimeout(tm); }
  return (size * 8) / (performance.now() - t0) / 1000;
}

// ---------- статистика ----------
export function downtime(log, from, to) {
  let total = 0, count = 0, longest = 0;
  const now = Date.now();
  for (const r of log) {
    const s = Math.max(r.s, from), e = Math.min(r.e ?? now, to);
    if (e > s) {
      total += e - s;
      count++;
      longest = Math.max(longest, (r.e ?? now) - r.s);
    }
  }
  return { total, count, longest };
}

export function connInfo() {
  const c = navigator.connection;
  if (!c) return { type: '—', label: tr('тип связи') };
  const names = { wifi: 'Wi-Fi', cellular: tr('Мобильная'), ethernet: tr('Кабель'), bluetooth: 'Bluetooth', none: tr('Нет§conn'), wimax: 'WiMAX', other: tr('Другая') };
  const eff = c.effectiveType ? c.effectiveType.toUpperCase() : '';
  if (c.type && c.type !== 'unknown') return { type: names[c.type] || c.type, label: eff ? tr('похоже на ') + eff : tr('тип связи') };
  // без типа (компьютер) «4G» путает — показываем словами
  const words = { '4G': tr('Быстрая'), '3G': tr('Средняя'), '2G': tr('Медленная'), 'SLOW-2G': tr('Очень медленная') };
  return { type: words[eff] || '—', label: tr('скорость сети') };
}

export function qualityWord(ms) {
  if (ms == null) return '';
  if (ms < 60) return tr('отлично');
  if (ms < 120) return tr('хорошо');
  if (ms < 250) return tr('средне');
  return tr('медленно');
}

export const runSpeedTest = () => speedTest(false);
export const isSpeedBusy = () => speedBusy;

function quality(ms) {
  if (ms == null) return '';
  if (ms < 60) return tr('🟢 Отлично: подойдёт для игр и видеозвонков');
  if (ms < 120) return tr('🟢 Хорошо: видео и звонки без проблем');
  if (ms < 250) return tr('🟡 Средне: сайты открываются, звонки могут подлагивать');
  return tr('🔴 Медленно: страницы грузятся долго');
}

// ---------- отрисовка ----------
export function render() {
  const hero = $('#netHero');
  if (!hero) return;
  const st = net.online;
  // точка в шапке видна всегда
  const pill = $('#pillNet');
  // сеть есть, но плохая (долгий пинг, потери, скачки) — жёлтый; нет сети — красный
  const stb = stability();
  const weak = net.ping > 250 || (stb.loss != null && stb.loss >= 5) || (stb.jitter != null && stb.jitter > 30);
  const lvl = st === true ? (weak ? 'warn' : 'good') : st === false ? 'bad' : '';
  setCls(pill.querySelector('.dot'), 'dot ' + lvl);
  setAlarm('net', st === false);
  setText(pill.querySelector('span'), st == null ? tr('Сеть…') : st ? (net.ping != null ? net.ping + tr(' мс') : tr('Онлайн')) : tr('Нет сети'));
  // всё остальное — только когда раздел открыт
  if (!$('#tab-net').classList.contains('active')) return;
  if (hero._st !== lvl) { ['good', 'warn', 'bad'].forEach(c => hero.classList.toggle(c, lvl === c)); hero._st = lvl; }
  setCls($('#netDot'), 'big-dot ' + lvl);
  setText($('#netTitle'), st == null ? tr('Проверяю…') : st ? tr('Интернет есть') : tr('Нет интернета'));
  setText($('#netSub'), st == null ? '' : (st ? tr('работает уже ') : tr('не работает уже ')) + fmtDur(Date.now() - net.since));
  const dash = st == null ? SK : '—';
  setHTML($('#netPing'), net.ping != null ? String(net.ping) : dash);
  setHTML($('#netJit'), stb.jitter != null ? String(stb.jitter).replace('.', DEC) : dash);
  setHTML($('#netLoss'), stb.loss != null ? String(stb.loss).replace('.', DEC) + '%' : dash);
  setCls($('#netLoss'), 'kpi-v ' + stabilityWord(stb).cls);
  const ci = connInfo();
  setText($('#netType'), ci.type);
  setText($('#netTypeL'), ci.label);
  let qText = st ? quality(net.ping) : '';
  if (st && stb.loss != null && stb.loss >= 5) qText = tr('🔴 Нестабильно: теряется {0}% пакетов — звонки и игры будут прерываться', String(stb.loss).replace('.', DEC));
  else if (st && stb.jitter != null && stb.jitter > 30) qText = tr('🟡 Пинг скачет (джиттер {0} мс) — в играх возможны лаги', String(stb.jitter).replace('.', DEC));
  setHTML($('#netQuality'), st ? iconText(qText) : st === false ? tr('Проверяю каждые ') + settings.netInterval + tr(' с. Как только сеть вернётся, дам знать.') : '');

  const lastT = net.samples.length ? net.samples[net.samples.length - 1].t : 0;
  if (lastT !== drawnT) {
    drawnT = lastT;
    lineChart($('#pingChart'), net.samples, {
      floor0: true, step: 5, axis: $('#pingAxis'), empty: tr('Собираю данные…'),
      tip: i => { const p = net.samples[i]; return `<b>${p.v == null ? tr('нет интернета') : p.v + tr(' мс')}</b><span>${fmtDayTime(p.t)}</span>`; },
    });
    renderLog();
  }
}
let drawnT = -1;
export function redraw() { drawnT = -1; render(); }

function renderLog() {
  const now = Date.now();
  const d1 = downtime(net.log, now - 864e5, now);
  const d7 = downtime(net.log, now - 7 * 864e5, now);
  const up = 100 - (d7.total / (7 * 864e5)) * 100;
  setHTML($('#netStats'),
    `<div class="stat"><b>${d1.count}</b><small>${tr('за 24 ч')}</small></div>` +
    `<div class="stat"><b>${d7.total ? fmtDurShort(d7.total) : '0'}</b><small>${tr('без сети за 7 дн')}</small></div>` +
    `<div class="stat"><b>${up >= 99.95 ? '100' : up.toFixed(1).replace('.', DEC)}%</b><small>${tr('время онлайн')}</small></div>`);
  const items = net.log.slice(-50).reverse();
  const li = r => {
    const dur = (r.e ?? now) - r.s;
    return `<li><div class="l-main"><div>${r.a ? '≈ ' : ''}${esc(fmtDayTime(r.s))}${r.e ? ' – ' + fmtTime(r.e) : ''}</div>` +
      `<div class="l-sub">${r.e ? tr('интернета не было') : tr('интернета нет до сих пор')}${r.a ? tr(', время примерное') : ''}</div></div>` +
      `<div class="l-val">${fmtDur(dur)}</div></li>`;
  };
  setHTML($('#netLog'), items.length ? items.slice(0, 5).map(li).join('') : emptyState('check-circle', tr('Пропаданий пока не было'), tr('Я проверяю интернет сам и запишу сюда каждое пропадание.'), 'good'));
  if ($('#netMore').hidden !== (items.length <= 5)) $('#netMore').hidden = items.length <= 5;
  if (items.length > 5 && $('#netMore').open) setHTML($('#netLogAll'), items.slice(5).map(li).join(''));
}

function renderSpeeds() {
  const list = $('#spHistory');
  list.innerHTML = net.speeds.map(s =>
    `<li><span class="l-sub">${esc(fmtDayTime(s.t))}${s.a ? tr(' · авто') : ''}</span><span class="l-val">${DOWN} ${fmtSpeed(s.d)} · ${UP} ${s.u != null ? fmtSpeed(s.u) : '—'} ${tr('Мбит/с')}</span></li>`,
  ).join('') || emptyState('gauge', tr('Замеров пока не было'), tr('Нажми «Измерить скорость» — результат появится здесь.'));
  if (net.speeds[0]) {
    $('#spDown').textContent = fmtSpeed(net.speeds[0].d);
    $('#spUp').textContent = net.speeds[0].u != null ? fmtSpeed(net.speeds[0].u) : '—';
  }
}

export function init() {
  // если приложение закрыли, пока интернета не было, закроем запись примерно
  const open = net.log.length && net.log[net.log.length - 1].e == null ? net.log[net.log.length - 1] : null;
  if (open && prevSeen && Date.now() - prevSeen > 60e3) {
    open.e = Math.max(open.s, prevSeen);
    open.a = 1;
    save('netLog', net.log);
  }
  lastTick = Date.now();

  $('#spStart').addEventListener('click', () => speedTest(false));
  const auto = $('#autoSpeed');
  auto.value = String(settings.autoSpeed);
  auto.addEventListener('change', () => {
    settings.autoSpeed = Number(auto.value);
    saveSettings();
    if (settings.autoSpeed) toast(tr('Буду мерить скорость сам, когда есть Wi-Fi или кабель'));
  });
  on('settings', () => { auto.value = String(settings.autoSpeed); });
  $('#netMore').addEventListener('toggle', renderLog);
  // автозамер скорости: только онлайн и только по Wi-Fi, чтобы не тратить мобильный трафик
  setInterval(() => {
    if (!settings.autoSpeed || !net.online || speedBusy) return;
    const c = navigator.connection;
    if (c && c.type && c.type !== 'wifi' && c.type !== 'ethernet') return;
    const last = net.speeds[0] ? net.speeds[0].t : 0;
    if (Date.now() - last >= settings.autoSpeed * 60e3) speedTest(true);
  }, 60e3);
  $('#netCheckNow').addEventListener('click', () => { check(); toast(tr('Проверяю…'), 1200); });
  window.addEventListener('online', check);
  window.addEventListener('offline', () => setOnline(false, null, null));
  if (navigator.connection) navigator.connection.addEventListener('change', () => { check(); render(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  on('settings', restart);
  on('tab', t => { if (t === 'net') redraw(); });
  renderSpeeds();
  render();
  check();
  restart();
  setInterval(() => { if (!document.hidden) render(); }, 1000);
  setInterval(flushNet, 60e3);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushNet(); });
  window.addEventListener('pagehide', flushNet);
  on('flush', flushNet);
}
