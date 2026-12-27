// Внешний IP-адрес и провайдер (через get.geojs.io). Тот же ответ используется,
// чтобы определить регион для официальных графиков.
import { load, save, on, emit } from './util.js';
import { net } from './net.js';

const GEO = 'https://get.geojs.io/v1/ip/geo.json';

export const ipInfo = {
  ip: null, org: '', city: '', at: 0, error: false, geo: null,
  prev: load('lastIp', null),
  changedAt: load('ipChangedAt', 0),
};

let pending = null;

// Свежие данные (не старше maxAge), иначе новый запрос.
export function getGeo(maxAge = 10 * 60e3) {
  if (ipInfo.geo && Date.now() - ipInfo.at < maxAge) return Promise.resolve(ipInfo.geo);
  if (pending) return pending;
  pending = (async () => {
    try {
      const r = await fetch(GEO + '?_=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const g = await r.json();
      ipInfo.geo = g;
      ipInfo.ip = g.ip || null;
      ipInfo.org = String(g.organization_name || g.organization || '').replace(/^AS\d+\s*/, '');
      ipInfo.city = g.city || '';
      ipInfo.at = Date.now();
      ipInfo.error = false;
      if (ipInfo.ip && ipInfo.prev && ipInfo.prev !== ipInfo.ip) {
        ipInfo.changedAt = Date.now();
        save('ipChangedAt', ipInfo.changedAt);
      }
      if (ipInfo.ip) { ipInfo.prev = ipInfo.ip; save('lastIp', ipInfo.ip); }
      return g;
    } catch (e) {
      ipInfo.error = true;
      throw e;
    } finally {
      pending = null;
      emit('ip');
    }
  })();
  return pending;
}

// Маска для скрытого адреса: видно только, что он есть.
export const maskIp = ip => (ip ? String(ip).replace(/[0-9a-f]/gi, '•') : '');

export function init() {
  const refresh = () => getGeo(0).catch(() => {});
  setTimeout(refresh, 2000);
  setInterval(() => { if (!document.hidden) refresh(); }, 15 * 60e3);
  window.addEventListener('online', () => setTimeout(refresh, 3000));
  // интернет вернулся — адрес мог смениться
  let last = null;
  on('net', () => {
    if (last === false && net.online) setTimeout(refresh, 3000);
    last = net.online;
  });
}
