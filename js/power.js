// Раздел «Свет»: отслеживаем свет по зарядке телефона, журнал, напряжение, режим монитора.
import {
  $, load, save, settings, on, emit, fmtDur, fmtDurShort, fmtClock, fmtDayTime, fmtTime, esc,
  alertUser, prevSeen, toast, dayStart, WEEKDAYS, uid, isMobile, setText, setHTML, setCls, setBar, setAlarm,
} from './util.js';
import { lineChart } from './chart.js';
import { downtime, net } from './net.js';
import { tr, DEC } from './i18n.js';
import { icon as ic, iconText, emptyState } from './icons.js';

export const power = {
  supported: null,
  charging: null,
  level: null,
  battery: null,
  log: load('powerLog', []).filter(r => r && typeof r.s === 'number' && isFinite(r.s)), // {id, s, e, a: примерно, m: вручную}
  mon: load('powerMon', { state: null, since: Date.now() }), // state: on | off | idle
  volts: load('volts', []).filter(p => p && isFinite(p.t) && isFinite(p.v)), // {t, v}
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
const DEV = { phone: tr('Телефон'), laptop: tr('Ноутбук'), pc: tr('Компьютер') };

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
  alertUser(tr('🕯️ Свет пропал'), tr('Время: ') + fmtTime(when) + (approx ? tr(' (примерно)') : ''), { tag: 'power', sound: 'down', vib: [400, 150, 400] });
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
  alertUser(tr('💡 Свет дали!'), tr('Света не было ') + fmtDur(r.e - r.s), { tag: 'power', sound: 'up' });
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
    if (power.upsMode) {
      power.upsMode = false;
      const b = power.battery;
      if (b) { power.charging = b.charging; power.level = b.level; applyCharging(b.charging, lastTick); }
    }
    power.ups = null;
    if (!card.hidden) card.hidden = true;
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
    alertUser(tr('🔋 ИБП садится: ') + u.pct + '%', tr('Сохрани работу: скоро компьютер выключится'), { tag: 'ups', sound: 'down', vib: [500, 200, 500] });
  }
  if (!u.onBattery) upsLowAlerted = false;
  renderUps();
}

export function upsSummary() {
  const u = power.ups;
  if (!u) return null;
  const rt = u.runtime ? tr('хватит на ~') + fmtDur(u.runtime * 60e3) : '';
  if (u.onBattery) return { cls: u.pct <= 25 ? 'bad' : 'warn', value: u.pct + '%', sub: tr('работает от батареи') + (rt ? ' · ' + rt : '') };
  return { cls: 'good', value: u.pct + '%', sub: (u.pct >= 99 ? tr('от сети, заряжен') : tr('от сети, заряжается')) };
}

function renderUps() {
  const u = power.ups;
  if (!u || !$('#tab-power').classList.contains('active')) return;
  const s = upsSummary();
  setText($('#upsName'), u.name || tr('ИБП'));
  setText($('#upsPct'), u.pct + '%');
  setCls($('#upsPct'), 'ups-pct ' + s.cls);
  const bar = $('#upsBar');
  setBar(bar, Math.max(2, Math.min(100, u.pct)) / 100);
  setCls(bar, u.pct <= 25 ? 'high' : u.onBattery ? 'mid' : '');
  setHTML($('#upsState'), iconText(u.onBattery ? tr('⚡ Света нет — компьютер работает от батареи ИБП') : tr('🔌 ИБП работает от сети')));
  setText($('#upsRun'), u.runtime ? tr('Заряда хватит примерно на ') + fmtDur(u.runtime * 60e3) : (u.onBattery ? tr('Время работы ИБП не сообщает') : ''));
}

// ---------- отрисовка ----------
const shortDur = ms => {
  const m = Math.round(ms / 60000);
  if (!m) return '0';
  if (m < 60) return m + tr('м');
  const h = m / 60;
  return (h < 10 ? h.toFixed(1).replace('.', DEC).replace(',0', '') : Math.round(h)) + tr('ч');
};

