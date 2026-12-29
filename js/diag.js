// «Где поломка»: проверяем цепочку устройство → роутер → интернет → DNS → сервисы
// и говорим простыми словами, где проблема.
import { $, esc, on, emit, toast, isPcServer, isMobile, fmtDurShort, apiGet, errText } from './util.js';
import { net, stability } from './net.js';
import { tr, DEC } from './i18n.js';
import { icon, iconText } from './icons.js';

// Сайты для проверки. Достаточно любого ответа сервера, поэтому берём маленький favicon.
const SERVICES = [
  { id: 'google', name: 'Google', url: 'https://www.google.com/favicon.ico' },
  { id: 'youtube', name: 'YouTube', url: 'https://www.youtube.com/favicon.ico' },
  { id: 'telegram', name: 'Telegram', url: 'https://web.telegram.org/favicon.ico' },
  { id: 'discord', name: 'Discord', url: 'https://discord.com/favicon.ico' },
  { id: 'steam', name: 'Steam', url: 'https://store.steampowered.com/favicon.ico' },
  { id: 'github', name: 'GitHub', url: 'https://github.com/favicon.ico' },
];

export const diag = { running: false, at: 0, result: null };

async function reach(url, timeout = 6000) {
  const ctrl = new AbortController();
  const tm = setTimeout(() => ctrl.abort(), timeout);
  const t0 = performance.now();
  try {
    await fetch(url + '?_=' + Date.now(), { mode: 'no-cors', cache: 'no-store', signal: ctrl.signal });
    return Math.round(performance.now() - t0);
  } catch (e) {
    return null;
  } finally { clearTimeout(tm); }
}

// Итог: короткое слово для «Главной», заголовок и совет.
function verdict(r) {
  const failed = r.services.filter(s => s.ms == null);
  const allFail = failed.length === r.services.length;
  const st = r.stab;
  if (!r.online) {
    return { key: 'device', cls: 'bad', short: tr('Нет сети'), title: tr('📵 Устройство не подключено к сети'), tip: tr('Проверь, включён ли Wi-Fi или мобильный интернет, или подключён ли кабель.') };
  }
  if (r.pc) {
    const gw = r.pc.gw;
    if (gw && gw.n >= 3 && gw.loss >= 60) {
      return { key: 'router', cls: 'bad', short: tr('Роутер'), title: tr('🏠 Роутер не отвечает'), tip: tr('Проверь кабель или Wi-Fi до роутера и что у роутера горят индикаторы. Помогает его перезагрузка.') };
    }
    const inet = r.pc.inet;
    const inetDown = inet && inet.n >= 3 && inet.loss >= 60;
    if (allFail && inetDown) {
      return { key: 'provider', cls: 'bad', short: tr('Провайдер'), title: tr('🌐 Роутер работает, а интернета нет'), tip: tr('Проблема у провайдера или роутер потерял с ним связь. Перезагрузи роутер; если не поможет — звони провайдеру.') };
    }
    if (!r.pc.dnsOk && !inetDown) {
      return { key: 'dns', cls: 'bad', short: 'DNS', title: tr('🔤 Интернет есть, но сайты не открываются по имени'), tip: tr('Сломался DNS. Перезагрузи роутер или поставь в настройках сети DNS 1.1.1.1 и 8.8.8.8.') };
    }
  }
  if (allFail) {
    return { key: 'provider', cls: 'bad', short: tr('Нет сети'), title: tr('🌐 Интернета нет'), tip: isPcServer ? tr('Перезагрузи роутер; если не поможет — звони провайдеру.') : tr('Роутер это или провайдер — с телефона не различить. Перезагрузи роутер; на компьютере с иконкой InTouch проверка точнее.') };
  }
  if (failed.length) {
    const names = failed.map(s => s.name).join(', ');
    return { key: 'services', cls: 'warn', short: tr('Сервисы'), title: tr('🧩 Не открываются: {0}', names), tip: tr('Интернет в порядке, проблема у этих сервисов (сбой или блокировка).') };
  }
  if (st && st.loss != null && st.loss >= 5) {
    return { key: 'unstable', cls: 'warn', short: tr('Нестабильно'), title: tr('📉 Интернет работает, но теряет {0}% пакетов', String(st.loss).replace('.', DEC)), tip: tr('Похоже на слабый Wi-Fi или перегруженный канал. Подойди ближе к роутеру или проверь «Соседские сети».') };
  }
  const slow = r.services.filter(s => s.ms > 1500).map(s => s.name);
  if (slow.length) {
    return { key: 'slow', cls: 'warn', short: tr('Медленно'), title: tr('🐢 Медленно открываются: {0}', slow.join(', ')), tip: tr('Интернет работает, но эти сайты отвечают долго.') };
  }
  return { key: 'ok', cls: 'good', short: tr('Всё ок'), title: tr('✅ Всё работает'), tip: isPcServer ? tr('Роутер, провайдер, DNS и сервисы отвечают.') : tr('Интернет и сервисы отвечают.') };
}

