// Официальные графики отключений (Украина) — автозагрузка по региону и очереди.
// Источники — открытые копии графиков облэнерго, ДТЕК и YASNO, которые обновляются каждые ~5 минут:
//   основной: github.com/chaichuk/UA-power-outages-monitor (18 регионов, шаг 30 минут),
//   запасной: github.com/uapowerguardkit/outage-data-ua (Киев, Киевская обл., Днепр, Одесса).
import { $, load, save, on, emit, toast, fmtTime, fmtDay, esc, dayStart, alertUser, setHTML } from './util.js';
import { getGeo } from './ip.js';
import { tr, DEC, lang, LOCALE } from './i18n.js';
import { icon } from './icons.js';

const PRIMARY = 'https://raw.githubusercontent.com/chaichuk/UA-power-outages-monitor/main/artifacts/last-message.json';
const FALLBACK_URL = id => `https://raw.githubusercontent.com/uapowerguardkit/outage-data-ua/main/data/${id}.json`;
const FALLBACK = {
  kyiv: { file: 'kyiv', name: tr('Киев') },
  'kiivska-oblast': { file: 'kyiv-region', name: tr('Киевская область') },
  'dnipropetrovska-oblast': { file: 'dnipro', name: tr('Днепропетровская область') },
  'odeska-oblast': { file: 'odesa', name: tr('Одесская область') },
};
// источники обновляются каждые ~5 минут; проверяем каждые 10 минут, в свёрнутом окне — каждые 20
const REFRESH_MS = 10 * 60e3;
const REFRESH_HIDDEN_MS = 20 * 60e3;
const DAY = 864e5;

export const official = {
  cfg: load('official', { region: '', group: '', detected: '', notify: true }),
  cache: load('officialCache', null), // {at, region, group, intervals, updated, emergency, src}
  regions: load('officialRegions', []), // [{id, name, groups}]
  busy: false,
  error: '',
};

// ---------- время по Киеву ----------
function tzOffsetMin(ts, tz) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(new Date(ts)).map(x => [x.type, x.value]));
  return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ts) / 60e3;
}
function kyivMidnight(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utc = Date.UTC(y, m - 1, d);
  let off;
  try { off = tzOffsetMin(utc - 2 * 3600e3, 'Europe/Kyiv'); } catch (e) {
    try { off = tzOffsetMin(utc - 2 * 3600e3, 'Europe/Kiev'); } catch (e2) { off = -new Date(utc).getTimezoneOffset(); }
  }
  return utc - off * 60e3;
}

function merge(list) {
  const out = [];
  list.sort((a, b) => a.s - b.s).forEach(x => {
    const last = out[out.length - 1];
    if (last && x.s <= last.e && !!x.p === !!last.p) last.e = Math.max(last.e, x.e);
    else out.push({ ...x });
  });
  return out;
}

const groupSort = (a, b) => { const [a1, a2] = a.split('.').map(Number); const [b1, b2] = b.split('.').map(Number); return a1 - b1 || a2 - b2; };

// ---------- разбор источников ----------
function fromPrimary(json, region, group) {
  const r = (json.regions || []).find(x => x.cpu === region);
  if (!r) return null;
  const days = (r.schedule || {})[group];
  if (!days) return null;
  const out = [];
  for (const [date, slots] of Object.entries(days)) {
    const base = kyivMidnight(date);
    let start = null;
    for (const t of Object.keys(slots).sort()) {
      const [h, m] = t.split(':').map(Number);
      const ts = base + (h * 60 + m) * 60e3;
      if (slots[t] === 2) { if (start == null) start = ts; } else if (start != null) { out.push({ s: start, e: ts }); start = null; }
    }
    if (start != null) out.push({ s: start, e: base + 24 * 3600e3 });
  }
  return { intervals: merge(out), emergency: !!r.emergency, days: Object.keys(days).map(kyivMidnight) };
}

// какие очереди есть в файле запасного источника
function fallbackGroups(json) {
  const first = Object.values((json.fact && json.fact.data) || {})[0] || {};
  return Object.keys(first).filter(k => k.startsWith('GPV')).map(k => k.slice(3)).sort(groupSort);
}