export function render() {
  const hero = $('#powHero');
  if (!hero) return;
  const st = power.mon.state;
  const open = openOutage();
  const off = st === 'off' && open;
  const now = Date.now();
  // значок в шапке виден в любом разделе
  const pill = $('#pillPower');
  setCls(pill.querySelector('.dot'), 'dot ' + (off ? 'bad' : st === 'on' ? 'good' : ''));
  setAlarm('power', off);
  setText(pill.querySelector('span'), off ? tr('Нет {0}', fmtClock(now - open.s)) : st === 'on' ? tr('Свет есть') : tr('Не на зарядке'));
  if (!$('#monitor').hidden) renderMonitor();
  if (!$('#tab-power').classList.contains('active')) return;
  const hk = (off ? 'bad' : '') + (st === 'on' ? 'good' : '') + (!off && st !== 'on' ? 'warn' : '');
  if (hero._k !== hk) {
    hero.classList.toggle('bad', !!off);
    hero.classList.toggle('good', st === 'on');
    hero.classList.toggle('warn', !off && st !== 'on');
    hero._k = hk;
  }

  const icon = $('#powIcon'), title = $('#powTitle'), sub = $('#powSub'), timer = $('#powTimer');
  let actions = '';
  if (off) {
    setHTML(icon, ic('bulb-off'));
    setText(title, tr('Света нет'));
    setText(sub, tr('с {0}', fmtDayTime(open.s)) + (open.a ? tr(' (примерно)') : '') + (open.m ? tr(', отмечено вручную') : ''));
    if (timer.hidden) timer.hidden = false;
    setText(timer, fmtClock(now - open.s));
    if (!open.m) actions += `<button class="btn ghost small" data-act="notOutage">${isMobile ? tr('Это я снял(а) телефон с зарядки') : tr('Это я отключил(а) зарядку')}</button>`;
    else actions += `<button class="btn small" data-act="manOn">${ic('bulb')}${tr('Свет дали')}</button>`;
  } else if (st === 'on') {
    setHTML(icon, ic('bulb'));
    setText(title, tr('Свет есть'));
    const d = device();
    setText(sub, (d === 'pc' ? tr('Компьютер работает от сети') : DEV[d] + tr(' заряжается от сети')) + tr(', уже ') + fmtDur(now - (power.mon.since || now)));
    if (!timer.hidden) timer.hidden = true;
  } else if (power.supported === false) {
    setHTML(icon, ic('help'));
    setText(title, tr('Нет данных о зарядке'));
    setText(sub, tr('Этот браузер их не даёт. Открой приложение в Google Chrome или отмечай свет вручную.'));
    if (!timer.hidden) timer.hidden = true;
  } else if (power.supported == null) {
    setHTML(icon, ic('hourglass'));
    setText(title, tr('Проверяю зарядку…'));
    setText(sub, '');
    if (!timer.hidden) timer.hidden = true;
  } else {
    setHTML(icon, ic('plug'));
    setText(title, isMobile ? tr('Поставь телефон на зарядку') : tr('Подключи ноутбук к розетке'));
    setText(sub, tr('Тогда я замечу, когда пропадёт свет.'));
    if (!timer.hidden) timer.hidden = true;
  }
  setHTML($('#powActions'), actions);

  const bat = $('#powBattery');
  if (power.level != null && device() !== 'pc') {
    const pct = Math.round(power.level * 100);
    let txt = pct + '% · ' + (power.charging ? tr('заряжается') : tr('не заряжается'));
    const b = power.battery;
    if (b && !b.charging && isFinite(b.dischargingTime) && b.dischargingTime > 0) txt += tr(' · хватит примерно на ') + fmtDur(b.dischargingTime * 1000);
    setHTML(bat, ic(power.charging ? 'plug' : 'battery') + txt);
  } else setHTML(bat, '');

  renderStats();
  renderLog();
}

