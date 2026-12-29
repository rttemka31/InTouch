// Общие помощники: хранилище, форматирование, уведомления, звук.
import { tr, DEC } from './i18n.js';
import { iconText } from './icons.js';

const PREFIX = 'sv.';

export function load(key, def) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (raw != null) {
      const v = JSON.parse(raw);
      // данные не того вида (испорченная или подправленная копия) — берём значение по умолчанию, а не падаем
      if (def != null && typeof def === 'object') {
        const bad = Array.isArray(def) ? !Array.isArray(v) : (v == null || typeof v !== 'object' || Array.isArray(v));
        if (!bad) return v;
      } else return v;
    }
  } catch (e) { /* хранилище недоступно — работаем с значением по умолчанию */ }
  return JSON.parse(JSON.stringify(def));
}

export function save(key, val) {
  try { localStorage.setItem(PREFIX + key, JSON.stringify(val)); } catch (e) { /* нет места или запрещено */ }
}

export function remove(key) {
  try { localStorage.removeItem(PREFIX + key); } catch (e) { /* ignore */ }
}

export function allData() {
  const out = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(PREFIX)) out[k.slice(PREFIX.length)] = JSON.parse(localStorage.getItem(k));
    }
  } catch (e) { /* ignore */ }
  return out;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// ---------- время ----------
const pad = n => String(n).padStart(2, '0');

export function fmtClock(ms) {
  const t = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return (h ? h + ':' : '') + pad(m) + ':' + pad(s);
}

export function fmtDur(ms) {
  const t = Math.max(0, Math.round(ms / 1000));
  if (t < 60) return t + tr(' с§sec');
  const d = Math.floor(t / 86400), h = Math.floor((t % 86400) / 3600), m = Math.floor((t % 3600) / 60);
  if (d) return d + tr(' д ') + h + tr(' ч');
  if (h) return h + tr(' ч') + (m ? ' ' + m + tr(' мин') : '');
  return m + tr(' мин');
}

// Коротко для плиток статистики: «11ч 59м».
export function fmtDurShort(ms) {
  const t = Math.max(0, Math.round(ms / 1000));
  if (t < 60) return t + tr(' с§sec');
  const d = Math.floor(t / 86400), h = Math.floor((t % 86400) / 3600), m = Math.floor((t % 3600) / 60);
  if (d) return d + tr('д ') + h + tr('ч');
  if (h) return h + tr('ч ') + m + tr('м');
  return m + tr(' мин');
}

export const fmtTime = ts => { const d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };

const MONTHS = [tr('янв'), tr('фев'), tr('мар'), tr('апр'), tr('мая'), tr('июн'), tr('июл'), tr('авг'), tr('сен'), tr('окт'), tr('ноя'), tr('дек')];
export const WEEKDAYS = [tr('Вс'), tr('Пн'), tr('Вт'), tr('Ср'), tr('Чт'), tr('Пт'), tr('Сб')];

export function dayStart(ts) { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); }

export function fmtDay(ts) {
  const today = dayStart(Date.now());
  const d0 = dayStart(ts);
  if (d0 === today) return tr('сегодня');
  if (d0 === today - 864e5) return tr('вчера');
  if (d0 === today + 864e5) return tr('завтра');
  const d = new Date(ts);
  return d.getDate() + ' ' + MONTHS[d.getMonth()];
}

export const fmtDayTime = ts => fmtDay(ts) + ', ' + fmtTime(ts);

// ---------- числа ----------
const SUFFIX = ['', tr(' тыс'), tr(' млн'), tr(' млрд'), tr(' трлн'), tr(' квдр'), tr(' квнт')];

export function fmtNum(n, digits = 1) {
  if (!isFinite(n)) return '∞';
  const a = Math.abs(n);
  if (a < 1000) {
    if (a < 10 && a % 1) return n.toFixed(digits).replace('.', DEC);
    return String(Math.floor(n));
  }
  let i = 0;
  let v = n;
  while (Math.abs(v) >= 1000 && i < SUFFIX.length - 1) { v /= 1000; i++; }
  return (Math.abs(v) < 100 ? v.toFixed(digits) : Math.floor(v).toString()).replace(/\.0$/, '').replace('.', DEC) + SUFFIX[i];
}

