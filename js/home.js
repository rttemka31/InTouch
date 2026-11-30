// Раздел «Главная»: все главные цифры в одном месте крупными плитками.
// Нажатие на плитку открывает подробный раздел.
import { $, $$, on, emit, cssVar, fmtDur, fmtDurShort, fmtSpeed, settings, toast } from './util.js';
import { ipInfo, maskIp } from './ip.js';
import { net, downtime, connInfo, qualityWord, runSpeedTest, isSpeedBusy, stability, stabilityWord } from './net.js';
import { power, summary as powerSummary, upsSummary } from './power.js';
import { diag } from './diag.js';
import { lan } from './lan.js';
import { summary as planSummary } from './schedule.js';
import { pc, fmtMbit, capacity } from './pc.js';

// Плитки: id, раздел для перехода, подпись, только для компьютера с сервером
const TILES = [
  { id: 'net', go: 'net', label: '🌐 Интернет', wideOnPhone: true },
  { id: 'power', go: 'power', label: '💡 Свет' },
  { id: 'ping', go: 'net', label: '📶 Пинг', spark: true },
  { id: 'stab', go: 'net', label: '📉 Стабильность' },
  { id: 'down', go: 'net', label: '⬇️ Скачивание', pc: true, spark: true },
  { id: 'up', go: 'net', label: '⬆️ Отдача', pc: true, spark: true },
  { id: 'load', go: 'net', label: '📊 Загрузка сети', pc: true, bar: true },
  { id: 'speed', go: 'net', label: '🚀 Скорость', button: 'Измерить скорость' },
  { id: 'plan', go: 'plan', label: '🗓️ График' },
  { id: 'day', go: 'net', label: '📅 За сутки' },
  { id: 'diag', go: 'net', label: '🩺 Где поломка' },
  { id: 'ip', go: '', label: '🌍 IP-адрес' },
  { id: 'ups', go: 'power', label: '🔋 ИБП', hide: true },
  { id: 'lan', go: 'net', label: '👥 Кто в сети', pc: true },
  { id: 'gw', go: 'net', label: '🏠 Пинг до роутера', pc: true },
  { id: 'link', go: 'net', label: '📡 Подключение' },
];

function build() {
  $('#homeGrid').innerHTML = TILES.map(t =>
    `<div class="tile${t.wideOnPhone ? ' wide' : ''}" id="t-${t.id}" data-go="${t.go}" role="button" tabindex="0"${t.pc || t.hide ? ' hidden' : ''}>` +
      `<div class="t-l">${t.label}</div>` +
      `<div class="t-v" id="t-${t.id}-v">—</div>` +
      `<div class="t-s" id="t-${t.id}-s">&nbsp;</div>` +
      (t.bar ? `<div class="t-bar"><i id="t-${t.id}-bar"></i></div>` : '') +
      (t.spark ? `<canvas class="t-spark" id="t-${t.id}-c"></canvas>` : '') +
      (t.button ? `<button class="btn small t-btn" id="t-${t.id}-b">${t.button}</button>` : '') +
    '</div>',
  ).join('');
}

function set(id, value, sub, cls = '') {
  const el = $('#t-' + id);
  if (!el) return;
  el.classList.remove('good', 'bad', 'warn');
  if (cls) el.classList.add(cls);
  const v = $('#t-' + id + '-v');
  if (v.innerHTML !== value) v.innerHTML = value;
  const s = $('#t-' + id + '-s');
  const subText = sub || ' ';
  if (s.textContent !== subText) s.textContent = subText;
}

const unit = u => `<small>${u}</small>`;

function spark(canvas, series) {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const c = canvas.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  let max = 0;
  series.forEach(s => s.pts.forEach(p => { if (p.v != null && p.v > max) max = p.v; }));
  if (!max) max = 1;
  series.forEach(s => {
    const n = s.pts.length;
    if (n < 2) return;
    c.strokeStyle = s.color;
    c.lineWidth = 1.6;
    c.lineJoin = 'round';
    c.beginPath();
    let pen = false;
    s.pts.forEach((p, i) => {
      if (p.v == null) { pen = false; return; }
      const x = (i / (n - 1)) * w, y = h - 2 - (p.v / max) * (h - 4);
      if (!pen) { c.moveTo(x, y); pen = true; } else c.lineTo(x, y);
    });
    c.stroke();
  });
}

