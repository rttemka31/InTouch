// Раздел «Главная»: все главные цифры в одном месте крупными плитками.
// Нажатие на плитку открывает подробный раздел.
import { $, $$, on, emit, esc, cssVar, fmtDur, fmtDurShort, fmtSpeed, settings, toast, DOWN, paintGen, setText, setHTML, setCls, setBar } from './util.js';
import { ipInfo, maskIp } from './ip.js';
import { net, downtime, connInfo, qualityWord, runSpeedTest, isSpeedBusy, stability, stabilityWord } from './net.js';
import { power, summary as powerSummary, upsSummary } from './power.js';
import { diag } from './diag.js';
import { lan } from './lan.js';
import { summary as planSummary } from './schedule.js';
import { pc, fmtMbit, capacity } from './pc.js';
import { tr, DEC } from './i18n.js';
import { icon, SKELETON as SK } from './icons.js';

// Плитки: id, раздел для перехода, подпись, только для компьютера с сервером
const TILES = [
  { id: 'net', go: 'net', ic: 'globe', label: tr('Интернет'), wideOnPhone: true },
  { id: 'power', go: 'power', ic: 'bulb', label: tr('Свет') },
  { id: 'ping', go: 'net', ic: 'signal', label: tr('Пинг'), spark: true },
  { id: 'down', go: 'net', ic: 'down', label: tr('Скачивание'), pc: true, spark: true },
  { id: 'up', go: 'net', ic: 'up', label: tr('Отдача'), pc: true, spark: true },
  { id: 'load', go: 'net', ic: 'chart', label: tr('Загрузка сети'), pc: true, bar: true },
  { id: 'speed', go: 'net', ic: 'gauge', label: tr('Скорость'), button: tr('Измерить скорость') },
  { id: 'plan', go: 'plan', ic: 'calendar', label: tr('График') },
  { id: 'day', go: 'net', ic: 'history', label: tr('За сутки') },
  { id: 'diag', go: 'net', ic: 'pulse', label: tr('Где поломка§tile') },
  { id: 'ip', go: '', ic: 'pin', label: tr('IP-адрес') },
  { id: 'ups', go: 'power', ic: 'battery', label: tr('ИБП'), hide: true },
  { id: 'lan', go: 'net', ic: 'users', label: tr('Кто в сети'), pc: true },
  { id: 'link', go: 'net', ic: 'antenna', label: tr('Подключение') },
];