const EUNITS = [tr('Вт·ч'), tr('кВт·ч'), tr('МВт·ч'), tr('ГВт·ч'), tr('ТВт·ч'), tr('ПВт·ч')];
export function fmtWh(n) {
  let i = 0;
  let v = n;
  while (Math.abs(v) >= 1000 && i < EUNITS.length - 1) { v /= 1000; i++; }
  const str = Math.abs(v) < 10 && i > 0 ? v.toFixed(2) : Math.abs(v) < 100 && (i > 0 || v % 1) ? v.toFixed(1) : Math.floor(v).toString();
  return str.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '').replace('.', DEC) + ' ' + EUNITS[i];
}

export const fmtSpeed = v => (v >= 100 ? String(Math.round(v)) : v.toFixed(1).replace('.', DEC));

// ---------- стрелки скачивания и отдачи: SVG, чтобы были одинаково жирными в любом шрифте ----------
const ARR_PATH = { down: 'M6 1.6v8.2M2.4 6.4 6 10l3.6-3.6', up: 'M6 10.4V2.2M2.4 5.6 6 2l3.6 3.6' };
export const arrow = dir => `<svg class="arr" viewBox="0 0 12 12" aria-hidden="true"><path d="${ARR_PATH[dir]}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
export const DOWN = arrow('down');
export const UP = arrow('up');

// ---------- устройство ----------
export const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
export const isPcServer = ['localhost', '127.0.0.1'].includes(location.hostname);

// Запрос к серверу на компьютере. Ошибка содержит понятную причину:
// 'old' — сервер старой версии и не знает этот адрес.
export async function apiGet(path) {
  let r;
  try { r = await fetch(path, { cache: 'no-store' }); } catch (e) { throw new Error(tr('сервер не отвечает')); }
  let d = null;
  try { d = await r.json(); } catch (e) { /* не JSON */ }
  if (r.status === 404) throw new Error('old');
  if (!r.ok) throw new Error((d && d.error) || tr('ошибка сервера ') + r.status);
  if (!d) throw new Error(tr('странный ответ сервера'));
  return d;
}
export const OLD_SERVER_TEXT = tr('Сервер старой версии. Закрой окно InTouch и открой иконку снова — после этого всё заработает.');
export const errText = e => (e && e.message === 'old' ? OLD_SERVER_TEXT : tr('Не получилось: ') + ((e && e.message) || tr('неизвестная ошибка')));

// ---------- события между модулями ----------
export const bus = new EventTarget();
export const emit = (name, detail) => bus.dispatchEvent(new CustomEvent(name, { detail }));
export const on = (name, fn) => bus.addEventListener(name, e => fn(e.detail));

// ---------- настройки ----------
export const settings = Object.assign({
  theme: 'auto', sound: true, vibro: true, notif: false,
  netInterval: 10, vMin: 190, vMax: 250, remindMin: 30,
  autoSpeed: 0, slowAlert: true, checkAuto: true, hideIp: false,
}, load('settings', {}));
export function saveSettings() { save('settings', settings); emit('settings'); }

// ---------- всплывающие подсказки ----------
let toastTimer;
export function toast(msg, ms = 3000) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.innerHTML = iconText(msg);
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

// ---------- звук ----------
let actx;
export function unlockAudio() {
  try {
    if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
  } catch (e) { /* без звука */ }
}

export function beep(kind = 'info') {
  if (!settings.sound || !actx) return;
  const tones = { up: [523, 659, 784], down: [784, 523, 330], info: [660, 880], click: [220] };
  const seq = tones[kind] || tones.info;
  const t0 = actx.currentTime;
  seq.forEach((f, i) => {
    const o = actx.createOscillator();
    const g = actx.createGain();
    o.type = kind === 'click' ? 'triangle' : 'sine';
    o.frequency.value = f;
    const st = t0 + i * (kind === 'click' ? 0 : 0.16);
    const len = kind === 'click' ? 0.05 : 0.15;
    g.gain.setValueAtTime(0.0001, st);
    g.gain.exponentialRampToValueAtTime(kind === 'click' ? 0.05 : 0.25, st + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, st + len);
    o.connect(g).connect(actx.destination);
    o.start(st);
    o.stop(st + len + 0.02);
  });
}

export function vibrate(pattern) {
  if (settings.vibro && navigator.vibrate) { try { navigator.vibrate(pattern); } catch (e) { /* ignore */ } }
}

// ---------- системные уведомления ----------
export function canNotify() {
  return 'Notification' in window && 'serviceWorker' in navigator;
}

export async function askNotify() {
  if (!canNotify()) { toast(tr('Этот браузер не поддерживает уведомления')); return false; }
  const res = await Notification.requestPermission();
  settings.notif = res === 'granted';
  saveSettings();
  if (!settings.notif) toast(tr('Уведомления не разрешены. Включи их в настройках Chrome для этого сайта.'), 5000);
  return settings.notif;
}

// Звук + вибрация + системное уведомление (если разрешено).
export async function alertUser(title, body, { tag = 'sv', sound = 'info', vib = [200, 100, 200] } = {}) {
  beep(sound);
  vibrate(vib);
  if (settings.notif && canNotify() && Notification.permission === 'granted') {
    try {
      const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(() => no(new Error('no sw')), 1500))]);
      await reg.showNotification(title, {
        body, tag, renotify: true, icon: 'icons/icon-192.png', badge: 'icons/badge-96.png', vibrate: vib,
      });
      return;
    } catch (e) { /* упадём на всплывашку */ }
  }
  toast(title + (body ? ' — ' + body : ''), 6000);
}

// ---------- «последний раз приложение работало» ----------
// Нужно, чтобы понять, что событие случилось, пока телефон спал.
export function lastSeen() { return load('lastSeen', Date.now()); }
export function touchSeen() { save('lastSeen', Date.now()); }

// Время последней работы приложения до этого запуска.
export const prevSeen = load('lastSeen', null);

// Цвета темы читаем один раз: getComputedStyle на каждом кадре заставляет браузер пересчитывать стили.
const cssCache = new Map();
export let paintGen = 0; // меняется при смене темы — графики перерисуются
export function cssVar(name) {
  let v = cssCache.get(name);
  if (v === undefined) {
    v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    cssCache.set(name, v);
  }
  return v;
}
export function resetCssVars() { cssCache.clear(); paintGen++; }

// Пишем в страницу, только если значение изменилось: меньше перерасчётов и перерисовок.
// Нет света или интернета — шапка слегка краснеет, а на Android вместе с ней и полоска состояния
const alarms = new Set();
export function setAlarm(kind, on) {
  if (alarms.has(kind) === !!on) return;
  if (on) alarms.add(kind); else alarms.delete(kind);
  const top = document.querySelector('.top');
  if (top) top.classList.toggle('alarm', alarms.size > 0);
  paintStatusBar();
}
export function paintStatusBar() {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) return;
  const t = document.documentElement.getAttribute('data-theme');
  const dark = t === 'dark' || (!t && matchMedia('(prefers-color-scheme: dark)').matches);
  // те же цвета, что у шапки: фон и фон с 12% красного
  meta.setAttribute('content', alarms.size ? (dark ? '#2b1a1f' : '#efdcd7') : (dark ? '#0e1116' : '#f3f1ec'));
}

export function setText(el, v) { if (el && el.textContent !== v) el.textContent = v; }
export function setHTML(el, h) { if (el && el._h !== h) { el.innerHTML = h; el._h = h; } }
export function setCls(el, c) { if (el && el.className !== c) el.className = c; }
// Полоска заполнения через transform: анимация идёт без перерасчёта раскладки страницы
export function setBar(el, frac) {
  if (!el) return;
  const v = 'scaleX(' + Math.max(0, Math.min(1, frac || 0)).toFixed(3) + ')';
  if (el.style.transform !== v) el.style.transform = v;
}
