// Только на компьютере через иконку InTouch:
// кто подключён к домашней сети и какие Wi-Fi сети вокруг (и на каком канале свободнее).
import { $, esc, on, toast, isPcServer, fmtDurShort, apiGet, errText } from './util.js';
import { isClosed } from './layout.js';
import { tr, DEC } from './i18n.js';
import { icon } from './icons.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));

export const lan = { devices: null, scanning: false, at: 0, wifi: null, wifiAt: 0, wifiBusy: false, err: '', wifiErr: '' };

// ---------- устройства ----------
const randomMac = mac => /^[0-9a-f]([26ae])/i.test(String(mac).replace(/[^0-9a-f]/gi, ''));

function kind(d) {
  const n = (d.name || '').toLowerCase();
  if (d.gateway) return { icon: 'router', label: tr('Роутер') };
  if (d.me) return { icon: 'laptop', label: tr('Этот компьютер') };
  if (/iphone|ipad|android|galaxy|redmi|xiaomi|pixel|huawei|honor|oneplus|poco|realme|phone|oppo|vivo|nokia/.test(n)) return { icon: 'phone', label: tr('Телефон') };
  if (/tv|bravia|chromecast|roku|firetv|fire-tv|webos|tizen|smarttv/.test(n)) return { icon: 'tv', label: tr('Телевизор') };
  if (/playstation|ps4|ps5|xbox|nintendo|switch/.test(n)) return { icon: 'gamepad', label: tr('Приставка') };
  if (/print|epson|canon|brother|laserjet|^hp[-_]/.test(n)) return { icon: 'printer', label: tr('Принтер') };
  if (/cam|camera|doorbell|ipc/.test(n)) return { icon: 'camera', label: tr('Камера') };
  if (/desktop|laptop|notebook|macbook|imac|^pc[-_]|^win/.test(n)) return { icon: 'laptop', label: tr('Компьютер') };
  if (randomMac(d.mac)) return { icon: 'phone', label: tr('Телефон или планшет') };
  return { icon: 'help', label: tr('Устройство') };
}

const shortName = n => (n ? String(n).split('.')[0] : '');
const ipNum = ip => ip.split('.').reduce((a, b) => a * 256 + Number(b), 0);
const fmtMac = m => { const h = String(m || '').replace(/[^0-9a-f]/gi, '').toUpperCase(); return h.length === 12 ? h.match(/../g).join(':') : String(m || ''); };

export async function scanDevices(manual = false) {
  if (!isPcServer || lan.scanning) return;
  lan.scanning = true;
  renderDevices();
  try {
    // сервер ищет по шагам и отвечает «ещё ищу», пока не закончит
    let d = await apiGet('api/devices' + (manual ? '?force=1' : ''));
    for (let i = 0; i < 25 && d.pending; i++) {
      await sleep(500);
      d = await apiGet('api/devices');
    }
    if (d.pending) throw new Error(tr('сканирование заняло слишком много времени'));
    if (d.error === 'no-network') throw new Error(tr('компьютер не подключён к домашней сети'));
    lan.devices = d.devices || [];
    lan.at = Date.now();
    lan.err = '';
    if (manual) toast(tr('Нашёл устройств в сети: {0}', lan.devices.length));
  } catch (e) {
    lan.err = errText(e);
    if (manual) toast(lan.err, 6000);
  }
  lan.scanning = false;
  renderDevices();
}

function renderDevices() {
  const btn = $('#lanScan');
  btn.disabled = lan.scanning;
  btn.textContent = lan.scanning ? tr('Ищу…') : tr('Обновить');
  const list = $('#lanList');
  if (!lan.devices) {
    list.innerHTML = `<li class="empty">${lan.scanning ? tr('Ищу устройства в сети, это займёт пару секунд…') : esc(lan.err || tr('Нажми «Обновить»'))}</li>`;
    $('#lanCount').textContent = '';
    return;
  }
  const devs = [...lan.devices].sort((a, b) => (b.gateway - a.gateway) || (b.me - a.me) || (b.online - a.online) || (ipNum(a.ip) - ipNum(b.ip)));
  $('#lanCount').textContent = devs.length + tr(' устр.');
  list.innerHTML = devs.map(d => {
    const k = kind(d);
    const name = d.me ? tr('Этот компьютер') : shortName(d.name) || k.label;
    const sub = [d.ip, k.label !== name ? k.label : '', fmtMac(d.mac)].filter(Boolean).join(' · ');
    return `<li><div class="dv-i">${icon(k.icon)}</div><div class="l-main"><div>${esc(name)}</div><div class="l-sub">${esc(sub)}</div></div>` +
      `<div class="dv-st ${d.online ? 'on' : ''}">${d.online ? (d.rtt != null ? d.rtt + tr(' мс') : tr('в сети')) : tr('был недавно')}</div></li>`;
  }).join('');
  $('#lanTime').textContent = lan.at ? tr('Обновлено ') + fmtDurShort(Date.now() - lan.at) + tr(' назад') : '';
}