function build() {
  $('#homeGrid').innerHTML = TILES.map(t =>
    `<div class="tile${t.wideOnPhone ? ' wide' : ''}" id="t-${t.id}" data-go="${t.go}" role="button" tabindex="0"${t.pc || t.hide ? ' hidden' : ''}>` +
      `<div class="t-l">${icon(t.ic)}<span>${t.label}</span></div>` +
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
  if (el._cls !== cls) {
    el.classList.remove('good', 'bad', 'warn');
    if (cls) el.classList.add(cls);
    el._cls = cls;
  }
  const v = $('#t-' + id + '-v');
  if (v && v._h !== value) {
    setHTML(v, value);
    // длинное значение (бывает в переводах) чуть уменьшаем, чтобы не обрезалось.
    // Короткие не измеряем вовсе, а если длина текста не изменилась (22,8 → 23,1) — оставляем как было:
    // лишний пересчёт страницы не нужен
    const len = value.replace(/<[^>]+>/g, '').length;
    if (len !== v._len) {
      v.classList.remove('fit', 'fit2', 'fit3');
      v._len = len;
      if (len > 6) {
        if (!v.clientWidth) { v._h = null; v._len = -1; } // плитка скрыта — измерим, когда покажется
        else if (v.scrollWidth > v.clientWidth) {
          v.classList.add('fit');
          if (v.scrollWidth > v.clientWidth) v.classList.add('fit2');
          if (v.scrollWidth > v.clientWidth) v.classList.add('fit3');
        }
      }
    }
  }
  setText($('#t-' + id + '-s'), sub || ' ');
}

const unit = u => `<small>${u}</small>`;

function spark(canvas, series) {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  const dpr = window.devicePixelRatio || 1;
  // данные не изменились — старая картинка подходит
  const sig = series.map(s => { const p = s.pts[s.pts.length - 1]; return s.pts.length + ':' + (p ? p.t + ':' + p.v : ''); }).join(',') + '|' + w + 'x' + h + '|' + paintGen;
  if (canvas._sig === sig) return;
  canvas._sig = sig;
  const cw = Math.round(w * dpr), ch = Math.round(h * dpr);
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
  const c = canvas.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);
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
  set('net', st == null ? SK : st ? tr('Есть§net') : tr('Нет§net'), st == null ? '' : tr('уже {0}', fmtDur(now - net.since)), st == null ? '' : st ? 'good' : 'bad');

  // пинг
  const ok = net.samples.filter(s => s.v != null).slice(-10);
  const avg = ok.length ? Math.round(ok.reduce((a, s) => a + s.v, 0) / ok.length) : null;
  // пинг вместе со стабильностью: джиттер и потери пакетов
  const stb = stability();
  const sw = stabilityWord(stb);
  const stabTxt = stb.loss != null ? tr('потери {0}%', String(stb.loss).replace('.', DEC)) + (stb.jitter != null ? tr(' · джиттер {0}', String(stb.jitter).replace('.', DEC)) : '') : '';
  set('ping', net.ping != null ? net.ping + unit(tr('мс')) : st == null ? SK : '—',
    net.ping != null ? (stabTxt || qualityWord(net.ping) + (avg != null ? tr(' · средний ') + avg : '')) : st == null ? '' : tr('нет ответа'),
    net.ping == null ? (st === false ? 'bad' : '') : net.ping > 250 || sw.cls === 'bad' ? 'warn' : sw.cls === 'warn' ? 'warn' : '');
  spark($('#t-ping-c'), [{ pts: net.samples.slice(-60), color: accent }]);

  // компьютер: нагрузка, роутер
  const d = pc.on ? pc.last : null;
  $$('#homeGrid .tile').forEach(el => {
    const t = TILES.find(x => 't-' + x.id === el.id);
    if (t && t.pc && el.hidden !== !d) el.hidden = !d;
  });
  if (d) {
    const rx = pc.rx.length ? pc.rx[pc.rx.length - 1].v : 0;
    const tx = pc.tx.length ? pc.tx[pc.tx.length - 1].v : 0;
    const peak = arr => Math.max(0, ...arr.map(p => p.v));
    set('down', fmtMbit(rx) + unit(tr('Мбит/с')), tr('пик за 5 мин ') + fmtMbit(peak(pc.rx)));
    set('up', fmtMbit(tx) + unit(tr('Мбит/с')), tr('пик за 5 мин ') + fmtMbit(peak(pc.tx)));
    spark($('#t-down-c'), [{ pts: pc.rx.slice(-90), color: accent }]);
    spark($('#t-up-c'), [{ pts: pc.tx.slice(-90), color: blue }]);
    const cap = capacity();
    if (cap) {
      const pct = Math.min(100, Math.max(rx / cap.d, tx / cap.u) * 100);
      const word = pct > 80 ? tr('почти полностью') : pct > 50 ? tr('заметно') : pct > 15 ? tr('немного') : tr('почти свободна');
      set('load', Math.round(pct) + unit('%'), pct > 15 ? tr('занята ') + word : tr('сеть ') + word, pct > 80 ? 'bad' : pct > 50 ? 'warn' : '');
      const bar = $('#t-load-bar');
      setBar(bar, Math.max(2, pct) / 100);
      setCls(bar, pct > 80 ? 'high' : pct > 50 ? 'mid' : '');
    } else set('load', '—', tr('измерь скорость интернета'));
  }

  // подключение: на компьютере — Wi-Fi или кабель, на телефоне — тип сети
  const a = d && d.adapter;
  const gp = d ? d.gwPing : null;
  const gwTxt = gp == null ? '' : gp < 0 ? tr(' · роутер не отвечает') : tr(' · роутер ') + gp + tr(' мс');
  const gwBad = gp != null && gp < 0 ? 'bad' : '';
  if (a && a.kind === 'wifi' && d.wifi && d.wifi.signal != null) {
    set('link', d.wifi.signal + unit('%'), 'Wi-Fi' + (d.wifi.ssid ? ' ' + d.wifi.ssid : '') + gwTxt, gwBad || (d.wifi.signal < 40 ? 'warn' : ''));
  } else if (a && a.kind === 'ethernet') {
    set('link', tr('Кабель'), (a.speed ? fmtMbit(a.speed / 1e6) + tr(' Мбит/с') : tr('подключено')) + gwTxt, gwBad);
  } else if (a && a.kind === 'wifi') {
    set('link', 'Wi-Fi', tr('сигнал скрыт Windows') + gwTxt, gwBad);
  } else {
    const ci = connInfo();
    set('link', ci.type, ci.label);
  }

  // скорость интернета (последний замер)
  const sp = net.speeds[0];
  const btn = $('#t-speed-b');
  const busy = isSpeedBusy();
  btn.disabled = busy;
  setText(btn, busy ? tr('Меряю…') : tr('Измерить скорость'));
  if (busy) set('speed', tr('Меряю…'), tr('подожди несколько секунд'));
  else if (sp) set('speed', DOWN + ' ' + fmtSpeed(sp.d) + unit(tr('Мбит/с')), tr('отдача ') + (sp.u != null ? fmtSpeed(sp.u) : '—') + tr(' · замер ') + fmtDurShort(now - sp.t) + tr(' назад'));
  else set('speed', '—', tr('ещё не измеряли'));

  // свет и график
  const ps = powerSummary();
  set('power', ps.value, ps.sub, ps.cls);
  const pl = planSummary();
  set('plan', pl.value, pl.sub, pl.cls);

  // где поломка
  const r = diag.result;
  // до первой проверки (она идёт сама через несколько секунд после запуска) — заглушка
  if (!r) set('diag', SK, diag.running ? tr('роутер, интернет, сервисы') : tr('нажми, чтобы проверить'));
  else set('diag', r.verdict.short, r.verdict.title.replace(/^\S+\s/, ''), r.verdict.cls === 'good' ? '' : r.verdict.cls);

  // ИБП — только если подключён
  const us = upsSummary();
  if ($('#t-ups').hidden !== !us) $('#t-ups').hidden = !us;
  if (us) set('ups', us.value, us.sub, us.cls);

  // кто в сети (компьютер)
  if (d && lan.devices) {
    const on = lan.devices.filter(x => x.online).length;
    set('lan', lan.devices.length + unit(tr('устр.')), tr('сейчас в сети ') + on);
  } else if (d) set('lan', lan.scanning ? tr('Ищу…') : '—', tr('открой «Сеть», чтобы найти'));

  // IP-адрес: внешний (и локальный на компьютере), можно скрыть в настройках
  const shownIp = settings.hideIp && Date.now() > revealUntil ? maskIp(ipInfo.ip) : ipInfo.ip;
  const ipSub = [ipInfo.org, d && d.localIp ? tr('в сети ') + (settings.hideIp && Date.now() > revealUntil ? maskIp(d.localIp) : d.localIp) : '']
    .filter(Boolean).join(' · ');
  if (ipInfo.ip) {
    const changed = ipInfo.changedAt && now - ipInfo.changedAt < 864e5 ? tr(' · сменился ') + fmtDurShort(now - ipInfo.changedAt) + tr(' назад') : '';
    set('ip', `<span class="ip-v${String(ipInfo.ip).includes(':') ? ' v6' : ''}">${esc(shownIp)}</span>`, (ipSub || (settings.hideIp ? tr('нажми, чтобы показать') : tr('нажми, чтобы скопировать'))) + changed);
  } else set('ip', ipInfo.error ? tr('нет') : SK, ipInfo.error ? tr('не получилось узнать') : tr('узнаю адрес'));

  // пропадания за сутки
  const dn = downtime(net.log, now - 864e5, now);
  const dp = downtime(power.log, now - 864e5, now);
  set('day', `${dn.count}${unit(tr('сеть'))} · ${dp.count}${unit(tr('свет'))}`,
    (dn.total ? tr('без сети ') + fmtDurShort(dn.total) : tr('сеть без перебоев')) + (dp.total ? tr(' · без света ') + fmtDurShort(dp.total) : ''),
    dn.count + dp.count ? 'warn' : '');
}

