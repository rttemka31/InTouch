// Раздел «Сеть»: есть ли интернет, пинг, скорость, журнал пропаданий.
import {
  $, load, save, settings, saveSettings, on, emit, fmtDur, fmtDurShort, fmtDayTime, fmtTime, fmtSpeed, esc,
  alertUser, prevSeen, toast,
} from './util.js';
import { lineChart } from './chart.js';

const TARGETS = [
  'https://www.gstatic.com/generate_204',
  'https://www.cloudflare.com/cdn-cgi/trace',
];
const SPEED_DOWN = 'https://speed.cloudflare.com/__down?bytes=';
const SPEED_UP = 'https://speed.cloudflare.com/__up';
const MAX_SAMPLES = 360; // примерно час при проверке раз в 10 с

export const net = {
  online: null, // true / false / null — ещё не знаем
  since: Date.now(),
  ping: null,
  samples: load('netSamples', []), // {t, v}
  log: load('netLog', []), // {s, e, a}
  speeds: load('netSpeeds', []), // {t, d, u, p}
};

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
    if (ms == null) ms = await probe(TARGETS[1]);
  }
  checking = false;
  setOnline(ms != null, ms, gap ? gapFrom : null);
}

function setOnline(isOn, ms, gapFrom) {
  const now = Date.now();
  net.ping = ms;
  net.samples.push({ t: now, v: ms });
  if (net.samples.length > MAX_SAMPLES) net.samples.splice(0, net.samples.length - MAX_SAMPLES);
  save('netSamples', net.samples);

  const open = net.log.length && net.log[net.log.length - 1].e == null ? net.log[net.log.length - 1] : null;
  if (!isOn && !open) {
    // интернет пропал (если телефон спал — момент неизвестен, берём середину)
    const s = gapFrom ? Math.round((gapFrom + now) / 2) : now;
    net.log.push({ s, e: null, a: gapFrom ? 1 : 0 });
    if (net.online === true) alertUser('📵 Интернет пропал', 'Проверяю дальше…', { tag: 'net', sound: 'down' });
    net.since = s;
  } else if (isOn && open) {
    open.e = gapFrom ? Math.round((gapFrom + now) / 2) : now;
    if (gapFrom) open.a = 1;
    if (net.online === false) {
      alertUser('📶 Интернет вернулся', 'Его не было ' + fmtDur(open.e - open.s), { tag: 'net', sound: 'up' });
    }
    net.since = open.e;
  } else if (net.online == null) {
    net.since = open ? open.s : (net.log.length ? net.log[net.log.length - 1].e : now);
  }
  if (net.log.length > 300) net.log.splice(0, net.log.length - 300);
  save('netLog', net.log);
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
    alertUser('🐢 Интернет тормозит', 'Пинг держится выше 400 мс, сейчас ' + net.ping + ' мс', { tag: 'slow', sound: 'info' });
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
    btn.textContent = 'Меряю загрузку…';
    down = await measureDown(v => (dEl.textContent = fmtSpeed(v)));
    dEl.textContent = fmtSpeed(down);
    btn.textContent = 'Меряю отдачу…';
    uEl.textContent = '…';
    up = await measureUp();
    uEl.textContent = up != null ? fmtSpeed(up) : '—';
  } catch (e) {
    if (down == null) dEl.textContent = '—';
    uEl.textContent = '—';
    if (!auto) toast('Не получилось измерить скорость. Возможно, сервер теста недоступен в твоей сети.', 5000);
  }
  if (down != null) {
    net.speeds.unshift({ t: Date.now(), d: down, u: up, p: net.ping, a: auto ? 1 : 0 });
    net.speeds = net.speeds.slice(0, 30);
    save('netSpeeds', net.speeds);
  }
  btn.disabled = false;
  btn.textContent = 'Измерить скорость';
  speedBusy = false;
  renderSpeeds();
}

async function measureDown(onProgress) {
  const ctrl = new AbortController();
  const res = await fetch(SPEED_DOWN + 15e6 + '&_=' + Date.now(), { cache: 'no-store', signal: ctrl.signal });
  if (!res.ok || !res.body) throw new Error('bad response');
  const reader = res.body.getReader();
  const t0 = performance.now();
  let bytes = 0;
  let lastUi = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.length;
    const dt = performance.now() - t0;
    if (dt - lastUi > 200) { onProgress((bytes * 8) / dt / 1000); lastUi = dt; }
    if (dt > 7000) { ctrl.abort(); break; }
  }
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
  if (!c) return { type: '—', label: 'тип связи' };
  const names = { wifi: 'Wi-Fi', cellular: 'Мобильная', ethernet: 'Кабель', bluetooth: 'Bluetooth', none: 'Нет', wimax: 'WiMAX', other: 'Другая' };
  const eff = c.effectiveType ? c.effectiveType.toUpperCase() : '';
  if (c.type && c.type !== 'unknown') return { type: names[c.type] || c.type, label: eff ? 'похоже на ' + eff : 'тип связи' };
  // без типа (компьютер) «4G» путает — показываем словами
  const words = { '4G': 'Быстрая', '3G': 'Средняя', '2G': 'Медленная', 'SLOW-2G': 'Очень медленная' };
  return { type: words[eff] || '—', label: 'скорость сети' };
}

