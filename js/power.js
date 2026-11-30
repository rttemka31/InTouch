// Раздел «Свет»: отслеживаем свет по зарядке телефона, журнал, напряжение, режим монитора.
import {
  $, load, save, settings, on, emit, fmtDur, fmtDurShort, fmtClock, fmtDayTime, fmtTime, esc,
  alertUser, prevSeen, toast, dayStart, WEEKDAYS, uid, isMobile,
} from './util.js';
import { lineChart } from './chart.js';
import { downtime, net } from './net.js';

export const power = {
  supported: null,
  charging: null,
  level: null,
  battery: null,
  log: load('powerLog', []), // {id, s, e, a: примерно, m: вручную}
  mon: load('powerMon', { state: null, since: Date.now() }), // state: on | off | idle
  volts: load('volts', []), // {t, v}
};

let lastTick = Date.now();
const GAP = 90e3;

// Телефон, ноутбук или компьютер без батареи (тогда Chrome показывает 100% и «заряжается»).
function device() {
  if (isMobile) return 'phone';
  if (power.upsMode) return 'pc';
  if (power.level != null && (power.level < 1 || power.charging === false)) return 'laptop';
  return 'pc';
}
const DEV = { phone: 'Телефон', laptop: 'Ноутбук', pc: 'Компьютер' };

const openOutage = () => {
  const r = power.log[power.log.length - 1];
  return r && r.e == null ? r : null;
};

function persist() {
  if (power.log.length > 500) power.log.splice(0, power.log.length - 500);
  save('powerLog', power.log);
  save('powerMon', power.mon);
}

function startOutage(when, approx, manual) {
  if (openOutage()) return;
  power.log.push({ id: uid(), s: when, e: null, a: approx ? 1 : 0, m: manual ? 1 : 0 });
  power.mon.state = 'off';
  power.mon.since = when;
  persist();
  alertUser('🕯️ Свет пропал', 'Время: ' + fmtTime(when) + (approx ? ' (примерно)' : ''), { tag: 'power', sound: 'down', vib: [400, 150, 400] });
  emit('power');
}

function endOutage(when, approx) {
  const r = openOutage();
  if (!r) return;
  r.e = Math.max(r.s, when);
  if (approx) r.a = 1;
  power.mon.state = power.charging ? 'on' : 'idle';
  power.mon.since = r.e;
  persist();
  alertUser('💡 Свет дали!', 'Света не было ' + fmtDur(r.e - r.s), { tag: 'power', sound: 'up' });
  emit('power');
  emit('powerRestored', r);
}

// Реакция на состояние зарядки. from — время, с которого мы «не смотрели».
function applyCharging(charging, from) {
  const now = Date.now();
  const unsure = from != null && now - from > GAP;
  const when = unsure ? Math.round((from + now) / 2) : now;
  const st = power.mon.state;
  const open = openOutage();
  if (charging) {
    if (open && !open.m) endOutage(when, unsure);
    else if (!open && st !== 'on') { power.mon.state = 'on'; power.mon.since = now; }
  } else if (st === 'on') {
    startOutage(when, unsure, false);
  } else if (st == null) {
    power.mon.state = 'idle';
  }
  persist();
  render();
}

async function initBattery() {
  if (!navigator.getBattery) { power.supported = false; render(); return; }
  try {
    const b = await navigator.getBattery();
    power.battery = b;
    power.supported = true;
    power.charging = b.charging;
    power.level = b.level;
    applyCharging(b.charging, prevSeen);
    b.addEventListener('chargingchange', () => {
      if (power.upsMode) return; // с ИБП свет определяем по нему
      power.charging = b.charging;
      applyCharging(b.charging, lastTick);
    });
    b.addEventListener('levelchange', () => { power.level = b.level; render(); });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden || power.upsMode) return;
      // событие могло потеряться, пока страница спала
      if (b.charging !== power.charging) {
        power.charging = b.charging;
        applyCharging(b.charging, lastTick);
      }
      power.level = b.level;
      render();
    });
  } catch (e) {
    power.supported = false;
    render();
  }
}

