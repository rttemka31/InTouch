// Точка входа: вкладки, настройки, установка, резервная копия.
import {
  $, $$, settings, saveSettings, emit, on, touchSeen, unlockAudio, alertUser, askNotify,
  toast, allData, save, load, remove, isMobile, isPcServer, resetCssVars,
} from './util.js';
import * as net from './net.js';
import * as power from './power.js';
import * as schedule from './schedule.js';
import * as game from './game.js';
import * as pc from './pc.js';
import * as home from './home.js';
import * as diag from './diag.js';
import * as hours from './hours.js';
import * as lan from './lan.js';
import * as official from './official.js';
import * as ip from './ip.js';
import * as layout from './layout.js';
import { tr, DEC, lang, setLang, translatePage } from './i18n.js';
import * as motion from './motion.js';

const VERSION = '1.10.2'; // должна совпадать с version.json
// Самая свежая версия на сайте (на телефоне это тот же файл, на компьютере — нет)
// репозиторий переименован из Test в InTouch — сайт теперь по новому адресу
const REMOTE_VERSION = 'https://rttemka31.github.io/InTouch/version.json';

// ---------- вкладки ----------
const TABS = ['home', 'net', 'power', 'plan', 'game', 'more'];
let current = 'home';

function go(tab, dir = 0) {
  if (!TABS.includes(tab)) return; // неизвестный раздел — остаёмся где были
  current = tab;
  $$('.tab').forEach(t => {
    const on = t.id === 'tab-' + tab;
    t.classList.toggle('active', on);
    t.classList.toggle('from-right', on && dir > 0);
    t.classList.toggle('from-left', on && dir < 0);
  });
  $$('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  try { sessionStorage.setItem('sv.tab', tab); } catch (e) { /* ignore */ }
  window.scrollTo({ top: 0 });
  emit('tab', tab);
}

// Свайп влево/вправо по экрану — переключение разделов.
function bindSwipe() {
  let x0 = 0, y0 = 0, t0 = 0, skip = false;
  const main = $('#main');
  main.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) { skip = true; return; }
    const t = e.touches[0];
    x0 = t.clientX; y0 = t.clientY; t0 = Date.now();
    // не мешаем листать графики, вводить текст и жать кнопку в игре
    skip = !!e.target.closest('.chart-scroll, .bars-scroll, input, select, textarea, .no-swipe, .seg, .chips');
  }, { passive: true });
  main.addEventListener('touchend', e => {
    if (skip) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - x0, dy = t.clientY - y0;
    if (Date.now() - t0 > 700 || Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.8) return;
    const i = TABS.indexOf(current) + (dx < 0 ? 1 : -1);
    if (i >= 0 && i < TABS.length) go(TABS[i], dx < 0 ? 1 : -1);
  }, { passive: true });
}

// ---------- компьютер: свои тексты и листание графиков мышкой ----------
function applyDesktop() {
  if (isMobile) return;
  document.documentElement.classList.add('desktop');
  $$('[data-desk]').forEach(el => { el.textContent = el.dataset.desk; });
  $$('[data-desk-html]').forEach(el => { el.innerHTML = el.dataset.deskHtml; });
  // графики можно таскать мышкой
  document.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const box = e.target.closest('.chart-scroll, .bars-scroll');
    if (!box || box.scrollWidth <= box.clientWidth) return;
    const x0 = e.clientX, s0 = box.scrollLeft;
    box.classList.add('dragging');
    const move = ev => { box.scrollLeft = s0 - (ev.clientX - x0); };
    const up = () => { box.classList.remove('dragging'); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  });
}

