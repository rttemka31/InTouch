// «Нагрузка на сеть» компьютера. Работает, когда приложение открыто через
// локальный сервер Windows (иконка InTouch на рабочем столе):
// браузер сам не видит трафик компьютера, а сервер видит.
import { $, $$, esc, on, emit, toast, isMobile, isPcServer, OLD_SERVER_TEXT, DOWN, UP, setText, setHTML, setCls, setBar } from './util.js';
import { lineChart } from './chart.js';
import { net, setPcProbe } from './net.js';
import { tr, DEC, lang, LOCALE } from './i18n.js';
import { icon, iconText } from './icons.js';

const MAX = 300; // 5 минут при опросе раз в секунду
export const pc = { on: false, stopped: false, rx: [], tx: [], last: null, fails: 0 };

const APP_NAMES = {
  chrome: 'Google Chrome', msedge: 'Microsoft Edge', firefox: 'Firefox', opera: 'Opera', browser: tr('Яндекс Браузер'),
  telegram: 'Telegram', steam: 'Steam', steamwebhelper: 'Steam', discord: 'Discord', svchost: tr('Службы Windows'),
  onedrive: 'OneDrive', teams: 'Teams', 'ms-teams': 'Teams', zoom: 'Zoom', qbittorrent: 'qBittorrent',
  utorrent: 'uTorrent', epicgameslauncher: 'Epic Games', powershell: tr('InTouch (сервер)'), spotify: 'Spotify',
  whatsapp: 'WhatsApp', viber: 'Viber', skype: 'Skype', searchhost: tr('Поиск Windows'), system: tr('Система'),
};

