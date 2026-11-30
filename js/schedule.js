// Раздел «График»: расписание отключений, напоминания и чек-лист.
import {
  $, $$, load, save, settings, saveSettings, on, fmtDur, fmtDay, fmtTime, esc, uid,
  alertUser, askNotify, toast, dayStart, WEEKDAYS,
  fmtDurShort,
} from './util.js';
import { officialIntervals } from './official.js';

let entries = load('sched', []); // {id, mode: daily|week|date, days:[0..6], date:'YYYY-MM-DD', from:'HH:MM', to:'HH:MM'}
let notified = load('schedNotified', {}); // ключ -> время
let checklist = load('checklist', null);

const DEFAULT_CHECK = [
  'Зарядить телефон и павербанки',
  'Набрать воды',
  'Подготовить фонарик',
  'Скачать фильмы и карты офлайн',
  'Налить термос с горячей водой',
];
// старый список из 10 пунктов, если его не меняли, заменяем новым коротким
const OLD_DEFAULT = ['Зарядить телефон', 'Зарядить павербанки', 'Зарядить ноутбук и наушники', 'Набрать воды',
  'Подготовить фонарик или свечи', 'Заправить генератор', 'Скачать фильмы и карты офлайн',
  'Вскипятить чайник, налить термос', 'Снять немного наличных', 'Проверить, что роутер на ИБП'];
const freshList = () => DEFAULT_CHECK.map(t => ({ id: uid() + Math.random().toString(36).slice(2, 4), t, d: false }));
if (!checklist || (checklist.length === OLD_DEFAULT.length && checklist.every((c, i) => c.t === OLD_DEFAULT[i]))) {
  checklist = freshList();
  save('checklist', checklist);
}

let mode = 'daily';
const pickedDays = new Set([1, 2, 3, 4, 5]);