function fromFallback(json, group) {
  const key = 'GPV' + group;
  const out = [];
  const days = [];
  for (const [dayTs, groups] of Object.entries((json.fact && json.fact.data) || {})) {
    const hours = groups[key];
    if (!hours) continue;
    const base = Number(dayTs) * 1000;
    days.push(base);
    for (let h = 1; h <= 24; h++) {
      const v = hours[String(h)];
      const s0 = base + (h - 1) * 3600e3, mid = s0 + 1800e3, e0 = s0 + 3600e3;
      if (v === 'no') out.push({ s: s0, e: e0 });
      else if (v === 'first') out.push({ s: s0, e: mid });
      else if (v === 'second') out.push({ s: mid, e: e0 });
      else if (v === 'maybe') out.push({ s: s0, e: e0, p: 1 });
      else if (v === 'mfirst') out.push({ s: s0, e: mid, p: 1 });
      else if (v === 'msecond') out.push({ s: mid, e: e0, p: 1 });
    }
  }
  if (!days.length) return null;
  return { intervals: merge(out), emergency: false, days, updated: json.fact && json.fact.update };
}

// ---------- что изменилось в графике ----------
// отключения дня d0, которые ещё не закончились к моменту from
function daySlots(intervals, d0, from) {
  return intervals.filter(x => x.e > Math.max(d0, from) && x.s < d0 + DAY)
    .map(x => ({ s: Math.max(x.s, d0), e: Math.min(x.e, d0 + DAY), p: x.p }));
}
const slotsKey = list => list.map(x => x.s + '-' + x.e + (x.p ? '?' : '')).join(',');
const slotsText = list => list.length ? list.map(x => fmtTime(x.s) + '–' + fmtTime(x.e) + (x.p ? '?' : '')).join(', ') : tr('отключений нет');
const knownDay = (c, d0) => ((c && c.days) || []).some(x => Math.abs(x - d0) < 4 * 3600e3);

// Сравниваем сегодня и завтра: изменились ли отключения и появился ли новый день.
function findChanges(old, fresh, now) {
  const out = [];
  const t0 = dayStart(now);
  [[t0, tr('Сегодня')], [dayStart(t0 + DAY + 3 * 3600e3), tr('Завтра')]].forEach(([d0, label]) => {
    if (!knownDay(fresh, d0)) return; // этот день ещё не опубликован
    const was = knownDay(old, d0);
    // день появился, но мы давно не заглядывали — это уже не новость
    if (!was && now - old.at > 12 * 3600e3) return;
    // на сегодня сравниваем только то, что ещё впереди
    const from = d0 === t0 ? now : d0;
    const b = daySlots(fresh.intervals || [], d0, from);
    if (was && slotsKey(daySlots(old.intervals || [], d0, from)) === slotsKey(b)) return;
    out.push({ d0, label, was, text: slotsText(b) });
  });
  return out;
}

function announce(changes) {
  const changed = changes.some(x => x.was);
  const title = changed ? tr('🗓️ График отключений изменился')
    : changes.length === 1 && changes[0].label === tr('Завтра') ? tr('🗓️ Опубликован график на завтра') : tr('🗓️ Опубликован новый график');
  alertUser(title, changes.map(x => x.label + ': ' + x.text).join(' · '), { tag: 'sched-change', sound: 'info', vib: [200, 100, 200, 100, 200] });
}