export async function run(manual = false) {
  if (diag.running) return;
  diag.running = true;
  render();
  const r = { online: navigator.onLine !== false, services: [], pc: null, stab: stability() };
  const jobs = SERVICES.map(async s => ({ ...s, ms: r.online ? await reach(s.url) : null }));
  if (isPcServer) {
    jobs.push((async () => {
      try { r.pc = await apiGet('api/diag'); } catch (e) { r.pc = null; r.pcErr = errText(e); }
      return null;
    })());
  }
  const res = await Promise.all(jobs);
  r.services = res.filter(Boolean);
  r.verdict = verdict(r);
  diag.result = r;
  diag.at = Date.now();
  diag.running = false;
  render();
  emit('diag', r);
  if (manual) toast(r.verdict.title);
}

function node(label, ic, state, sub) {
  return `<div class="dg-node ${state}"><div class="dg-i">${icon(ic)}</div><div class="dg-l">${label}</div><div class="dg-s">${sub || ''}</div></div>`;
}

export function render() {
  const box = $('#diagBody');
  if (!box) return;
  const btn = $('#diagRun');
  btn.disabled = diag.running;
  btn.textContent = diag.running ? tr('Проверяю…') : tr('Проверить');
  const r = diag.result;
  if (!r) {
    box.innerHTML = `<p class="hint first">${diag.running ? tr('Проверяю роутер, интернет и сервисы…') : tr('Нажми «Проверить», и я найду, где именно проблема.')}</p>`;
    return;
  }
  const v = r.verdict;
  const okCount = r.services.filter(s => s.ms != null).length;
  const pcd = r.pc;
  const gwState = !pcd ? 'unknown' : (pcd.gw && pcd.gw.n >= 3 && pcd.gw.loss >= 60) ? 'bad' : pcd.gw ? 'good' : 'unknown';
  const gwSub = !pcd ? (isMobile ? tr('не видно с телефона') : tr('нет данных')) : pcd.gw && pcd.gw.avg != null ? pcd.gw.avg + tr(' мс') : pcd.gw ? tr('не отвечает') : tr('нет данных');
  const inetState = v.key === 'provider' ? 'bad' : (okCount ? 'good' : 'bad');
  const dnsState = pcd ? (pcd.dnsOk ? 'good' : 'bad') : (okCount ? 'good' : 'unknown');
  const svcState = okCount === r.services.length ? 'good' : okCount ? 'warn' : 'bad';
  box.innerHTML =
    `<div class="dg-verdict ${v.cls}"><b>${iconText(v.title)}</b><span>${esc(v.tip)}</span></div>` +
    '<div class="dg-chain">' +
      node(isMobile ? tr('Телефон') : tr('ПК'), isMobile ? 'phone' : 'laptop', r.online ? 'good' : 'bad', r.online ? tr('в сети') : tr('нет сети')) +
      node(tr('Роутер'), 'router', r.online ? gwState : 'unknown', gwSub) +
      node(tr('Интернет'), 'globe', r.online ? inetState : 'unknown', pcd && pcd.inet && pcd.inet.avg != null ? pcd.inet.avg + tr(' мс') : '') +
      node('DNS', 'server', r.online ? dnsState : 'unknown', pcd && pcd.dnsMs != null ? pcd.dnsMs + tr(' мс') : '') +
      node(tr('Сервисы'), 'grid', r.online ? svcState : 'unknown', tr('{0} из {1}', okCount, r.services.length)) +
    '</div>' +
    '<div class="dg-svc">' + r.services.map(s =>
      `<div class="dg-chip ${s.ms == null ? 'bad' : s.ms > 1500 ? 'warn' : 'good'}"><i></i>${esc(s.name)}<small>${s.ms == null ? tr('нет§svc') : s.ms + tr(' мс')}</small></div>`).join('') +
    '</div>' +
    (r.pcErr ? `<p class="hint">${tr('Роутер и DNS не проверены.')} ${esc(r.pcErr)}</p>` : '') +
    `<p class="hint">${tr('Проверено')} ${fmtDurShort(Date.now() - diag.at)} ${tr('назад.')}</p>`;
}

export function init() {
  $('#diagRun').addEventListener('click', () => run(true));
  on('tab', t => { if (t === 'net') { render(); if (Date.now() - diag.at > 2 * 60e3) run(); } });
  // интернет пропал или вернулся — сразу перепроверяем, чтобы было видно, где поломка
  let last = null;
  on('net', () => {
    if (net.online !== last && last !== null) setTimeout(() => run(), 1500);
    last = net.online;
  });
  setInterval(() => { if ($('#tab-net').classList.contains('active')) render(); }, 30e3);
  // первая проверка через несколько секунд после запуска, потом раз в 10 минут
  setTimeout(() => run(), 6000);
  setInterval(() => { if (!document.hidden) run(); }, 10 * 60e3);
  render();
}