const toMin = hhmm => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const isoDay = ts => { const d = new Date(ts); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

function matches(en, day0) {
  if (en.mode === 'daily') return true;
  if (en.mode === 'week') return en.days.includes(new Date(day0).getDay());
  return en.date === isoDay(day0);
}

// Все отключения, которые пересекаются с промежутком [from, to).
// withMaybe — добавить «возможные» отключения из официального графика (только для ленты).
export function occurrences(from, to, withMaybe = false) {
  const out = [];
  for (const x of officialIntervals()) {
    if (x.p && !withMaybe) continue;
    if (x.e > from && x.s < to) out.push({ id: 'official', s: x.s, e: x.e, off: true, p: x.p ? 1 : 0 });
  }
  for (let d = dayStart(from) - 864e5; d < to; d += 864e5) {
    // dayStart защищает от перехода на летнее время
    const day0 = dayStart(d + 3 * 3600e3);
    for (const en of entries) {
      if (!matches(en, day0)) continue;
      const a = toMin(en.from), b = toMin(en.to);
      const s = day0 + a * 60e3;
      const e = day0 + (b > a ? b : b + 1440) * 60e3;
      if (e > from && s < to) out.push({ id: en.id, s, e });
    }
  }
  out.sort((x, y) => x.s - y.s);
  // убираем дубли от одинаковых записей
  return out.filter((o, i) => !i || o.s !== out[i - 1].s || o.e !== out[i - 1].e);
}

export function current(now = Date.now()) {
  return occurrences(now - 2 * 864e5, now + 1).find(o => o.s <= now && o.e > now) || null;
}
export function next(now = Date.now()) {
  return occurrences(now, now + 8 * 864e5).find(o => o.s > now) || null;
}

// Коротко для «Главной».
export function summary() {
  const now = Date.now();
  if (!entries.length && !officialIntervals().length) return { cls: '', value: 'Пусто', sub: 'добавь свой график' };
  const cur = current(now);
  if (cur) return { cls: 'bad', value: 'до ' + fmtTime(cur.e), sub: 'сейчас отключение по графику' };
  const nx = next(now);
  if (nx) {
    return {
      cls: nx.s - now < settings.remindMin * 60e3 ? 'warn' : '',
      value: 'через ' + fmtDurShort(nx.s - now),
      sub: fmtDay(nx.s) + ', ' + fmtTime(nx.s) + '–' + fmtTime(nx.e),
    };
  }
  return { cls: '', value: 'Нет', sub: 'на неделю отключений нет' };
}

function describe(en) {
  const t = en.from + '–' + en.to;
  if (en.mode === 'daily') return { when: 'Каждый день', t };
  if (en.mode === 'week') {
    const order = [1, 2, 3, 4, 5, 6, 0];
    return { when: order.filter(d => en.days.includes(d)).map(d => WEEKDAYS[d]).join(', '), t };
  }
  const [y, m, d] = en.date.split('-').map(Number);
  return { when: fmtDay(new Date(y, m - 1, d).getTime()), t };
}

// ---------- отрисовка ----------
export function render() {
  const now = Date.now();
  const cur = current(now);
  const nx = next(now);
  const hero = $('#planHero');
  hero.classList.toggle('bad', !!cur);
  hero.classList.toggle('warn', !cur && nx && nx.s - now < settings.remindMin * 60e3);
  if (!entries.length && !officialIntervals().length) {
    $('#planTitle').textContent = 'График пуст';
    $('#planSub').textContent = 'Добавь время отключений, и я заранее напомню зарядить всё.';
  } else if (cur) {
    $('#planTitle').textContent = 'По графику света нет до ' + fmtTime(cur.e);
    $('#planSub').textContent = 'Осталось примерно ' + fmtDur(cur.e - now) + (nx ? '. Следующее: ' + fmtDay(nx.s) + ' в ' + fmtTime(nx.s) : '');
  } else if (nx) {
    $('#planTitle').textContent = 'Следующее отключение через ' + fmtDur(nx.s - now);
    $('#planSub').textContent = fmtDay(nx.s) + ', ' + fmtTime(nx.s) + '–' + fmtTime(nx.e);
  } else {
    $('#planTitle').textContent = 'На неделю отключений нет';
    $('#planSub').textContent = 'Проверь, правильно ли заполнен график.';
  }
  drawTimeline($('#tlToday'), dayStart(now), now);
  drawTimeline($('#tlTomorrow'), dayStart(now + 864e5 + 3600e3), null);
}

function drawTimeline(el, d0, now) {
  const d1 = d0 + 864e5;
  const occ = occurrences(d0, d1, true);
  let html = occ.map(o => {
    const s = Math.max(o.s, d0), e = Math.min(o.e, d1);
    return `<i class="blk${o.p ? ' maybe' : ''}" style="left:${((s - d0) / 864e5) * 100}%;width:${((e - s) / 864e5) * 100}%" title="${fmtTime(o.s)}–${fmtTime(o.e)}${o.off ? ' · официальный график' : ''}${o.p ? ' (возможно)' : ''}"></i>`;
  }).join('');
  if (now) html += `<i class="now" style="left:${((now - d0) / 864e5) * 100}%"></i>`;
  el.innerHTML = html;
}

function renderList() {
  $('#schedList').innerHTML = entries.length
    ? entries.map(en => {
      const d = describe(en);
      return `<li><div class="l-main"><div class="l-val">${esc(d.t)}</div><div class="l-sub">${esc(d.when)}</div></div><button class="x" data-del="${esc(en.id)}" aria-label="Удалить">×</button></li>`;
    }).join('')
    : '<li class="empty">Пока ничего не добавлено</li>';
}

function renderDays() {
  const order = [1, 2, 3, 4, 5, 6, 0];
  $('#schedDays').innerHTML = order.map(d => `<button type="button" class="chip ${pickedDays.has(d) ? 'on' : ''}" data-day="${d}">${WEEKDAYS[d]}</button>`).join('');
}

function showForm(on) {
  $('#schedForm').hidden = !on;
  $('#schedAddBtn').hidden = on;
}

function setMode(m) {
  mode = m;
  $$('#schedMode button').forEach(b => b.classList.toggle('on', b.dataset.mode === m));
  $('#schedDays').hidden = m !== 'week';
  $('#schedDate').hidden = m !== 'date';
  if (m === 'date' && !$('#schedDate').value) $('#schedDate').value = isoDay(Date.now());
}

function addEntry(e) {
  e.preventDefault();
  const from = $('#schedFrom').value, to = $('#schedTo').value;
  if (!from || !to) { toast('Укажи время начала и конца'); return; }
  if (from === to) { toast('Начало и конец совпадают'); return; }
  const en = { id: uid(), mode, from, to };
  if (mode === 'week') {
    if (!pickedDays.size) { toast('Выбери хотя бы один день'); return; }
    en.days = [...pickedDays];
  }
  if (mode === 'date') {
    en.date = $('#schedDate').value;
    if (!en.date) { toast('Выбери дату'); return; }
  }
  entries.push(en);
  save('sched', entries);
  showForm(false);
  renderList();
  render();
  const d = describe(en);
  toast('Добавлено: ' + d.when.toLowerCase() + ', ' + d.t);
}

// ---------- напоминания ----------
function checkReminders() {
  const now = Date.now();
  const lead = settings.remindMin * 60e3;
  for (const o of occurrences(now, now + lead + 60e3)) {
    const key = o.s + ':' + o.e;
    if (notified[key]) continue;
    if (o.s > now && o.s - now <= lead) {
      notified[key] = now;
      const left = checklist.filter(c => !c.d).length;
      alertUser(
        '⏰ Через ' + fmtDur(o.s - now) + ' отключение света',
        'По графику ' + fmtTime(o.s) + '–' + fmtTime(o.e) + '. ' + (left ? 'В чек-листе не отмечено пунктов: ' + left + '.' : 'Чек-лист готов 👍'),
        { tag: 'sched', sound: 'info', vib: [300, 120, 300, 120, 300] },
      );
    }
  }
  // отключение по графику закончилось — сбрасываем чек-лист для следующего раза
  for (const o of occurrences(now - 30 * 60e3, now)) {
    const key = 'end:' + o.s + ':' + o.e;
    if (o.e <= now && o.e > now - 30 * 60e3 && !notified[key]) {
      notified[key] = now;
      autoResetChecklist();
    }
  }
  // забываем старые отметки
  for (const k of Object.keys(notified)) if (now - notified[k] > 3 * 864e5) delete notified[k];
  save('schedNotified', notified);
}

// ---------- чек-лист ----------
function renderCheck() {
  const done = checklist.filter(c => c.d).length;
  $('#checkCount').textContent = done + ' из ' + checklist.length;
  $('#checkReset').hidden = !done;
  $('#checkList').innerHTML = checklist.map(c =>
    `<li class="${c.d ? 'done' : ''}"><label><input type="checkbox" data-id="${esc(c.id)}" ${c.d ? 'checked' : ''}><span>${esc(c.t)}</span></label><button class="x" data-cdel="${esc(c.id)}" aria-label="Удалить пункт">×</button></li>`,
  ).join('');
}
const saveCheck = () => save('checklist', checklist);

let lastAutoReset = 0;
function autoResetChecklist() {
  if (!settings.checkAuto || !checklist.some(c => c.d)) return;
  if (Date.now() - lastAutoReset < 10 * 60e3) return;
  lastAutoReset = Date.now();
  checklist.forEach(c => (c.d = false));
  saveCheck();
  renderCheck();
  toast('Отключение закончилось — чек-лист снова чистый для следующего раза');
}

function renderNotifBtn() {
  const btn = $('#notifBtn');
  const granted = 'Notification' in window && Notification.permission === 'granted' && settings.notif;
  btn.hidden = granted;
}

export function init() {
  on('official', () => { render(); checkReminders(); });
  renderDays();
  setMode('daily');
  $('#schedMode').addEventListener('click', e => { const m = e.target.closest('[data-mode]')?.dataset.mode; if (m) setMode(m); });
  $('#schedDays').addEventListener('click', e => {
    const d = e.target.closest('[data-day]')?.dataset.day;
    if (d == null) return;
    const n = Number(d);
    if (pickedDays.has(n)) pickedDays.delete(n); else pickedDays.add(n);
    renderDays();
  });
  $('#schedForm').addEventListener('submit', addEntry);
  $('#schedAddBtn').addEventListener('click', () => showForm(true));
  $('#schedCancel').addEventListener('click', () => showForm(false));
  const auto = $('#checkAuto');
  auto.checked = settings.checkAuto;
  auto.addEventListener('change', () => { settings.checkAuto = auto.checked; saveSettings(); });
  on('powerRestored', autoResetChecklist);
  $('#checkReset').addEventListener('click', () => { checklist.forEach(c => (c.d = false)); saveCheck(); renderCheck(); });
  $('#schedList').addEventListener('click', e => {
    const id = e.target.closest('[data-del]')?.dataset.del;
    if (!id) return;
    entries = entries.filter(x => x.id !== id);
    save('sched', entries);
    renderList();
    render();
  });

  const sel = $('#remindSel');
  sel.value = String(settings.remindMin);
  sel.addEventListener('change', () => { settings.remindMin = Number(sel.value); saveSettings(); render(); });
  $('#notifBtn').addEventListener('click', async () => { await askNotify(); renderNotifBtn(); });

  $('#checkList').addEventListener('change', e => {
    const id = e.target.dataset.id;
    const c = checklist.find(x => x.id === id);
    if (c) { c.d = e.target.checked; saveCheck(); renderCheck(); }
  });
  $('#checkList').addEventListener('click', e => {
    const id = e.target.closest('[data-cdel]')?.dataset.cdel;
    if (!id) return;
    checklist = checklist.filter(x => x.id !== id);
    saveCheck();
    renderCheck();
  });
  $('#checkForm').addEventListener('submit', e => {
    e.preventDefault();
    const inp = $('#checkInput');
    const t = inp.value.trim();
    if (!t) return;
    checklist.push({ id: uid(), t, d: false });
    saveCheck();
    inp.value = '';
    renderCheck();
  });

  on('tab', t => { if (t === 'plan') { render(); renderNotifBtn(); } });
  on('settings', () => { sel.value = String(settings.remindMin); renderNotifBtn(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkReminders(); });

  renderList();
  renderCheck();
  renderNotifBtn();
  render();
  checkReminders();
  setInterval(checkReminders, 15e3);
  setInterval(() => { if (!document.hidden && $('#tab-plan').classList.contains('active')) render(); }, 15e3);
}