let revealUntil = 0;
function ipClick() {
  if (!ipInfo.ip) return;
  if (settings.hideIp && Date.now() > revealUntil) {
    revealUntil = Date.now() + 10e3;
    toast(tr('IP показан на 10 секунд'));
  } else {
    const ip = ipInfo.ip;
    Promise.resolve().then(() => navigator.clipboard.writeText(ip))
      .then(() => toast(tr('IP скопирован: ') + ip), () => toast(tr('Не получилось скопировать. IP: ') + ip, 5000));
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
    if ((e.key !== 'Enter' && e.key !== ' ') || !e.target.matches('.tile[data-go]')) return;
    e.preventDefault();
    if (e.target.id === 't-ip') ipClick();
    else if (e.target.dataset.go) emit('go', e.target.dataset.go);
  });
  on('tab', t => { if (t === 'home') render(); });
  // поворот телефона или другой размер окна: заново подбираем размер цифр в плитках
  let rt;
  window.addEventListener('resize', () => {
    clearTimeout(rt);
    rt = setTimeout(() => { $$('#homeGrid .t-v').forEach(v => { v._h = null; v._len = -1; }); render(); }, 200);
  });
  on('ip', render);
  on('settings', render);
  setInterval(() => { if (!document.hidden) render(); }, 1000);
  render();
}
