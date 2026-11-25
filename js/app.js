// Точка входа: вкладки, настройки, установка, резервная копия.
import {
  $, $$, settings, saveSettings, emit, on, touchSeen, unlockAudio, alertUser, askNotify,
  toast, allData, save, remove,
} from './util.js';
import * as net from './net.js';
import * as power from './power.js';
import * as schedule from './schedule.js';
import * as game from './game.js';

const VERSION = '1.0.0';

// ---------- вкладки ----------
function go(tab) {
  $$('.tab').forEach(t => t.classList.toggle('active', t.id === 'tab-' + tab));
  $$('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  try { sessionStorage.setItem('sv.tab', tab); } catch (e) { /* ignore */ }
  window.scrollTo({ top: 0 });
  emit('tab', tab);
}

// ---------- тема ----------
function applyTheme() {
  const root = document.documentElement;
  if (settings.theme === 'auto') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', settings.theme);
  $$('#themeSeg button').forEach(b => b.classList.toggle('on', b.dataset.theme === settings.theme));
  const dark = settings.theme === 'dark' || (settings.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  $('meta[name="theme-color"]').setAttribute('content', dark ? '#0e1116' : '#f3f1ec');
}

// ---------- настройки ----------
function bindSettings() {
  $('#themeSeg').addEventListener('click', e => {
    const t = e.target.closest('[data-theme]')?.dataset.theme;
    if (!t) return;
    settings.theme = t;
    saveSettings();
    applyTheme();
    emit('tab', document.querySelector('.tab.active').id.slice(4));
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

  const sound = $('#optSound'), vibro = $('#optVibro'), notif = $('#optNotif');
  const sync = () => {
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
  notif.addEventListener('change', async () => {
    if (notif.checked) await askNotify();
    else { settings.notif = false; saveSettings(); }
  });
  $('#testAlert').addEventListener('click', () => alertUser('🔔 Проверка', 'Так будут выглядеть сигналы о свете и интернете.', { sound: 'up' }));
  $('#optInterval').addEventListener('change', e => { settings.netInterval = Number(e.target.value); saveSettings(); });
  const volt = () => {
    const a = Number($('#optVMin').value), b = Number($('#optVMax').value);
    if (a >= 100 && b <= 300 && a < b) { settings.vMin = a; settings.vMax = b; saveSettings(); } else toast('Проверь границы: нижняя должна быть меньше верхней');
  };
  $('#optVMin').addEventListener('change', volt);
  $('#optVMax').addEventListener('change', volt);

  $('#exportBtn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ app: 'svet-i-set', v: 1, at: Date.now(), data: allData() }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    const d = new Date();
    a.href = URL.createObjectURL(blob);
    a.download = `svet-i-set-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    toast('Копия сохранена в «Загрузки»');
  });
  $('#importFile').addEventListener('change', async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const obj = JSON.parse(await f.text());
      if (obj.app !== 'svet-i-set' || !obj.data) throw new Error('not ours');
      if (!confirm('Заменить текущие данные данными из копии?')) return;
      Object.entries(obj.data).forEach(([k, v]) => save(k, v));
      window.__svReloading = true;
      toast('Готово, перезапускаю…');
      setTimeout(() => location.reload(), 600);
    } catch (err) {
      toast('Это не похоже на копию из этого приложения');
    }
  });
  $('#clearLogs').addEventListener('click', () => {
    if (!confirm('Очистить журналы света, интернета и напряжения? Игра и график останутся.')) return;
    ['netLog', 'netSamples', 'netSpeeds', 'volts'].forEach(remove);
    power.clearLogs();
    window.__svReloading = true;
    toast('Журналы очищены');
    setTimeout(() => location.reload(), 600);
  });
}

// ---------- установка ----------
let installEvt = null;
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  installEvt = e;
  $('#installCard').hidden = false;
});
window.addEventListener('appinstalled', () => { $('#installCard').hidden = true; toast('Установлено! Ищи иконку на главном экране'); });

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
  applyTheme();
  $$('.tabs button').forEach(b => b.addEventListener('click', () => go(b.dataset.tab)));
  $$('[data-go]').forEach(b => b.addEventListener('click', () => go(b.dataset.go)));
  ['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, unlockAudio, { passive: true }));
  bindSettings();
  bindInstall();
  $('#version').textContent = 'Версия ' + VERSION + '. Данные хранятся только на этом устройстве.';

  net.init();
  power.init();
  schedule.init();
  game.init();

  touchSeen();
  setInterval(touchSeen, 10e3);
  document.addEventListener('visibilitychange', () => { if (document.hidden) touchSeen(); });

  let first = 'net';
  try { first = sessionStorage.getItem('sv.tab') || new URLSearchParams(location.search).get('tab') || 'net'; } catch (e) { /* ignore */ }
  go($('#tab-' + first) ? first : 'net');

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

start();