let statsKey = '';
function renderStats() {
  const now = Date.now();
  // статистика за 30 дней меняется редко: пересчитываем при новой записи или раз в 30 секунд
  const lastRec = power.log[power.log.length - 1];
  const key = power.log.length + ':' + (lastRec ? lastRec.e || 0 : 0) + ':' + Math.floor(now / 30e3);
  if (key === statsKey) return;
  statsKey = key;
  const d1 = downtime(power.log, now - 864e5, now);
  const d7 = downtime(power.log, now - 7 * 864e5, now);
  setHTML($('#powStats'),
    `<div class="stat"><b>${d1.count}</b><small>${tr('раз за 24 ч')}</small></div>` +
    `<div class="stat"><b>${d7.total ? fmtDurShort(d7.total) : '0'}</b><small>${tr('всего за 7 дн')}</small></div>` +
    `<div class="stat"><b>${d7.longest ? fmtDurShort(d7.longest) : '—'}</b><small>${tr('самое долгое')}</small></div>`);
  const days = [];
  const today = dayStart(now);
  for (let i = 29; i >= 0; i--) {
    const s = dayStart(today - i * 864e5 + 3 * 3600e3);
    days.push({ s, d: downtime(power.log, s, s + 864e5).total });
  }
  const max = Math.max(3600e3, ...days.map(d => d.d));
  const html = days.map(d => {
    const dt = new Date(d.s);
    const label = WEEKDAYS[dt.getDay()];
    const tip = `${dt.getDate()}.${String(dt.getMonth() + 1).padStart(2, '0')}: ${d.d ? tr('без света ') + fmtDur(d.d) : tr('свет был весь день')}`;
    return `<div class="bar${d.s === today ? ' today' : ''}" title="${tip}"><b>${shortDur(d.d)}</b><i class="${d.d ? '' : 'zero'}" style="height:${Math.max(2, (d.d / max) * 80)}%"></i>` +
      `<small>${label}<br>${dt.getDate()}</small></div>`;
  }).join('');
  const bars = $('#powBars');
  if (bars.dataset.html !== html) {
    bars.innerHTML = html;
    bars.dataset.html = html;
    const sc = $('#powBarsScroll');
    if (!sc.dataset.scrolled) { sc.scrollLeft = sc.scrollWidth; if (sc.scrollWidth > sc.clientWidth) sc.dataset.scrolled = '1'; }
    edges(sc);
  }
}

// у листаемых столбиков край, за которым есть ещё дни, мягко гаснет — обрезанный столбик не выглядит ошибкой
function edges(sc) {
  const max = sc.scrollWidth - sc.clientWidth;
  sc.classList.toggle('more-l', sc.scrollLeft > 2);
  sc.classList.toggle('more-r', sc.scrollLeft < max - 2);
}

function renderLog() {
  const now = Date.now();
  const items = power.log.slice(-60).reverse();
  const li = r => `<li><div class="l-main"><div>${r.a ? '≈ ' : ''}${esc(fmtDayTime(r.s))}${r.e ? ' – ' + fmtTime(r.e) : ''}</div>` +
    `<div class="l-sub">${r.e ? tr('света не было') : tr('света нет сейчас')}${r.m ? tr(', вручную') : ''}${r.a ? tr(', время примерное') : ''}</div></div>` +
    `<div class="l-val">${fmtDur((r.e ?? now) - r.s)}</div><button class="x" data-del="${esc(r.id || r.s)}" aria-label="${tr('Удалить')}">×</button></li>`;
  setHTML($('#powLog'), items.length ? items.slice(0, 5).map(li).join('') : emptyState('bulb', tr('Отключений пока не записано'), isMobile ? tr('Держи телефон на зарядке — я замечу, когда пропадёт свет.') : tr('Держи ноутбук на зарядке — я замечу, когда пропадёт свет.')));
  if ($('#powMore').hidden !== (items.length <= 5)) $('#powMore').hidden = items.length <= 5;
  if (items.length > 5 && $('#powMore').open) setHTML($('#powLogAll'), items.slice(5).map(li).join(''));
}