// ---------- ИБП (данные от сервера на компьютере) ----------
let upsLowAlerted = false;
function handleUps(u) {
  const card = $('#upsCard');
  if (!u) {
    power.ups = null;
    card.hidden = true;
    return;
  }
  const prev = power.ups;
  power.ups = u;
  power.upsMode = true;
  power.supported = true;
  card.hidden = false;
  if (!prev || prev.onBattery !== u.onBattery) {
    power.charging = !u.onBattery;
    applyCharging(!u.onBattery, prev ? lastTick : prevSeen);
  }
  if (u.onBattery && u.pct <= 25 && !upsLowAlerted) {
    upsLowAlerted = true;
    alertUser('🔋 ИБП садится: ' + u.pct + '%', 'Сохрани работу: скоро компьютер выключится', { tag: 'ups', sound: 'down', vib: [500, 200, 500] });
  }
  if (!u.onBattery) upsLowAlerted = false;
  renderUps();
}

export function upsSummary() {
  const u = power.ups;
  if (!u) return null;
  const rt = u.runtime ? 'хватит на ~' + fmtDur(u.runtime * 60e3) : '';
  if (u.onBattery) return { cls: u.pct <= 25 ? 'bad' : 'warn', value: u.pct + '%', sub: 'работает от батареи' + (rt ? ' · ' + rt : '') };
  return { cls: 'good', value: u.pct + '%', sub: (u.pct >= 99 ? 'от сети, заряжен' : 'от сети, заряжается') };
}

function renderUps() {
  const u = power.ups;
  if (!u || !$('#tab-power').classList.contains('active')) return;
  const s = upsSummary();
  $('#upsName').textContent = u.name || 'ИБП';
  $('#upsPct').textContent = u.pct + '%';
  $('#upsPct').className = 'ups-pct ' + s.cls;
  const bar = $('#upsBar');
  bar.style.width = Math.max(2, Math.min(100, u.pct)) + '%';
  bar.className = u.pct <= 25 ? 'high' : u.onBattery ? 'mid' : '';
  $('#upsState').textContent = u.onBattery ? '⚡ Света нет — компьютер работает от батареи ИБП' : '🔌 ИБП работает от сети';
  $('#upsRun').textContent = u.runtime ? 'Заряда хватит примерно на ' + fmtDur(u.runtime * 60e3) : (u.onBattery ? 'Время работы ИБП не сообщает' : '');
}

// ---------- отрисовка ----------
const shortDur = ms => {
  const m = Math.round(ms / 60000);
  if (!m) return '0';
  if (m < 60) return m + 'м';
  const h = m / 60;
  return (h < 10 ? h.toFixed(1).replace('.', ',').replace(',0', '') : Math.round(h)) + 'ч';
};

export function render() {
  const hero = $('#powHero');
  if (!hero) return;
  const st = power.mon.state;
  const open = openOutage();
  const off = st === 'off' && open;
  const now = Date.now();
  hero.classList.toggle('bad', !!off);
  hero.classList.toggle('good', st === 'on');
  hero.classList.toggle('warn', !off && st !== 'on');

  const icon = $('#powIcon'), title = $('#powTitle'), sub = $('#powSub'), timer = $('#powTimer');
  let actions = '';
  if (off) {
    icon.textContent = '🕯️';
    title.textContent = 'Света нет';
    sub.textContent = 'с ' + fmtDayTime(open.s) + (open.a ? ' (примерно)' : '') + (open.m ? ', отмечено вручную' : '');
    timer.hidden = false;
    timer.textContent = fmtClock(now - open.s);
    if (!open.m) actions += `<button class="btn ghost small" data-act="notOutage">${isMobile ? 'Это я снял(а) телефон с зарядки' : 'Это я отключил(а) зарядку'}</button>`;
    else actions += '<button class="btn small" data-act="manOn">💡 Свет дали</button>';
  } else if (st === 'on') {
    icon.textContent = '💡';
    title.textContent = 'Свет есть';
    const d = device();
    sub.textContent = (d === 'pc' ? 'Компьютер работает от сети' : DEV[d] + ' заряжается от сети') + ', уже ' + fmtDur(now - (power.mon.since || now));
    timer.hidden = true;
  } else if (power.supported === false) {
    icon.textContent = '❔';
    title.textContent = 'Нет данных о зарядке';
    sub.textContent = 'Этот браузер их не даёт. Открой приложение в Google Chrome или отмечай свет вручную.';
    timer.hidden = true;
  } else if (power.supported == null) {
    icon.textContent = '⏳';
    title.textContent = 'Проверяю зарядку…';
    sub.textContent = '';
    timer.hidden = true;
  } else {
    icon.textContent = '🔌';
    title.textContent = isMobile ? 'Поставь телефон на зарядку' : 'Подключи ноутбук к розетке';
    sub.textContent = 'Тогда я замечу, когда пропадёт свет.';
    timer.hidden = true;
  }
  $('#powActions').innerHTML = actions;

  const bat = $('#powBattery');
  if (power.level != null && device() !== 'pc') {
    const pct = Math.round(power.level * 100);
    let txt = '🔋 ' + pct + '% · ' + (power.charging ? 'заряжается' : 'не заряжается');
    const b = power.battery;
    if (b && !b.charging && isFinite(b.dischargingTime) && b.dischargingTime > 0) txt += ' · хватит примерно на ' + fmtDur(b.dischargingTime * 1000);
    bat.textContent = txt;
  } else bat.textContent = '';

  const pill = $('#pillPower');
  pill.querySelector('.dot').className = 'dot ' + (off ? 'bad' : st === 'on' ? 'good' : '');
  pill.querySelector('span').textContent = off ? 'Нет ' + fmtClock(now - open.s) : st === 'on' ? 'Свет есть' : 'Не на зарядке';

  if ($('#tab-power').classList.contains('active')) { renderStats(); renderLog(); }
  if (!$('#monitor').hidden) renderMonitor();
}