async function getJson(url) {
  const r = await fetch(url + '?_=' + Math.floor(Date.now() / 60e3), { cache: 'no-store' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

// Загружаем список регионов и график выбранной очереди.
let lastTry = 0;
export async function refresh(manual = false) {
  if (official.busy) return;
  official.busy = true;
  lastTry = Date.now();
  official.error = '';
  render();
  const { region, group } = official.cfg;
  let result = null;
  try {
    const json = await getJson(PRIMARY);
    official.regions = (json.regions || []).map(r => ({ id: r.cpu, name: r.name_ru || r.name_ua || r.cpu, en: r.name_en || '', uk: r.name_ua || '', groups: Object.keys(r.schedule || {}).sort(groupSort) }));
    save('officialRegions', official.regions);
    if (region && group) {
      const p = fromPrimary(json, region, group);
      if (p && (p.intervals.length || p.days.length)) result = { ...p, src: 'monitor', updated: '' };
    }
  } catch (e) { official.error = 'main'; }
  const reg0 = official.regions.find(r => r.id === region);
  if (region && FALLBACK[region] && (group ? !result : !(reg0 && reg0.groups.length))) {
    try {
      const fj = await getJson(FALLBACK_URL(FALLBACK[region].file));
      const f = group ? fromFallback(fj, group) : null;
      if (f) result = { ...f, src: 'dtek' };
      // основной источник недоступен — берём список очередей из запасного
      if (!official.regions.length) official.regions = Object.entries(FALLBACK).map(([id, v]) => ({ id, name: v.name, groups: [] }));
      const reg = official.regions.find(r => r.id === region);
      if (reg && !reg.groups.length) reg.groups = fallbackGroups(fj);
    } catch (e) { /* запасной источник тоже недоступен */ }
  }
  if (!official.regions.length) official.regions = Object.entries(FALLBACK).map(([id, v]) => ({ id, name: v.name, groups: [] }));
  let announced = false;
  if (result) {
    const old = official.cache;
    official.cache = { at: Date.now(), region, group, ...result };
    // тот же регион, очередь и источник — можно сравнить со старым графиком
    if (old && old.region === region && old.group === group && old.src === result.src && old.intervals) {
      const changes = findChanges(old, official.cache, Date.now());
      // недавние отметки сохраняем, новые добавляем
      const prev = recentChange(old);
      const days = prev ? prev.days.filter(x => !changes.some(c => Math.abs(c.d0 - x.d0) < 4 * 3600e3)) : [];
      if (changes.length) {
        official.cache.changed = { at: Date.now(), days: [...days, ...changes.map(x => ({ d0: x.d0, was: x.was }))] };
        if (official.cfg.notify !== false) { announce(changes); announced = true; }
      } else if (prev) official.cache.changed = prev;
    }
    save('officialCache', official.cache);
    official.error = '';
    emit('official');
    if (manual && !announced) toast(tr('Официальный график обновлён'));
  } else if (region && group) {
    official.error = official.error || 'nodata';
    if (manual) toast(tr('Не получилось загрузить график. Покажу последний сохранённый.'));
  }
  official.busy = false;
  render();
}

// Отключения из официального графика для «Графика» и напоминаний.
export function officialIntervals() {
  const c = official.cache;
  if (!c || c.region !== official.cfg.region || c.group !== official.cfg.group) return [];
  return c.intervals || [];
}

// ---------- регион по IP ----------
const GEO_MAP = [
  [/zakarpat|transcarpath/i, 'zakarpatska-oblast'], [/odes/i, 'odeska-oblast'], [/dnipro|dnepr/i, 'dnipropetrovska-oblast'],
  [/lviv|lvov/i, 'lvivska-oblast'], [/poltav/i, 'poltavska-oblast'], [/cherkas/i, 'cherkaska-oblast'],
  [/chernihiv|chernigov/i, 'chernihivska-oblast'], [/kharkiv|kharkov/i, 'kharkivska-oblast'], [/khmeln/i, 'khmelnytska-oblast'],
  [/ivano/i, 'ivano-frankivska-oblast'], [/rivne|rovno/i, 'rivnenska-oblast'], [/ternop/i, 'ternopilska-oblast'],
  [/zapori/i, 'zaporizka-oblast'], [/zhytom|zhitom/i, 'zhytomyrska-oblast'],
];

export async function detect(manual = false) {
  try {
    const g = await getGeo();
    const region = String(g.region || ''), city = String(g.city || '');
    let id = '';
    if (g.country_code === 'UA') {
      if (/kyiv city|kiev city/i.test(region) || (/^(kyiv|kiev)$/i.test(city) && !/oblast/i.test(region))) id = 'kyiv';
      else if (/kyiv|kiev/i.test(region)) id = 'kiivska-oblast';
      else { const hit = GEO_MAP.find(([re]) => re.test(region) || re.test(city)); if (hit) id = hit[1]; }
    }
    official.cfg.detected = id || 'none';
    const switched = id && official.cfg.region !== id && (manual || !official.cfg.region);
    if (switched) { official.cfg.region = id; official.cfg.group = ''; }
    save('official', official.cfg);
    if (manual) toast(id ? tr('Нашёл регион: ') + regionName(id) : tr('Не нашёл регион с официальными графиками. Выбери вручную.'));
    if (switched) { emit('official'); if (!hasGroups(id)) refresh(false); }
  } catch (e) {
    official.cfg.detected = 'error';
    save('official', official.cfg);
    if (manual) toast(tr('Не получилось определить регион. Выбери вручную.'));
  }
  render();
}

// название региона на языке интерфейса (украинское и английское приходят вместе с графиком)
const rName = r => r[lang] || r.name;
const regionName = id => { const r = official.regions.find(x => x.id === id); return (r && rName(r)) || (FALLBACK[id] || {}).name || id; };
const hasGroups = id => { const r = official.regions.find(x => x.id === id); return !!(r && r.groups && r.groups.length); };

// ---------- интерфейс ----------
function fillSelects() {
  const rs = $('#offRegion'), gs = $('#offGroup');
  const regs = [...official.regions].sort((a, b) => rName(a).localeCompare(rName(b), LOCALE));
  const rHtml = tr('<option value="">— выбери регион —</option>') + regs.map(r => `<option value="${esc(r.id)}">${esc(rName(r))}</option>`).join('');
  if (rs.dataset.html !== rHtml) { rs.innerHTML = rHtml; rs.dataset.html = rHtml; }
  rs.value = official.cfg.region || '';
  const reg = official.regions.find(r => r.id === official.cfg.region);
  const groups = reg ? reg.groups : [];
  const gHtml = tr('<option value="">— очередь —</option>') + groups.map(g => `<option value="${esc(g)}">${tr('Очередь')} ${esc(g)}</option>`).join('');
  if (gs.dataset.html !== gHtml) { gs.innerHTML = gHtml; gs.dataset.html = gHtml; }
  gs.value = official.cfg.group || '';
  gs.disabled = !groups.length;
}

// отметка о недавнем изменении держится 6 часов
function recentChange(c = official.cache) {
  const ch = c && c.changed;
  return ch && Array.isArray(ch.days) && Date.now() - ch.at < 6 * 3600e3 ? ch : null;
}

function dayLine(label, d0) {
  const list = officialIntervals().filter(x => x.s < d0 + 864e5 && x.e > d0);
  const ch = recentChange();
  const mark = ch && ch.days.find(x => Math.abs(x.d0 - d0) < 4 * 3600e3);
  if (mark) label += ` <i class="off-new">${mark.was ? tr('изменён') : tr('новый')}</i>`;
  // день есть в источнике (даже если отключений в нём нет)?
  const known = list.length || ((official.cache && official.cache.days) || []).some(x => Math.abs(x - d0) < 4 * 3600e3);
  if (!list.length) return `<div><b>${label}:</b> ${known ? tr('отключений нет') + icon('check', 'good') : tr('график ещё не опубликован')}</div>`;
  return `<div><b>${label}:</b> ` + list.map(x => `<span class="${x.p ? 'maybe' : ''}">${fmtTime(x.s)}–${fmtTime(x.e)}${x.p ? '?' : ''}</span>`).join(', ') + '</div>';
}

export function render() {
  if (!$('#offCard')) return;
  fillSelects();
  const { region, group, detected } = official.cfg;
  let hint = '';
  if (!region) {
    hint = detected === 'none'
      ? tr('Твой регион не нашёлся среди тех, где есть открытые графики (18 областей Украины). Выбери вручную или добавь график сам ниже.')
      : detected === 'error' ? tr('Не получилось определить регион. Выбери его вручную.') : tr('Выбери регион — или нажми «Определить регион».');
  } else if (!group) {
    hint = tr('Выбери свою очередь. Её можно узнать по адресу на сайте своего облэнерго, ДТЕК или YASNO.');
  } else hint = '';
  $('#offHint').textContent = hint;
  $('#offHint').hidden = !hint;

  const c = official.cache;
  const ready = region && group && c && c.region === region && c.group === group;
  const status = $('#offStatus');
  // «обновлено 22:25» не помещалось рядом с заголовком на телефоне: в плашке только галочка и время
  const ch = ready && recentChange();
  status.classList.toggle('warn', !!ch && !official.busy);
  if (official.busy) setHTML(status, tr('загружаю…'));
  else if (ch) setHTML(status, ch.days.some(x => x.was) ? tr('изменён в {0}', fmtTime(ch.at)) : tr('новый в {0}', fmtTime(ch.at)));
  else if (ready) setHTML(status, icon('check') + fmtTime(c.at));
  else setHTML(status, '');
  status.title = ready && !official.busy ? tr('обновлено ') + fmtTime(c.at) : '';
  const box = $('#offToday');
  if (ready) {
    const t0 = dayStart(Date.now());
    box.innerHTML =
      (c.emergency ? `<div class="off-warn">${icon('alert')}${tr('Сейчас экстренные отключения — график может не действовать.')}</div>` : '') +
      dayLine(tr('Сегодня'), t0) + dayLine(tr('Завтра'), dayStart(t0 + 864e5 + 3 * 3600e3)) +
      (official.error ? tr('<div class="l-sub">Нет связи с источником — показан последний сохранённый график.</div>') : '') +
      tr('<div class="l-sub">Отключения из официального графика уже добавлены в ленту сверху и в напоминания.</div>');
  } else box.innerHTML = official.busy ? tr('<div class="l-sub">Загружаю график…</div>') : '';
  $('#offRefresh').disabled = official.busy || !group;
  $('#offRefresh').classList.toggle('busy', !!official.busy);
  $('#offNotifyRow').hidden = !group;
  $('#offNotify').checked = official.cfg.notify !== false;
}

export function init() {
  $('#offRegion').addEventListener('change', e => {
    official.cfg.region = e.target.value;
    official.cfg.group = '';
    save('official', official.cfg);
    render();
    emit('official');
    // список очередей этого региона ещё не загружен — загрузим
    if (official.cfg.region && !hasGroups(official.cfg.region)) refresh(false);
  });
  $('#offGroup').addEventListener('change', e => {
    official.cfg.group = e.target.value;
    save('official', official.cfg);
    render();
    if (official.cfg.group) refresh(true); else emit('official');
  });
  $('#offNotify').addEventListener('change', e => {
    official.cfg.notify = e.target.checked;
    save('official', official.cfg);
  });
  $('#offDetect').addEventListener('click', () => detect(true));
  $('#offRefresh').addEventListener('click', () => refresh(true));
  on('tab', t => {
    if (t !== 'plan') return;
    render();
    // первый раз в разделе «График» — пробуем определить регион сами
    if (!official.cfg.region && !official.cfg.detected) detect(false);
    const age = Date.now() - ((official.cache && official.cache.at) || 0);
    const due = official.cfg.group ? age > REFRESH_MS : !official.regions.length || Date.now() - lastTry > 6 * 3600e3;
    if (due && Date.now() - lastTry > 60e3) refresh(false);
  });
  // проверяем свежий график и в свёрнутом окне — чтобы вовремя сообщить об изменениях
  const tick = () => {
    if (!official.cfg.group || !navigator.onLine) return;
    const age = Date.now() - ((official.cache && official.cache.at) || 0);
    if (age > (document.hidden ? REFRESH_HIDDEN_MS : REFRESH_MS) - 30e3) refresh(false);
  };
  document.addEventListener('visibilitychange', tick);
  setInterval(tick, 2.5 * 60e3);
  setTimeout(tick, 3000);
}