// ---------- напряжение ----------
function voltLevel(v) {
  if (v < settings.vMin) return { cls: 'bad', txt: tr('Низкое напряжение') };
  if (v > settings.vMax) return { cls: 'bad', txt: tr('Высокое напряжение') };
  return { cls: 'good', txt: tr('В норме') };
}

function renderVolts() {
  const vs = power.volts;
  const last = vs[vs.length - 1];
  const box = $('#voltNow');
  $('#voltSummary').textContent = last ? tr('последнее: ') + String(last.v).replace('.', DEC) + tr(' В') : tr('записи вручную');
  if (last) {
    const l = voltLevel(last.v);
    box.innerHTML = `<div class="volt-big ${l.cls}"><b>${String(last.v).replace('.', DEC)} ${tr('В')}</b><span>${l.txt}</span></div><div class="l-sub">${esc(fmtDayTime(last.t))}</div>`;
  } else box.innerHTML = '';
  const now = Date.now();
  const week = vs.filter(p => p.t > now - 7 * 864e5);
  const shown = vs.slice(-150);
  if ($('#voltCard').open) {
    lineChart($('#voltChart'), shown, {
      band: [settings.vMin, settings.vMax], dots: true, step: 26, axis: $('#voltAxis'), empty: tr('Запиши первое значение'),
      tip: i => { const p = shown[i]; const l = voltLevel(p.v); return `<b>${String(p.v).replace('.', DEC)} ${tr('В')}</b><span>${l.txt.toLowerCase()} · ${fmtDayTime(p.t)}</span>`; },
    });
  }
  if (week.length) {
    const arr = week.map(p => p.v);
    const avg = arr.reduce((a, b) => a + b, 0) / arr.length;
    const f = n => String(Math.round(n * 10) / 10).replace('.', DEC);
    $('#voltStats').innerHTML = `<div class="stat"><b>${f(Math.min(...arr))} ${tr('В')}</b><small>${tr('минимум 7 дн')}</small></div>` +
      `<div class="stat"><b>${f(avg)} ${tr('В')}</b><small>${tr('среднее')}</small></div>` +
      `<div class="stat"><b>${f(Math.max(...arr))} ${tr('В')}</b><small>${tr('максимум')}</small></div>`;
  } else $('#voltStats').innerHTML = '';
  $('#voltLog').innerHTML = vs.slice(-50).reverse().map(p => {
    const l = voltLevel(p.v);
    return `<li><span class="l-sub">${esc(fmtDayTime(p.t))}</span><span class="l-val" style="color:var(--${l.cls})">${String(p.v).replace('.', DEC)} ${tr('В')}</span><button class="x" data-vdel="${p.t}" aria-label="${tr('Удалить')}">×</button></li>`;
  }).join('');
}

function addVolt(e) {
  e.preventDefault();
  const inp = $('#voltInput');
  const v = parseFloat(String(inp.value).replace(',', '.'));
  if (!isFinite(v) || v < 0 || v > 400) { toast(tr('Введи напряжение числом, например 221')); return; }
  if (v > 0 && v < 50) { toast(tr('Слишком мало для сети 220 В. Проверь, нет ли опечатки.')); return; }
  power.volts.push({ t: Date.now(), v: Math.round(v * 10) / 10 });
  if (power.volts.length > 1000) power.volts.splice(0, power.volts.length - 1000);
  save('volts', power.volts);
  inp.value = '';
  inp.blur();
  const l = voltLevel(v);
  const vs = String(Math.round(v * 10) / 10).replace('.', DEC);
  if (v === 0) toast(tr('Записал 0 В — похоже, света нет.'));
  else if (l.cls === 'bad') alertUser('⚠️ ' + l.txt + ': ' + vs + tr(' В'), tr('Норма ') + settings.vMin + '–' + settings.vMax + tr(' В. Лучше отключить чувствительную технику.'), { tag: 'volt', sound: 'down' });
  else toast(tr('Записал: ') + vs + tr(' В — в норме'));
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
  if (!m.hidden) return;
  m.hidden = false;
  clearInterval(monTimer);
  clearInterval(moveTimer);
  renderMonitor();
  monTimer = setInterval(renderMonitor, 1000);
  moveTimer = setInterval(moveMonitor, 60e3);
  try { if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen(); } catch (e) { /* ignore */ }
  if (m.hidden) return; // успели выйти, пока открывался полный экран
  const ok = await requestWake();
  if (!ok) toast(tr('Не получилось запретить экрану гаснуть. Увеличь время отключения экрана в настройках.'), 6000);
}