// ---------- соседские Wi-Fi сети ----------
function bandOf(b) {
  const s = String(b.band || '');
  if (/6/.test(s) && !/2[.,]4/.test(s)) return '6';
  if (/5/.test(s)) return '5';
  if (/2[.,]4/.test(s)) return '2.4';
  return b.channel && b.channel <= 14 ? '2.4' : '5';
}

export async function scanWifi(manual = false) {
  if (!isPcServer || lan.wifiBusy) return;
  lan.wifiBusy = true;
  renderWifi();
  try {
    lan.wifi = await apiGet('api/wifi-scan');
    lan.wifiAt = Date.now();
    lan.wifiErr = '';
  } catch (e) {
    lan.wifiErr = errText(e);
    if (manual) toast(lan.wifiErr, 6000);
  }
  lan.wifiBusy = false;
  renderWifi();
}

function analyze(w) {
  const cur = w.current || {};
  const all = [];
  for (const n of w.nets || []) {
    for (const b of n.bssids || []) {
      if (!b.channel) continue;
      const own = (cur.bssid && b.bssid === cur.bssid) || (!cur.bssid && cur.ssid && n.ssid === cur.ssid);
      all.push({ ssid: n.ssid, signal: b.signal || 0, channel: b.channel, band: bandOf(b), own });
    }
  }
  all.sort((a, b) => b.signal - a.signal);
  const mine = all.find(x => x.own);
  // 2,4 ГГц: соседние каналы перекрываются, поэтому считаем нагрузку с весом
  const load24 = ch => all.filter(x => x.band === '2.4' && !x.own).reduce((s, x) => {
    const d = Math.abs(x.channel - ch);
    return d <= 4 ? s + (x.signal / 100) * (1 - d / 5) : s;
  }, 0);
  const count = (band, ch) => all.filter(x => x.band === band && x.channel === ch && !x.own).length;
  let advice = '';
  if (mine) {
    if (mine.band === '2.4') {
      const best = [1, 6, 11].map(ch => ({ ch, v: load24(ch) })).sort((a, b) => a.v - b.v)[0];
      const curV = load24(mine.channel);
      const near = all.filter(x => x.band === '2.4' && !x.own && Math.abs(x.channel - mine.channel) <= 4).length;
      advice = best.ch !== mine.channel && best.v < curV * 0.6
        ? tr('Твоя сеть на канале {0} (2,4 ГГц), рядом {1} сетей. Свободнее канал {2} — его можно выбрать в настройках роутера.', mine.channel, near, best.ch)
        : tr('Твоя сеть на канале {0} (2,4 ГГц) — это один из самых свободных каналов 👍', mine.channel);
    } else {
      const cands = [36, 40, 44, 48, 149, 153, 157, 161].map(ch => ({ ch, v: count(mine.band, ch) })).sort((a, b) => a.v - b.v);
      const curN = count(mine.band, mine.channel);
      advice = curN >= 2 && cands[0].v < curN
        ? tr('Твоя сеть на канале {0} ({1} ГГц), там ещё {2} сетей. Свободнее канал {3}.', mine.channel, mine.band, curN, cands[0].ch)
        : tr('Твоя сеть на канале {0} ({1} ГГц), он почти свободен 👍', mine.channel, mine.band);
    }
  }
  return { all, mine, advice };
}

