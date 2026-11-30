// «Нагрузка на сеть» компьютера. Работает, когда приложение открыто через
// локальный сервер Windows (иконка InTouch на рабочем столе):
// браузер сам не видит трафик компьютера, а сервер видит.
import { $, $$, esc, on, emit, toast, isMobile, isPcServer, OLD_SERVER_TEXT } from './util.js';
import { lineChart } from './chart.js';
import { net, setPcProbe } from './net.js';

const MAX = 300; // 5 минут при опросе раз в секунду
export const pc = { on: false, stopped: false, rx: [], tx: [], last: null, fails: 0 };

const APP_NAMES = {
  chrome: 'Google Chrome', msedge: 'Microsoft Edge', firefox: 'Firefox', opera: 'Opera', browser: 'Яндекс Браузер',
  telegram: 'Telegram', steam: 'Steam', steamwebhelper: 'Steam', discord: 'Discord', svchost: 'Службы Windows',
  onedrive: 'OneDrive', teams: 'Teams', 'ms-teams': 'Teams', zoom: 'Zoom', qbittorrent: 'qBittorrent',
  utorrent: 'uTorrent', epicgameslauncher: 'Epic Games', powershell: 'InTouch (сервер)', spotify: 'Spotify',
  whatsapp: 'WhatsApp', viber: 'Viber', skype: 'Skype', searchhost: 'Поиск Windows', system: 'Система',
};

const mbit = bytesPerSec => (bytesPerSec * 8) / 1e6;
export function fmtMbit(v) {
  const s = v < 1 ? v.toFixed(2) : v < 100 ? v.toFixed(1) : String(Math.round(v));
  return s.replace('.', ',');
}

async function poll() {
  if (pc.stopped) return;
  try {
    const r = await fetch('api/stats', { cache: 'no-store' });
    if (!r.ok) throw new Error('bad');
    const d = await r.json();
    if (d.app !== 'svet-i-set') throw new Error('not ours');
    pc.fails = 0;
    if (!pc.on) { pc.on = true; $('#pcCard').hidden = false; }
    // сервер без номера версии — старый: новые функции заработают после перезапуска
    pc.oldServer = !d.sv;
    if (pc.oldServer && !pc.oldWarned) { pc.oldWarned = true; toast(OLD_SERVER_TEXT, 9000); }
    pc.last = d;
    const t = Date.now();
    pc.rx.push({ t, v: mbit(d.rx) });
    pc.tx.push({ t, v: mbit(d.tx) });
    if (pc.rx.length > MAX) { pc.rx.shift(); pc.tx.shift(); }
    setPcProbe(d.inet);
    emit('ups', d.ups || null);
    emit('pcstats', d);
    // скачивание и отдача видны в шапке в любом разделе
    const pill = $('#pillLoad');
    pill.hidden = false;
    pill.querySelector('span').textContent = '↓ ' + fmtMbit(mbit(d.rx)) + '  ↑ ' + fmtMbit(mbit(d.tx)) + ' Мбит/с';
    render();
  } catch (e) {
    pc.fails++;
    if (pc.on && pc.fails >= 3) { renderDown('Сервер не отвечает. Запусти иконку InTouch на рабочем столе.'); $('#pillLoad').hidden = true; }
  }
  // свёрнутое окно опрашивает редко — этого хватает, чтобы сервер не выключился
  setTimeout(poll, document.hidden ? 30e3 : 1000);
}

export function capacity() {
  const recent = net.speeds.slice(0, 5);
  const d = Math.max(0, ...recent.map(s => s.d || 0));
  const u = Math.max(0, ...recent.map(s => s.u || 0));
  if (d) return { d, u: u || d, src: 'test' };
  const a = pc.last && pc.last.adapter;
  const link = (pc.last && pc.last.wifi && pc.last.wifi.rxRate) || (a && a.speed ? a.speed / 1e6 : 0);
  return link ? { d: link, u: link, src: 'link' } : null;
}