// ---------- обновления ----------
// Новая версия появляется в version.json: на телефоне — после выкладки на сайт,
// на компьютере — когда сервер сам скачал свежие файлы.
let updateDismissed = '';
// a новее b? Сравниваем «1.7.1» и «1.7.0» по числам.
function newer(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
}
// Возвращает 'new' — есть новая версия, 'same' — уже последняя, 'error' — не получилось узнать.
async function checkUpdate(force = false) {
  try {
    const r = await fetch('version.json?_=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return 'error';
    const info = await r.json();
    if (!info.v || !newer(info.v, VERSION)) return 'same';
    if (!force && info.v === updateDismissed) return 'new';
    $('#updTitle').textContent = tr('🎉 Вышло обновление ') + info.v;
    $('#updNotes').textContent = info['notes_' + lang] || info.notes || '';
    $('#updateBar').hidden = false;
    $('#updateBar').dataset.v = info.v;
    return 'new';
  } catch (e) { return 'error'; }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// На компьютере: сначала быстро спрашиваем сайт, есть ли версия новее. Если нет —
// отвечаем сразу. Если есть — просим сервер скачать её и ждём, пока файлы обновятся.
async function pcUpdate(onStep, force = false) {
  let remote = null;
  try {
    const r = await fetch(REMOTE_VERSION + '?_=' + Date.now(), { cache: 'no-store' });
    if (r.ok) remote = await r.json();
  } catch (e) { /* сайт недоступен — проверим только свои файлы */ }
  if (remote && !newer(remote.v, VERSION)) return 'same';
  if (await checkUpdate(force) === 'new') return 'new';
  if (!remote) return 'error';
  if (onStep) onStep(tr('Скачиваю ') + remote.v + '…');
  try { await fetch('api/update', { cache: 'no-store' }); } catch (e) { return 'error'; }
  for (let i = 0; i < 20; i++) {
    await sleep(2000);
    if (await checkUpdate(force) === 'new') return 'new';
  }
  return 'error';
}

async function autoUpdateCheck() {
  if (isPcServer) await pcUpdate();
  else await checkUpdate();
}

// Кнопка «Проверить обновления».
async function manualUpdateCheck() {
  const btn = $('#updCheck');
  btn.disabled = true;
  btn.textContent = tr('🔄 Проверяю…');
  const res = isPcServer ? await pcUpdate(text => { btn.textContent = '🔄 ' + text; }, true) : await checkUpdate(true);
  if (isPcServer) showUpdateLog();
  btn.disabled = false;
  btn.textContent = tr('🔄 Проверить обновления');
  if (res === 'same') toast(tr('У тебя последняя версия ') + VERSION + ' 👍');
  else if (res === 'error') toast(tr('Не получилось проверить. Нет интернета или сервер выключен.'));
}

// На компьютере показываем, когда сервер последний раз скачивал обновление.
async function showUpdateLog() {
  if (!isPcServer) return;
  try {
    const r = await fetch('api/info', { cache: 'no-store' });
    const d = await r.json();
    const last = String((d.log || []).slice(-1)[0] || '')
      .replace('скачана версия', tr('скачана версия')).replace('изменилось файлов', tr('изменилось файлов')).replace('· ошибка:', '· ' + tr('ошибка:'));
    $('#updLog').textContent = last ? tr('Последняя проверка: ') + last : tr('Сервер ещё не проверял обновления.');
  } catch (e) { /* старый сервер без журнала */ }
}

async function applyUpdate() {
  $('#updGo').disabled = true;
  $('#updGo').textContent = tr('Обновляю…');
  try {
    // старые файлы из кэша больше не нужны — после перезагрузки придут свежие
    const keys = await caches.keys();
    await Promise.all(keys.map(k => caches.delete(k)));
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.update();
  } catch (e) { /* не страшно */ }
  window.__svReloading = false;
  location.reload();
}

// ---------- приветствие ----------
function showWelcome(force) {
  if (!force && load('welcomed', false)) return;
  $('#welcome').hidden = false;
}

// ---------- тема ----------
function applyTheme() {
  const root = document.documentElement;
  resetCssVars();
  if (settings.theme === 'auto') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', settings.theme);
  $$('#themeSeg button').forEach(b => b.classList.toggle('on', b.dataset.theme === settings.theme));
  const dark = settings.theme === 'dark' || (settings.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  $('meta[name="theme-color"]').setAttribute('content', dark ? '#0e1116' : '#f3f1ec');
}

// ---------- настройки ----------
function bindSettings() {
  $$('#langSeg button').forEach(b => b.classList.toggle('on', b.dataset.lang === lang));
  $('#langSeg').addEventListener('click', e => {
    const l = e.target.closest('[data-lang]')?.dataset.lang;
    if (l && l !== lang) setLang(l);
  });
  $('#themeSeg').addEventListener('click', e => {
    const t = e.target.closest('[data-theme]')?.dataset.theme;
    if (!t) return;
    settings.theme = t;
    saveSettings();
    // плавный переход между светлой и тёмной темой; графики перерисовываем сразу в новых цветах
    motion.smoothly(() => {
      applyTheme();
      emit('tab', document.querySelector('.tab.active').id.slice(4));
    });
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

  const sound = $('#optSound'), vibro = $('#optVibro'), notif = $('#optNotif'), slow = $('#optSlow'), hideIp = $('#optHideIp');
  const sync = () => {
    hideIp.checked = settings.hideIp;
    slow.checked = settings.slowAlert;
    sound.checked = settings.sound;
    vibro.checked = settings.vibro;
    notif.checked = settings.notif && 'Notification' in window && Notification.permission === 'granted';
    $('#optInterval').value = String(settings.netInterval);
    $('#optVMin').value = settings.vMin;
    $('#optVMax').value = settings.vMax;
  };
  sync();
  on('settings', sync);
  sound.addEventListener('change', () => { settings.sound = sound.checked; saveSettings(); });
  vibro.addEventListener('change', () => { settings.vibro = vibro.checked; saveSettings(); });
  slow.addEventListener('change', () => { settings.slowAlert = slow.checked; saveSettings(); });
  hideIp.addEventListener('change', () => { settings.hideIp = hideIp.checked; saveSettings(); });
  notif.addEventListener('change', async () => {
    if (notif.checked) await askNotify();
    else { settings.notif = false; saveSettings(); }
  });
  $('#testAlert').addEventListener('click', () => alertUser(tr('🔔 Проверка'), tr('Так будут выглядеть сигналы о свете и интернете.'), { sound: 'up' }));
  $('#optInterval').addEventListener('change', e => { settings.netInterval = Number(e.target.value); saveSettings(); });
  const volt = () => {
    const a = Number($('#optVMin').value), b = Number($('#optVMax').value);
    if (a >= 100 && b <= 300 && a < b) { settings.vMin = a; settings.vMax = b; saveSettings(); } else toast(tr('Проверь границы: нижняя должна быть меньше верхней'));
  };
  $('#optVMin').addEventListener('change', volt);
  $('#optVMax').addEventListener('change', volt);

  $('#exportBtn').addEventListener('click', () => {
    emit('flush'); // свежие замеры — в копию
    const blob = new Blob([JSON.stringify({ app: 'svet-i-set', v: 1, at: Date.now(), data: allData() }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    const d = new Date();
    a.href = URL.createObjectURL(blob);
    a.download = `svet-i-set-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    toast(tr('Копия сохранена в «Загрузки»'));
  });
  $('#importFile').addEventListener('change', async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const obj = JSON.parse(await f.text());
      if (!obj || obj.app !== 'svet-i-set' || !obj.data || typeof obj.data !== 'object' || Array.isArray(obj.data)) throw new Error('not ours');
      if (!confirm(tr('Заменить текущие данные данными из копии?'))) return;
      window.__svReloading = true;
      const data = { ...obj.data };
      const at = Number(obj.at) || Date.now();
      // незакрытые отключения из копии закрываем временем копии — иначе выйдет, что света или сети не было всё это время
      for (const k of ['powerLog', 'netLog']) {
        const log = data[k];
        const last = Array.isArray(log) && log[log.length - 1];
        if (last && last.e == null) { last.e = Math.max(last.s, at); last.a = 1; }
      }
      // есть ли свет сейчас, узнаем заново по зарядке этого устройства; время его работы — тоже своё
      data.powerMon = { state: null, since: Date.now() };
      delete data.lastSeen;
      // «заменить» — значит и убрать то, чего в копии нет (язык и приветствие оставляем)
      for (const k of Object.keys(allData())) if (!(k in data) && k !== 'lang' && k !== 'welcomed') remove(k);
      Object.entries(data).forEach(([k, v]) => save(k, v));
      toast(tr('Готово, перезапускаю…'));
      setTimeout(() => location.reload(), 600);
    } catch (err) {
      toast(tr('Это не похоже на копию из этого приложения'));
    }
  });
  $('#clearLogs').addEventListener('click', () => {
    if (!confirm(tr('Очистить журналы света, интернета и напряжения? Игра и график останутся.'))) return;
    ['netLog', 'netSamples', 'netSpeeds', 'netHourly', 'volts'].forEach(remove);
    power.clearLogs();
    window.__svReloading = true;
    toast(tr('Журналы очищены'));
    setTimeout(() => location.reload(), 600);
  });
}

// ---------- установка ----------
let installEvt = null;
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  installEvt = e;
  // программе с рабочего стола «установить» не нужно — она уже установлена
  if (!isPcServer) $('#installCard').hidden = false;
});
window.addEventListener('appinstalled', () => {
  $('#installCard').hidden = true;
  toast(isMobile ? tr('Установлено! Ищи иконку на главном экране') : tr('Установлено! Приложение теперь открывается как программа'));
});

function bindInstall() {
  $('#installBtn').addEventListener('click', async () => {
    if (!installEvt) return;
    installEvt.prompt();
    await installEvt.userChoice;
    installEvt = null;
    $('#installCard').hidden = true;
  });
}

// ---------- запуск ----------
function start() {
  translatePage();
  document.documentElement.classList.toggle('i18n-wait', false);
  applyTheme();
  motion.init();
  // на телефоне раздел въезжает с той стороны, где он стоит в меню
  $$('.tabs button').forEach(b => b.addEventListener('click', () => {
    const d = TABS.indexOf(b.dataset.tab) - TABS.indexOf(current);
    go(b.dataset.tab, document.documentElement.classList.contains('desktop') ? 0 : Math.sign(d));
  }));
  $$('[data-go]').forEach(b => b.addEventListener('click', () => go(b.dataset.go)));
  ['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, unlockAudio, { passive: true }));
  bindSettings();
  bindInstall();
  bindSwipe();
  applyDesktop();
  layout.init(() => emit('tab', current));
  on('open', () => emit('tab', current));
  $('#updGo').addEventListener('click', applyUpdate);
  $('#updLater').addEventListener('click', () => { updateDismissed = $('#updateBar').dataset.v; $('#updateBar').hidden = true; });
  $('#updCheck').addEventListener('click', manualUpdateCheck);
  // на компьютере сервер качает обновление сразу после запуска — проверяем несколько раз в первую минуту
  setTimeout(autoUpdateCheck, 8e3);
  setInterval(autoUpdateCheck, 10 * 60e3);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkUpdate(); });
  on('tab', t => { if (t === 'more') showUpdateLog(); });
  $('#welcomeOk').addEventListener('click', () => { $('#welcome').hidden = true; save('welcomed', true); });
  $('#helpBtn').addEventListener('click', () => showWelcome(true));
  $('#version').textContent = tr('Версия ') + VERSION + tr('. Данные хранятся только на этом устройстве.');

  for (const m of [net, power, schedule, game, pc, diag, hours, lan, official, ip, home]) {
    try { m.init(); } catch (e) { console.error(e); }
  }
  on('go', t => go(t));

  touchSeen();
  setInterval(touchSeen, 10e3);
  document.addEventListener('visibilitychange', () => { if (document.hidden) touchSeen(); });

  let first = 'home';
  try { first = new URLSearchParams(location.search).get('tab') || sessionStorage.getItem('sv.tab') || 'home'; } catch (e) { /* ignore */ }
  go(TABS.includes(first) ? first : 'home');
  showWelcome(false);

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

start();