export function render() {
  if (!$('#tab-home').classList.contains('active')) return;
  const now = Date.now();
  const accent = cssVar('--accent'), blue = '#5aa9ff';

  // интернет
  const st = net.online;
  set('net', st == null ? 'Проверяю…' : st ? 'Есть' : 'Нет', st == null ? '' : 'уже ' + fmtDur(now - net.since), st == null ? '' : st ? 'good' : 'bad');

  // пинг
  const ok = net.samples.filter(s => s.v != null).slice(-10);
  const avg = ok.length ? Math.round(ok.reduce((a, s) => a + s.v, 0) / ok.length) : null;
  set('ping', net.ping != null ? net.ping + unit('мс') : '—',
    net.ping != null ? qualityWord(net.ping) + (avg != null ? ' · средний ' + avg : '') : 'нет ответа',
    net.ping == null ? (st === false ? 'bad' : '') : net.ping > 250 ? 'warn' : '');
  spark($('#t-ping-c'), [{ pts: net.samples.slice(-60), color: accent }]);

  // компьютер: нагрузка, роутер
  const d = pc.on ? pc.last : null;
  $$('#homeGrid .tile').forEach(el => {
    const t = TILES.find(x => 't-' + x.id === el.id);
    if (t && t.pc) el.hidden = !d;
  });
  if (d) {
    const rx = pc.rx.length ? pc.rx[pc.rx.length - 1].v : 0;
    const tx = pc.tx.length ? pc.tx[pc.tx.length - 1].v : 0;
    const peak = arr => Math.max(0, ...arr.map(p => p.v));
    set('down', fmtMbit(rx) + unit('Мбит/с'), 'пик за 5 мин ' + fmtMbit(peak(pc.rx)));
    set('up', fmtMbit(tx) + unit('Мбит/с'), 'пик за 5 мин ' + fmtMbit(peak(pc.tx)));
    spark($('#t-down-c'), [{ pts: pc.rx.slice(-90), color: accent }]);
    spark($('#t-up-c'), [{ pts: pc.tx.slice(-90), color: blue }]);
    const cap = capacity();
    if (cap) {
      const pct = Math.min(100, Math.max(rx / cap.d, tx / cap.u) * 100);
      const word = pct > 80 ? 'почти полностью' : pct > 50 ? 'заметно' : pct > 15 ? 'немного' : 'почти свободна';
      set('load', Math.round(pct) + unit('%'), pct > 15 ? 'занята ' + word : 'сеть ' + word, pct > 80 ? 'bad' : pct > 50 ? 'warn' : '');
      const bar = $('#t-load-bar');
      bar.style.width = Math.max(2, pct) + '%';
      bar.className = pct > 80 ? 'high' : pct > 50 ? 'mid' : '';
    } else set('load', '—', 'измерь скорость интернета');
    const gp = d.gwPing;
    set('gw', gp == null ? '—' : gp < 0 ? 'нет' : gp + unit('мс'), gp == null ? 'роутер не найден' : gp < 0 ? 'роутер не отвечает' : gp <= 10 ? 'отлично' : gp <= 50 ? 'нормально' : 'медленно', gp != null && gp < 0 ? 'bad' : gp > 50 ? 'warn' : '');
  }

  // подключение: на компьютере — Wi-Fi или кабель, на телефоне — тип сети
  const a = d && d.adapter;
  if (a && a.kind === 'wifi' && d.wifi && d.wifi.signal != null) {
    set('link', d.wifi.signal + unit('%'), 'Wi-Fi' + (d.wifi.ssid ? ' · ' + d.wifi.ssid : ''), d.wifi.signal < 40 ? 'warn' : '');
  } else if (a && a.kind === 'ethernet') {
    set('link', 'Кабель', a.speed ? fmtMbit(a.speed / 1e6) + ' Мбит/с до роутера' : '');
  } else if (a && a.kind === 'wifi') {
    set('link', 'Wi-Fi', 'сигнал скрыт Windows');
  } else {
    const ci = connInfo();
    set('link', ci.type, ci.label);
  }

  // скорость интернета (последний замер)
  const sp = net.speeds[0];
  const btn = $('#t-speed-b');
  const busy = isSpeedBusy();
  btn.disabled = busy;
  btn.textContent = busy ? 'Меряю…' : 'Измерить скорость';
  if (busy) set('speed', 'Меряю…', 'подожди несколько секунд');
  else if (sp) set('speed', '↓ ' + fmtSpeed(sp.d) + unit('Мбит/с'), '↑ отдача ' + (sp.u != null ? fmtSpeed(sp.u) : '—') + ' · замер ' + fmtDurShort(now - sp.t) + ' назад');
  else set('speed', '—', 'ещё не измеряли');

  // свет и график
  const ps = powerSummary();
  set('power', ps.value, ps.sub, ps.cls);
  const pl = planSummary();
  set('plan', pl.value, pl.sub, pl.cls);

  // стабильность: потери пакетов и джиттер
  const stb = stability();
  const sw = stabilityWord(stb);
  set('stab', stb.loss != null ? String(stb.loss).replace('.', ',') + unit('% потерь') : '—',
    (stb.jitter != null ? 'джиттер ' + String(stb.jitter).replace('.', ',') + ' мс · ' : '') + sw.text, sw.cls === 'good' ? '' : sw.cls);

  // где поломка
  const r = diag.result;
  if (diag.running && !r) set('diag', 'Проверяю…', 'роутер, интернет, сервисы');
  else if (r) set('diag', r.verdict.short, r.verdict.title.replace(/^\S+\s/, ''), r.verdict.cls === 'good' ? '' : r.verdict.cls);
  else set('diag', '—', 'нажми, чтобы проверить');

  // ИБП — только если подключён
  const us = upsSummary();
  $('#t-ups').hidden = !us;
  if (us) set('ups', us.value, us.sub, us.cls);

  // кто в сети (компьютер)
  if (d && lan.devices) {
    const on = lan.devices.filter(x => x.online).length;
    set('lan', lan.devices.length + unit('устр.'), 'сейчас в сети ' + on);
  } else if (d) set('lan', lan.scanning ? 'Ищу…' : '—', 'открой «Сеть», чтобы найти');

  // IP-адрес: внешний (и локальный на компьютере), можно скрыть в настройках
  const shownIp = settings.hideIp && Date.now() > revealUntil ? maskIp(ipInfo.ip) : ipInfo.ip;
  const ipSub = [ipInfo.org, d && d.localIp ? 'в сети ' + (settings.hideIp && Date.now() > revealUntil ? maskIp(d.localIp) : d.localIp) : '']
    .filter(Boolean).join(' · ');
  if (ipInfo.ip) {
    const changed = ipInfo.changedAt && now - ipInfo.changedAt < 864e5 ? ' · сменился ' + fmtDurShort(now - ipInfo.changedAt) + ' назад' : '';
    set('ip', `<span class="ip-v">${shownIp}</span>`, (ipSub || (settings.hideIp ? 'нажми, чтобы показать' : 'нажми, чтобы скопировать')) + changed);
  } else set('ip', ipInfo.error ? 'нет' : '…', ipInfo.error ? 'не получилось узнать' : 'узнаю адрес');

  // пропадания за сутки
  const dn = downtime(net.log, now - 864e5, now);
  const dp = downtime(power.log, now - 864e5, now);
  set('day', `${dn.count}${unit('сеть')} · ${dp.count}${unit('свет')}`,
    (dn.total ? 'без сети ' + fmtDurShort(dn.total) : 'сеть без перебоев') + (dp.total ? ' · без света ' + fmtDurShort(dp.total) : ''),
    dn.count + dp.count ? 'warn' : '');
}

let revealUntil = 0;
function ipClick() {
  if (!ipInfo.ip) return;
  if (settings.hideIp && Date.now() > revealUntil) {
    revealUntil = Date.now() + 10e3;
    toast('IP показан на 10 секунд');
  } else {
    try { navigator.clipboard.writeText(ipInfo.ip); toast('IP скопирован: ' + ipInfo.ip); } catch (e) { /* без буфера обмена */ }
  }
  render();
}

export function init() {
  build();
  $('#homeGrid').addEventListener('click', e => {
    if (e.target.closest('#t-speed-b')) {
      runSpeedTest();
      setTimeout(render, 50);
      return;
    }
    if (e.target.closest('#t-ip')) { ipClick(); return; }
    const tile = e.target.closest('.tile[data-go]');
    if (tile && tile.dataset.go) emit('go', tile.dataset.go);
  });
  $('#homeGrid').addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.tile[data-go]')) { e.preventDefault(); emit('go', e.target.dataset.go); }
  });
  on('tab', t => { if (t === 'home') render(); });
  on('ip', render);
  on('settings', render);
  setInterval(() => { if (!document.hidden) render(); }, 1000);
  render();
}