function exitMonitor() {
  if ($('#monitor').hidden) return;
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
  setText($('#monClock'), String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0'));
  const open = openOutage();
  const st = $('#monState');
  if (power.mon.state === 'off' && open) {
    setCls(st, 'mon-state off');
    setHTML(st, iconText(tr('🕯️ Света нет ') + fmtClock(Date.now() - open.s)));
  } else if (power.mon.state === 'on') {
    setCls(st, 'mon-state on');
    setHTML(st, iconText(tr('💡 Свет есть')));
  } else {
    setCls(st, 'mon-state');
    setHTML(st, iconText('🔌 ' + DEV[device()] + tr(' не на зарядке')));
  }
  setHTML($('#monNet'), iconText(net.online == null ? '' : net.online ? tr('📶 Интернет есть') + (net.ping != null ? ', ' + net.ping + tr(' мс') : '') : tr('📵 Нет интернета')));
}

export function init() {
  const sc = $('#powBarsScroll');
  sc.addEventListener('scroll', () => edges(sc), { passive: true });
  $('#monitorBtn').addEventListener('click', enterMonitor);
  $('#monitor').addEventListener('click', () => {
    const t = Date.now();
    if (t - lastTap < 450) exitMonitor();
    lastTap = t;
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !$('#monitor').hidden) requestWake();
  });
  // Esc на компьютере или «назад» на телефоне (выход из полного экрана) — тоже выход из монитора
  document.addEventListener('keydown', e => { if (e.key === 'Escape') exitMonitor(); });
  let wasFull = false;
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement) wasFull = true;
    else if (wasFull) { wasFull = false; exitMonitor(); }
  });

  $('#manOff').addEventListener('click', () => {
    if (openOutage()) { toast(tr('Отключение уже записывается')); return; }
    startOutage(Date.now(), false, true);
    render();
  });
  $('#manOn').addEventListener('click', () => {
    if (!openOutage()) { toast(tr('Сейчас отключение не записывается')); return; }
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
      toast(tr('Понял, это не отключение. Поставишь на зарядку — снова начну следить.'));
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
  if (st === 'off' && open) return { cls: 'bad', value: tr('Нет света'), sub: tr('уже {0}', fmtClock(now - open.s)) };
  if (st === 'on') {
    const d = device();
    return { cls: 'good', value: tr('Есть§power'), sub: (d === 'pc' ? tr('работает от сети') : tr('заряжается от сети')) + ' · ' + fmtDurShort(now - (power.mon.since || now)) };
  }
  if (power.supported === false) return { cls: '', value: '?', sub: tr('нет данных о зарядке') };
  if (power.supported == null) return { cls: '', value: '…', sub: tr('проверяю зарядку') };
  return { cls: 'warn', value: '?', sub: isMobile ? tr('поставь телефон на зарядку') : tr('подключи зарядку') };
}

export function clearLogs() {
  power.log = [];
  power.mon = { state: power.charging ? 'on' : power.supported ? 'idle' : null, since: Date.now() };
  persist();
  render();
}