const mbit = bytesPerSec => (bytesPerSec * 8) / 1e6;
export function fmtMbit(v) {
  const s = v < 1 ? v.toFixed(2) : v < 100 ? v.toFixed(1) : String(Math.round(v));
  return s.replace('.', DEC);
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
    if (pill.hidden) pill.hidden = false;
    setHTML(pill.querySelector('span'), tr('{0} {1} &nbsp;{2} {3} Мбит/с', DOWN, fmtMbit(mbit(d.rx)), UP, fmtMbit(mbit(d.tx))));
    render();
  } catch (e) {
    pc.fails++;
    if (pc.on && pc.fails >= 3) {
      renderDown(tr('Сервер не отвечает. Запусти иконку InTouch на рабочем столе.'));
      $('#pillLoad').hidden = true;
      pc.on = false;
    }
  }
  // свёрнутое окно опрашивает редко — этого хватает, чтобы сервер не выключился
  // живые цифры на «Главной» и в «Сети» — раз в секунду, в других разделах хватит раза в 2 секунды
  const live = $('#tab-home').classList.contains('active') || $('#tab-net').classList.contains('active');
  setTimeout(poll, document.hidden ? 30e3 : live ? 1000 : 2000);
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
  setText($('#pcRx'), fmtMbit(rx));
  setText($('#pcTx'), fmtMbit(tx));
  const a = d.adapter;
  setHTML($('#pcAdapter'), a ? (a.kind === 'wifi' ? icon('wifi') : a.kind === 'ethernet' ? icon('plug') : '') + esc(a.name) : tr('нет сети'));

  const cap = capacity();
  const bar = $('#pcLoadBar');
  if (cap) {
    const pct = Math.min(100, Math.max(rx / cap.d, tx / cap.u) * 100);
    setBar(bar, Math.max(1, pct) / 100);
    setCls(bar, pct > 80 ? 'high' : pct > 50 ? 'mid' : '');
    const word = pct > 80 ? tr('сеть загружена почти полностью') : pct > 50 ? tr('сеть заметно загружена') : pct > 15 ? tr('сеть немного загружена') : tr('сеть почти свободна');
    setText($('#pcLoadTxt'), tr('Занято {0}% канала ({1} Мбит/с) — {2}', Math.round(pct), fmtMbit(cap.d), word));
    $('#pcLoadTxt').title = cap.src === 'test' ? tr('Канал — по последнему замеру скорости') : tr('Канал — скорость связи с роутером. Измерь скорость интернета, чтобы процент был точнее.');
  } else {
    setBar(bar, 0);
    setText($('#pcLoadTxt'), '');
  }

  lineChart($('#pcChart'), pc.rx, {
    floor0: true, step: 3, axis: $('#pcAxis'), empty: tr('Собираю данные…'),
    timeFmt: t => new Date(t).toLocaleTimeString(LOCALE),
    tip: i => `<b>${DOWN} ${fmtMbit(pc.rx[i].v)} · ${UP} ${fmtMbit(pc.tx[i] ? pc.tx[i].v : 0)}</b><span>${tr('Мбит/с ·')} ${new Date(pc.rx[i].t).toLocaleTimeString(LOCALE)}</span>`,
    extra: [{ pts: pc.tx, color: '#5aa9ff' }],
    fmt: (v, top) => (top < 10 ? v.toFixed(1).replace('.', DEC) : String(Math.round(v))),
  });

  // плитки: Wi-Fi, пинг до роутера, скорость связи
  let tiles = '';
  const w = d.wifi;
  if (a && a.kind === 'wifi' && w && w.signal != null) {
    const q = w.signal >= 80 ? tr('отличный') : w.signal >= 60 ? tr('хороший') : w.signal >= 40 ? tr('средний') : tr('слабый');
    tiles += `<div class="stat"><b>${w.signal}%</b><small>Wi-Fi ${q}${w.ssid ? ' · ' + esc(w.ssid) : ''}</small></div>`;
  } else if (a && a.kind === 'ethernet') {
    tiles += tr('<div class="stat"><b>Кабель</b><small>подключение</small></div>');
  } else {
    tiles += tr('<div class="stat"><b>—</b><small>сигнал Wi-Fi</small></div>');
  }
  const gp = d.gwPing;
  tiles += `<div class="stat"><b>${gp == null ? '—' : gp < 0 ? tr('нет') : gp + tr(' мс')}</b><small>${tr('пинг до роутера')}</small></div>`;
  const link = (w && w.rxRate) || (a && a.speed ? a.speed / 1e6 : 0);
  tiles += `<div class="stat"><b>${link ? fmtMbit(link) : '—'}</b><small>${tr('Мбит/с до роутера')}</small></div>`;
  setHTML($('#pcStats'), tiles);

  const hint = $('#pcWifiHint');
  const noWifiInfo = d.hasWifi && a && a.kind === 'wifi' && !(w && w.signal != null);
  if (hint.hidden !== !noWifiInfo) hint.hidden = !noWifiInfo;
  if (noWifiInfo) hint.textContent = tr('Windows скрывает сигнал Wi-Fi. Включи «Параметры → Конфиденциальность → Расположение», и он появится.');

  // сколько памяти занимает сервер: при превышении лимита он перезапускается сам
  const mem = typeof d.mem === 'number' ? tr(' · память ') + d.mem + tr(' МБ') : '';
  setHTML($('#pcServer'), pc.oldServer ? iconText('⚠️ ' + OLD_SERVER_TEXT) : esc(tr('Сервер: ') + location.host + (d.sv ? tr(' · версия ') + d.sv : '') + mem));
}

function renderDown(text) {
  $('#pcCard').hidden = false;
  $('#pcRx').textContent = '—';
  $('#pcTx').textContent = '—';
  $('#pcLoadTxt').textContent = text;
  setBar($('#pcLoadBar'), 0);
}

async function loadApps() {
  if (!$('#pcAppsBox').open || pc.stopped) return;
  try {
    const r = await fetch('api/apps', { cache: 'no-store' });
    const d = await r.json();
    const apps = d.apps || [];
    $('#pcApps').innerHTML = apps.length
      ? apps.map(x => {
        // «Система» — так сервер называет соединения без программы
        const nice = APP_NAMES[String(x.name).toLowerCase()] || x.title || (x.name === 'Система' ? tr('Система') : x.name);
        const ph = placeholder(nice, x.name);
        const icon = x.icon
          ? `<img class="app-ic" src="api/appicon?n=${encodeURIComponent(x.name)}" alt="" data-n="${esc(x.name)}" data-nice="${esc(nice)}">`
          : badge(ph, tr('Windows не показывает, где лежит эта программа'));
        return `<li class="app">${icon}<span class="l-main">${esc(nice)}</span><span class="l-val">${x.count} ${plural(x.count)}</span></li>`;
      }).join('')
      : tr('<li class="empty">Нет данных</li>');
    // иконки, которые не загрузились, заменяем значком; причину видно при наведении
    $$('#pcApps img.app-ic').forEach(img => img.addEventListener('error', async () => {
      const holder = document.createElement('span');
      holder.innerHTML = badge(placeholder(img.dataset.nice, img.dataset.n), '');
      const el = holder.firstChild;
      img.replaceWith(el);
      try { const r = await fetch(img.src); const j = await r.json(); if (j.error) el.title = tr('Иконка не загрузилась: ') + tr(j.error); } catch (e) { /* нет причины */ }
    }, { once: true }));
  } catch (e) {
    $('#pcApps').innerHTML = tr('<li class="empty">Не получилось узнать</li>');
  }
}