export function qualityWord(ms) {
  if (ms == null) return '';
  if (ms < 60) return 'отлично';
  if (ms < 120) return 'хорошо';
  if (ms < 250) return 'средне';
  return 'медленно';
}

export const runSpeedTest = () => speedTest(false);
export const isSpeedBusy = () => speedBusy;

function quality(ms) {
  if (ms == null) return '';
  if (ms < 60) return '🟢 Отлично: подойдёт для игр и видеозвонков';
  if (ms < 120) return '🟢 Хорошо: видео и звонки без проблем';
  if (ms < 250) return '🟡 Средне: сайты открываются, звонки могут подлагивать';
  return '🔴 Медленно: страницы грузятся долго';
}

// ---------- отрисовка ----------
export function render() {
  const hero = $('#netHero');
  if (!hero) return;
  const st = net.online;
  hero.classList.toggle('good', st === true);
  hero.classList.toggle('bad', st === false);
  $('#netDot').className = 'big-dot ' + (st === true ? 'good' : st === false ? 'bad' : '');
  $('#netTitle').textContent = st == null ? 'Проверяю…' : st ? 'Интернет есть' : 'Нет интернета';
  $('#netSub').textContent = st == null ? '' : (st ? 'работает уже ' : 'не работает уже ') + fmtDur(Date.now() - net.since);
  $('#netPing').textContent = net.ping != null ? net.ping : '—';
  const ok = net.samples.filter(s => s.v != null).slice(-10);
  $('#netAvg').textContent = ok.length ? Math.round(ok.reduce((a, s) => a + s.v, 0) / ok.length) : '—';
  const ci = connInfo();
  $('#netType').textContent = ci.type;
  $('#netTypeL').textContent = ci.label;
  $('#netQuality').textContent = st ? quality(net.ping) : st === false ? 'Проверяю каждые ' + settings.netInterval + ' с. Как только сеть вернётся, дам знать.' : '';

  const pill = $('#pillNet');
  pill.querySelector('.dot').className = 'dot ' + (st === true ? (net.ping > 250 ? 'warn' : 'good') : st === false ? 'bad' : '');
  pill.querySelector('span').textContent = st == null ? 'Сеть…' : st ? (net.ping != null ? net.ping + ' мс' : 'Онлайн') : 'Нет сети';

  if ($('#tab-net').classList.contains('active')) {
    const lastT = net.samples.length ? net.samples[net.samples.length - 1].t : 0;
    if (lastT !== drawnT) {
      drawnT = lastT;
      lineChart($('#pingChart'), net.samples, { floor0: true, step: 5, axis: $('#pingAxis'), empty: 'Собираю данные…' });
    }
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
  $('#netStats').innerHTML =
    `<div class="stat"><b>${d1.count}</b><small>за 24 ч</small></div>` +
    `<div class="stat"><b>${d7.total ? fmtDurShort(d7.total) : '0'}</b><small>без сети за 7 дн</small></div>` +
    `<div class="stat"><b>${up >= 99.95 ? '100' : up.toFixed(1).replace('.', ',')}%</b><small>время онлайн</small></div>`;
  const items = net.log.slice(-50).reverse();
  const li = r => {
    const dur = (r.e ?? now) - r.s;
    return `<li><div class="l-main"><div>${r.a ? '≈ ' : ''}${esc(fmtDayTime(r.s))}${r.e ? ' – ' + fmtTime(r.e) : ''}</div>` +
      `<div class="l-sub">${r.e ? 'интернета не было' : 'интернета нет до сих пор'}${r.a ? ', время примерное' : ''}</div></div>` +
      `<div class="l-val">${fmtDur(dur)}</div></li>`;
  };
  $('#netLog').innerHTML = items.length ? items.slice(0, 5).map(li).join('') : '<li class="empty">Пропаданий пока не было 👍</li>';
  $('#netMore').hidden = items.length <= 5;
  if (items.length > 5 && $('#netMore').open) $('#netLogAll').innerHTML = items.slice(5).map(li).join('');
}

function renderSpeeds() {
  const list = $('#spHistory');
  list.innerHTML = net.speeds.map(s =>
    `<li><span class="l-sub">${esc(fmtDayTime(s.t))}${s.a ? ' · авто' : ''}</span><span class="l-val">↓ ${fmtSpeed(s.d)} · ↑ ${s.u != null ? fmtSpeed(s.u) : '—'} Мбит/с</span></li>`,
  ).join('') || '<li class="empty">Замеров пока не было</li>';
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
    if (settings.autoSpeed) toast('Буду мерить скорость сам, когда есть Wi-Fi или кабель');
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
  $('#netCheckNow').addEventListener('click', () => { check(); toast('Проверяю…', 1200); });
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
}