function renderStats() {
  const now = Date.now();
  const d1 = downtime(power.log, now - 864e5, now);
  const d7 = downtime(power.log, now - 7 * 864e5, now);
  $('#powStats').innerHTML =
    `<div class="stat"><b>${d1.count}</b><small>раз за 24 ч</small></div>` +
    `<div class="stat"><b>${d7.total ? fmtDurShort(d7.total) : '0'}</b><small>всего за 7 дн</small></div>` +
    `<div class="stat"><b>${d7.longest ? fmtDurShort(d7.longest) : '—'}</b><small>самое долгое</small></div>`;
  const days = [];
  const today = dayStart(now);
  for (let i = 29; i >= 0; i--) {
    const s = dayStart(today - i * 864e5 + 3 * 3600e3);
    days.push({ s, d: downtime(power.log, s, s + 864e5).total });
  }
  const max = Math.max(3600e3, ...days.map(d => d.d));
  const html = days.map(d => {
    const dt = new Date(d.s);
    const label = d.s === today ? 'сег' : WEEKDAYS[dt.getDay()];
    const tip = `${dt.getDate()}.${String(dt.getMonth() + 1).padStart(2, '0')}: ${d.d ? 'без света ' + fmtDur(d.d) : 'свет был весь день'}`;
    return `<div class="bar${d.s === today ? ' today' : ''}" title="${tip}"><b>${shortDur(d.d)}</b><i class="${d.d ? '' : 'zero'}" style="height:${Math.max(2, (d.d / max) * 80)}%"></i>` +
      `<small>${label}<br>${dt.getDate()}</small></div>`;
  }).join('');
  const bars = $('#powBars');
  if (bars.dataset.html !== html) {
    bars.innerHTML = html;
    bars.dataset.html = html;
    const sc = $('#powBarsScroll');
    if (!sc.dataset.scrolled) { sc.scrollLeft = sc.scrollWidth; if (sc.scrollWidth > sc.clientWidth) sc.dataset.scrolled = '1'; }
  }
}

function renderLog() {
  const now = Date.now();
  const items = power.log.slice(-60).reverse();
  const li = r => `<li><div class="l-main"><div>${r.a ? '≈ ' : ''}${esc(fmtDayTime(r.s))}${r.e ? ' – ' + fmtTime(r.e) : ''}</div>` +
    `<div class="l-sub">${r.e ? 'света не было' : 'света нет сейчас'}${r.m ? ', вручную' : ''}${r.a ? ', время примерное' : ''}</div></div>` +
    `<div class="l-val">${fmtDur((r.e ?? now) - r.s)}</div><button class="x" data-del="${esc(r.id || r.s)}" aria-label="Удалить">×</button></li>`;
  $('#powLog').innerHTML = items.length ? items.slice(0, 5).map(li).join('') : '<li class="empty">Отключений пока не записано</li>';
  $('#powMore').hidden = items.length <= 5;
  if (items.length > 5 && $('#powMore').open) $('#powLogAll').innerHTML = items.slice(5).map(li).join('');
}

// ---------- напряжение ----------
function voltLevel(v) {
  if (v < settings.vMin) return { cls: 'bad', txt: 'Низкое напряжение' };
  if (v > settings.vMax) return { cls: 'bad', txt: 'Высокое напряжение' };
  return { cls: 'good', txt: 'В норме' };
}