// Значки популярных программ (если настоящую иконку достать не вышло)
const BRANDS = {
  chrome: ['🌐', '#4285F4'], msedge: ['🌊', '#0C59A4'], firefox: ['🦊', '#E66000'], opera: ['O', '#FF1B2D'],
  browser: ['Я', '#FC3F1D'], brave: ['🦁', '#FB542B'], telegram: ['✈️', '#2AABEE'], discord: ['🎮', '#5865F2'],
  steam: ['🎮', '#1B2838'], steamwebhelper: ['🎮', '#1B2838'], spotify: ['🎵', '#1DB954'], zoom: ['🎥', '#2D8CFF'],
  teams: ['👥', '#5059C9'], 'ms-teams': ['👥', '#5059C9'], skype: ['S', '#00AFF0'], whatsapp: ['💬', '#25D366'],
  viber: ['📞', '#7360F2'], onedrive: ['☁️', '#0078D4'], dropbox: ['📦', '#0061FF'], qbittorrent: ['⬇️', '#2F67BA'],
  utorrent: ['⬇️', '#78B13F'], epicgameslauncher: ['E', '#2A2A2A'], 'battle.net': ['⚔️', '#148EFF'], code: ['⌨️', '#007ACC'],
  slack: ['#', '#4A154B'], obs64: ['⏺', '#302E31'], svchost: ['🪟', '#0078D4'], system: ['🪟', '#0078D4'],
  'система': ['🪟', '#0078D4'], searchhost: ['🔍', '#0078D4'], powershell: ['⚡', '#11141B'], explorer: ['📁', '#F2B705'],
};

// Значок: фирменный цвет популярной программы или первая буква на «своём» цвете
function placeholder(nice, name) {
  const b = BRANDS[String(name || '').toLowerCase()];
  if (b) return { l: b[0], bg: b[1] };
  const s = String(nice || name || '?');
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return { l: s.trim().charAt(0).toUpperCase() || '?', bg: `hsl(${h} 55% 45%)` };
}
const badge = (ph, why) => `<span class="app-ic ph" style="background:${ph.bg}"${why ? ` title="${esc(why)}"` : ''}>${esc(ph.l)}</span>`;

function plural(n) {
  if (lang === 'en') return n === 1 ? 'connection' : 'connections';
  const a = n % 10, b = n % 100;
  if (a === 1 && b !== 11) return tr('соединение');
  if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return tr('соединения');
  return tr('соединений');
}

export function init() {
  if (!isPcServer) {
    // на телефоне установщик для Windows не нужен
    $('#pcInstallCard').hidden = isMobile;
    return;
  }
  $('#pcStop').addEventListener('click', async () => {
    if (!confirm(tr('Выключить сервер? Нагрузка на сеть перестанет обновляться, пока снова не запустишь иконку.'))) return;
    pc.stopped = true;
    try { await fetch('api/stop', { cache: 'no-store' }); } catch (e) { /* уже выключен */ }
    renderDown(tr('Сервер выключен. Чтобы снова видеть нагрузку, запусти иконку InTouch на рабочем столе.'));
    pc.on = false;
    $('#pillLoad').hidden = true;
    toast(tr('Сервер выключен'));
  });
  $('#pcAppsBox').addEventListener('toggle', loadApps);
  // окно закрыли — просим сервер выключиться (при перезагрузке страницы он передумает)
  window.addEventListener('pagehide', () => { try { navigator.sendBeacon('api/bye'); } catch (e) { /* ignore */ } });
  setInterval(loadApps, 30000);
  on('tab', t => { if (t === 'net') render(); });
  poll();
}