function renderWifi() {
  const btn = $('#wifiScan');
  btn.disabled = lan.wifiBusy;
  btn.textContent = lan.wifiBusy ? tr('Ищу…') : tr('Обновить');
  const w = lan.wifi;
  if (!w) { $('#wifiBody').innerHTML = `<p class="hint first">${lan.wifiBusy ? tr('Ищу сети вокруг…') : esc(lan.wifiErr || tr('Нажми «Обновить»'))}</p>`; return; }
  if (w.error === 'location') {
    $('#wifiBody').innerHTML = tr('<p class="hint first">Windows скрывает список сетей. Включи «Параметры → Конфиденциальность → Расположение» и нажми «Обновить».</p>');
    return;
  }
  const a = analyze(w);
  if (!a.all.length) { $('#wifiBody').innerHTML = tr('<p class="hint first">Сетей вокруг не видно.</p>'); return; }
  // столбики по каналам 2,4 ГГц
  const per = ch => a.all.filter(x => x.band === '2.4' && x.channel === ch).length;
  const maxN = Math.max(1, ...Array.from({ length: 13 }, (_, i) => per(i + 1)));
  const bars24 = Array.from({ length: 13 }, (_, i) => {
    const ch = i + 1, n = per(ch);
    const own = a.mine && a.mine.band === '2.4' && a.mine.channel === ch;
    return `<div class="ch${own ? ' own' : ''}" title="${tr('Канал')} ${ch}: ${n} ${tr('сетей')}"><b>${n || ''}</b><i style="height:${n ? Math.max(8, (n / maxN) * 100) : 2}%"></i><small>${ch}</small></div>`;
  }).join('');
  const ch5 = [...new Set(a.all.filter(x => x.band !== '2.4').map(x => x.channel))].sort((x, y) => x - y);
  const list5 = ch5.map(ch => {
    const n = a.all.filter(x => x.band !== '2.4' && x.channel === ch).length;
    const own = a.mine && a.mine.band !== '2.4' && a.mine.channel === ch;
    return `<span class="ch5${own ? ' own' : ''}">${ch}<small>×${n}</small></span>`;
  }).join('');
  $('#wifiBody').innerHTML =
    (a.advice ? `<div class="dg-verdict good"><b>${esc(a.advice)}</b></div>` : '') +
    `<div class="tl-label">${tr('2,4 ГГц — сколько сетей на каждом канале')}</div><div class="chbars">${bars24}</div>` +
    (list5 ? `<div class="tl-label">${tr('5 ГГц — занятые каналы')}</div><div class="ch5s">${list5}</div>` : '') +
    `<ul class="list compact">${a.all.slice(0, 15).map(x =>
      `<li><div class="l-main"><div>${x.own ? icon('star', 'own') : ''}${esc(x.ssid || tr('Скрытая сеть'))}${x.own ? tr(' <span class="tag">твоя</span>') : ''}</div>` +
      `<div class="l-sub">${tr('канал')} ${x.channel} · ${x.band} ${tr('ГГц')}</div></div><div class="sig"><i style="width:${x.signal}%"></i></div><span class="l-val">${x.signal}%</span></li>`).join('')}</ul>` +
    `<p class="hint">${tr('Всего рядом')} ${new Set(a.all.map(x => x.ssid + x.channel)).size} ${tr('точек доступа. Обновлено')} ${fmtDurShort(Date.now() - lan.wifiAt)} ${tr('назад.')}</p>`;
}

export function init() {
  if (!isPcServer) return;
  $('#lanCard').hidden = false;
  $('#lanScan').addEventListener('click', () => scanDevices(true));
  $('#wifiScan').addEventListener('click', () => scanWifi(true));
  on('pcstats', d => {
    const was = $('#wifiCard').hidden;
    $('#wifiCard').hidden = !d.hasWifi;
    if (was && d.hasWifi && !lan.wifiAt && !isClosed('wifiCard') && $('#tab-net').classList.contains('active')) scanWifi();
  });
  // сканируем, только когда карточка открыта — так меньше нагрузки
  const wifiOpen = () => !$('#wifiCard').hidden && !isClosed('wifiCard');
  on('tab', t => {
    if (t !== 'net') return;
    if (!isClosed('lanCard') && Date.now() - lan.at > 60e3) scanDevices();
    if (wifiOpen() && Date.now() - lan.wifiAt > 30e3) scanWifi();
  });
  on('open', id => {
    if (id === 'lanCard' && Date.now() - lan.at > 20e3) scanDevices();
    if (id === 'wifiCard' && Date.now() - lan.wifiAt > 20e3) scanWifi();
  });
  setInterval(() => {
    if (!$('#tab-net').classList.contains('active') || document.hidden) return;
    if (!isClosed('lanCard') && Date.now() - lan.at > 120e3) scanDevices();
    if (wifiOpen() && Date.now() - lan.wifiAt > 60e3) scanWifi();
  }, 15e3);
  renderDevices();
  // чтобы на «Главной» сразу было видно, сколько устройств в сети
  setTimeout(() => { if (!lan.devices) scanDevices(); }, 12000);
}