function renderVolts() {
  const vs = power.volts;
  const last = vs[vs.length - 1];
  const box = $('#voltNow');
  $('#voltSummary').textContent = last ? 'последнее: ' + String(last.v).replace('.', ',') + ' В' : 'записи вручную';
  if (last) {
    const l = voltLevel(last.v);
    box.innerHTML = `<div class="volt-big ${l.cls}"><b>${String(last.v).replace('.', ',')} В</b><span>${l.txt}</span></div><div class="l-sub">${esc(fmtDayTime(last.t))}</div>`;
  } else box.innerHTML = '';
  const now = Date.now();
  const week = vs.filter(p => p.t > now - 7 * 864e5);
  const shown = vs.slice(-150);
  if ($('#voltCard').open) {
    lineChart($('#voltChart'), shown, {
      band: [settings.vMin, settings.vMax], dots: true, step: 26, axis: $('#voltAxis'), empty: 'Запиши первое значение',
      tip: i => { const p = shown[i]; const l = voltLevel(p.v); return `<b>${String(p.v).replace('.', ',')} В</b><span>${l.txt.toLowerCase()} · ${fmtDayTime(p.t)}</span>`; },
    });
  }
  if (week.length) {
    const arr = week.map(p => p.v);
    const avg = arr.reduce((a, b) => a + b, 0) / arr.length;
    const f = n => String(Math.round(n * 10) / 10).replace('.', ',');
    $('#voltStats').innerHTML = `<div class="stat"><b>${f(Math.min(...arr))} В</b><small>минимум 7 дн</small></div>` +
      `<div class="stat"><b>${f(avg)} В</b><small>среднее</small></div>` +
      `<div class="stat"><b>${f(Math.max(...arr))} В</b><small>максимум</small></div>`;
  } else $('#voltStats').innerHTML = '';
  $('#voltLog').innerHTML = vs.slice(-50).reverse().map(p => {
    const l = voltLevel(p.v);
    return `<li><span class="l-sub">${esc(fmtDayTime(p.t))}</span><span class="l-val" style="color:var(--${l.cls})">${String(p.v).replace('.', ',')} В</span><button class="x" data-vdel="${p.t}" aria-label="Удалить">×</button></li>`;
  }).join('');
}

function addVolt(e) {
  e.preventDefault();
  const inp = $('#voltInput');
  const v = parseFloat(String(inp.value).replace(',', '.'));
  if (!isFinite(v) || v < 0 || v > 400) { toast('Введи напряжение числом, например 221'); return; }
  if (v > 0 && v < 50) { toast('Слишком мало для сети 220 В. Проверь, нет ли опечатки.'); return; }
  power.volts.push({ t: Date.now(), v: Math.round(v * 10) / 10 });
  if (power.volts.length > 1000) power.volts.splice(0, power.volts.length - 1000);
  save('volts', power.volts);
  inp.value = '';
  inp.blur();
  const l = voltLevel(v);
  if (v === 0) toast('Записал 0 В — похоже, света нет.');
  else if (l.cls === 'bad') alertUser('⚠️ ' + l.txt + ': ' + v + ' В', 'Норма ' + settings.vMin + '–' + settings.vMax + ' В. Лучше отключить чувствительную технику.', { tag: 'volt', sound: 'down' });
  else toast('Записал: ' + v + ' В — в норме');
  renderVolts();
}

// ---------- режим монитора ----------
let wakeLock = null;
let monTimer = null;
let moveTimer = null;
let lastTap = 0;

async function requestWake() {
  if (!('wakeLock' in navigator)) return false;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    return true;
  } catch (e) { return false; }
}

async function enterMonitor() {
  const m = $('#monitor');
  m.hidden = false;
  try { if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen(); } catch (e) { /* ignore */ }
  const ok = await requestWake();
  if (!ok) toast('Не получилось запретить экрану гаснуть. Увеличь время отключения экрана в настройках.', 6000);
  renderMonitor();
  monTimer = setInterval(renderMonitor, 1000);
  moveTimer = setInterval(moveMonitor, 60e3);
}

function exitMonitor() {
  $('#monitor').hidden = true;
  clearInterval(monTimer);
  clearInterval(moveTimer);
  if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
  if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
}