function render() {
  const d = pc.last;
  if (!d || !$('#tab-net').classList.contains('active')) return;
  const rx = mbit(d.rx), tx = mbit(d.tx);
  $('#pcRx').textContent = fmtMbit(rx);
  $('#pcTx').textContent = fmtMbit(tx);
  const a = d.adapter;
  $('#pcAdapter').textContent = a ? (a.kind === 'wifi' ? '📶 ' : a.kind === 'ethernet' ? '🔌 ' : '') + a.name : 'нет сети';

  const cap = capacity();
  const bar = $('#pcLoadBar');
  if (cap) {
    const pct = Math.min(100, Math.max(rx / cap.d, tx / cap.u) * 100);
    bar.style.width = Math.max(1, pct) + '%';
    bar.className = pct > 80 ? 'high' : pct > 50 ? 'mid' : '';
    const word = pct > 80 ? 'сеть загружена почти полностью' : pct > 50 ? 'сеть заметно загружена' : pct > 15 ? 'сеть немного загружена' : 'сеть почти свободна';
    $('#pcLoadTxt').textContent = cap.src === 'test'
      ? `Занято ${Math.round(pct)}% канала — ${word}. Канал: ${fmtMbit(cap.d)} Мбит/с по замеру скорости.`
      : `Занято ${Math.round(pct)}% скорости связи с роутером (${fmtMbit(cap.d)} Мбит/с). Измерь скорость интернета ниже — процент станет точнее.`;
  } else {
    bar.style.width = '0';
    $('#pcLoadTxt').textContent = '';
  }

  lineChart($('#pcChart'), pc.rx, {
    floor0: true, step: 3, axis: $('#pcAxis'), empty: 'Собираю данные…',
    timeFmt: t => new Date(t).toLocaleTimeString('ru-RU'),
    tip: i => `<b>↓ ${fmtMbit(pc.rx[i].v)} · ↑ ${fmtMbit(pc.tx[i] ? pc.tx[i].v : 0)}</b><span>Мбит/с · ${new Date(pc.rx[i].t).toLocaleTimeString('ru-RU')}</span>`,
    extra: [{ pts: pc.tx, color: '#5aa9ff' }],
    fmt: v => (v < 10 ? v.toFixed(1).replace('.', ',') : Math.round(v)),
  });

  // плитки: Wi-Fi, пинг до роутера, скорость связи
  let tiles = '';
  const w = d.wifi;
  if (a && a.kind === 'wifi' && w && w.signal != null) {
    const q = w.signal >= 80 ? 'отличный' : w.signal >= 60 ? 'хороший' : w.signal >= 40 ? 'средний' : 'слабый';
    tiles += `<div class="stat"><b>${w.signal}%</b><small>Wi-Fi ${q}${w.ssid ? ' · ' + esc(w.ssid) : ''}</small></div>`;
  } else if (a && a.kind === 'ethernet') {
    tiles += '<div class="stat"><b>Кабель</b><small>подключение</small></div>';
  } else {
    tiles += '<div class="stat"><b>—</b><small>сигнал Wi-Fi</small></div>';
  }
  const gp = d.gwPing;
  tiles += `<div class="stat"><b>${gp == null ? '—' : gp < 0 ? 'нет' : gp + ' мс'}</b><small>пинг до роутера</small></div>`;
  const link = (w && w.rxRate) || (a && a.speed ? a.speed / 1e6 : 0);
  tiles += `<div class="stat"><b>${link ? fmtMbit(link) : '—'}</b><small>Мбит/с до роутера</small></div>`;
  $('#pcStats').innerHTML = tiles;

  const hint = $('#pcWifiHint');
  const noWifiInfo = d.hasWifi && a && a.kind === 'wifi' && !(w && w.signal != null);
  hint.hidden = !noWifiInfo;
  if (noWifiInfo) hint.textContent = 'Windows скрывает сигнал Wi-Fi. Включи «Параметры → Конфиденциальность → Расположение», и он появится.';

  $('#pcServer').textContent = pc.oldServer ? '⚠️ ' + OLD_SERVER_TEXT : 'Сервер: ' + location.host + (d.sv ? ' · версия ' + d.sv : '');
}

function renderDown(text) {
  $('#pcCard').hidden = false;
  $('#pcRx').textContent = '—';
  $('#pcTx').textContent = '—';
  $('#pcLoadTxt').textContent = text;
  $('#pcLoadBar').style.width = '0';
}

async function loadApps() {
  if (!$('#pcAppsBox').open || pc.stopped) return;
  try {
    const r = await fetch('api/apps', { cache: 'no-store' });
    const d = await r.json();
    const apps = d.apps || [];
    $('#pcApps').innerHTML = apps.length
      ? apps.map(x => {
        const nice = APP_NAMES[String(x.name).toLowerCase()] || x.title || x.name;
        const ph = placeholder(nice);
        const icon = x.icon
          ? `<img class="app-ic" src="api/appicon?n=${encodeURIComponent(x.name)}" alt="" data-l="${esc(ph.l)}" data-h="${ph.h}">`
          : `<span class="app-ic ph" style="--h:${ph.h}">${esc(ph.l)}</span>`;
        return `<li class="app">${icon}<span class="l-main">${esc(nice)}</span><span class="l-val">${x.count} ${plural(x.count)}</span></li>`;
      }).join('')
      : '<li class="empty">Нет данных</li>';
    // иконки, которые не загрузились, заменяем заглушкой с буквой
    $$('#pcApps img.app-ic').forEach(img => img.addEventListener('error', () => {
      const span = document.createElement('span');
      span.className = 'app-ic ph';
      span.style.setProperty('--h', img.dataset.h);
      span.textContent = img.dataset.l;
      img.replaceWith(span);
    }, { once: true }));
  } catch (e) {
    $('#pcApps').innerHTML = '<li class="empty">Не получилось узнать</li>';
  }
}

// Заглушка: первая буква и свой цвет для каждой программы
function placeholder(name) {
  const s = String(name || '?');
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return { l: s.trim().charAt(0).toUpperCase() || '?', h };
}

function plural(n) {
  const a = n % 10, b = n % 100;
  if (a === 1 && b !== 11) return 'соединение';
  if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return 'соединения';
  return 'соединений';
}

export function init() {
  if (!isPcServer) {
    // на телефоне установщик для Windows не нужен
    $('#pcInstallCard').hidden = isMobile;
    return;
  }
  $('#pcStop').addEventListener('click', async () => {
    if (!confirm('Выключить сервер? Нагрузка на сеть перестанет обновляться, пока снова не запустишь иконку.')) return;
    pc.stopped = true;
    try { await fetch('api/stop', { cache: 'no-store' }); } catch (e) { /* уже выключен */ }
    renderDown('Сервер выключен. Чтобы снова видеть нагрузку, запусти иконку InTouch на рабочем столе.');
    pc.on = false;
    $('#pillLoad').hidden = true;
    toast('Сервер выключен');
  });
  $('#pcAppsBox').addEventListener('toggle', loadApps);
  // окно закрыли — просим сервер выключиться (при перезагрузке страницы он передумает)
  window.addEventListener('pagehide', () => { try { navigator.sendBeacon('api/bye'); } catch (e) { /* ignore */ } });
  setInterval(loadApps, 5000);
  on('tab', t => { if (t === 'net') render(); });
  poll();
}