function moveMonitor() {
  // понемногу двигаем текст, чтобы экран не выгорал
  const box = $('#monBox');
  box.style.left = 30 + Math.random() * 40 + '%';
  box.style.top = 25 + Math.random() * 45 + '%';
}

function renderMonitor() {
  const now = new Date();
  $('#monClock').textContent = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
  const open = openOutage();
  const st = $('#monState');
  if (power.mon.state === 'off' && open) {
    st.className = 'mon-state off';
    st.textContent = '🕯️ Света нет ' + fmtClock(Date.now() - open.s);
  } else if (power.mon.state === 'on') {
    st.className = 'mon-state on';
    st.textContent = '💡 Свет есть';
  } else {
    st.className = 'mon-state';
    st.textContent = '🔌 ' + DEV[device()] + ' не на зарядке';
  }
  $('#monNet').textContent = net.online == null ? '' : net.online ? '📶 Интернет есть' + (net.ping != null ? ', ' + net.ping + ' мс' : '') : '📵 Нет интернета';
}

export function init() {
  $('#monitorBtn').addEventListener('click', enterMonitor);
  $('#monitor').addEventListener('click', () => {
    const t = Date.now();
    if (t - lastTap < 450) exitMonitor();
    lastTap = t;
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !$('#monitor').hidden) requestWake();
  });

  $('#manOff').addEventListener('click', () => {
    if (openOutage()) { toast('Отключение уже записывается'); return; }
    startOutage(Date.now(), false, true);
    render();
  });
  $('#manOn').addEventListener('click', () => {
    if (!openOutage()) { toast('Сейчас отключение не записывается'); return; }
    endOutage(Date.now(), false);
    render();
  });
  $('#powActions').addEventListener('click', e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'notOutage') {
      power.log.pop();
      power.mon.state = 'idle';
      power.mon.since = Date.now();
      persist();
      toast('Понял, это не отключение. Поставишь на зарядку — снова начну следить.');
      render();
    } else if (act === 'manOn') {
      endOutage(Date.now(), false);
      render();
    }
  });
  const delLog = e => {
    const id = e.target.closest('[data-del]')?.dataset.del;
    if (!id) return;
    const i = power.log.findIndex(r => String(r.id || r.s) === id);
    if (i < 0) return;
    const wasOpen = power.log[i].e == null;
    power.log.splice(i, 1);
    if (wasOpen) { power.mon.state = power.charging ? 'on' : 'idle'; power.mon.since = Date.now(); }
    persist();
    render();
  };
  $('#powLog').addEventListener('click', delLog);
  $('#powLogAll').addEventListener('click', delLog);
  $('#powMore').addEventListener('toggle', renderLog);
  $('#voltCard').addEventListener('toggle', renderVolts);
  $('#voltForm').addEventListener('submit', addVolt);
  $('#voltLog').addEventListener('click', e => {
    const t = e.target.closest('[data-vdel]')?.dataset.vdel;
    if (!t) return;
    power.volts = power.volts.filter(p => String(p.t) !== t);
    save('volts', power.volts);
    renderVolts();
  });

  on('tab', t => { if (t === 'power') { render(); renderVolts(); renderUps(); } });
  on('ups', handleUps);
  on('settings', () => { if ($('#tab-power').classList.contains('active')) renderVolts(); });
  setInterval(() => { lastTick = Date.now(); if (!document.hidden) render(); }, 1000);
  initBattery();
  render();
}

// Коротко для «Главной».
export function summary() {
  const st = power.mon.state;
  const open = openOutage();
  const now = Date.now();
  if (st === 'off' && open) return { cls: 'bad', value: 'Нет света', sub: 'уже ' + fmtClock(now - open.s) };
  if (st === 'on') {
    const d = device();
    return { cls: 'good', value: 'Есть', sub: (d === 'pc' ? 'работает от сети' : 'заряжается от сети') + ' · ' + fmtDurShort(now - (power.mon.since || now)) };
  }
  if (power.supported === false) return { cls: '', value: '?', sub: 'нет данных о зарядке' };
  if (power.supported == null) return { cls: '', value: '…', sub: 'проверяю зарядку' };
  return { cls: 'warn', value: '?', sub: isMobile ? 'поставь телефон на зарядку' : 'подключи зарядку' };
}

export function clearLogs() {
  power.log = [];
  power.mon = { state: power.charging ? 'on' : power.supported ? 'idle' : null, since: Date.now() };
  persist();
  render();
}
