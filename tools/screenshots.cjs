// Делает скриншоты для README на демо-данных (без настоящего IP и личных данных).
// Запуск: node tools/screenshots.cjs            — все скриншоты из tools/screenshots.json
//         node tools/screenshots.cjs phone-home — только один (по имени файла без .png)
// Нужен Node.js и пакет playwright (npm i playwright && npx playwright install chromium).
// время как в Украине — и в браузере, и в демо-графике (иначе после полуночи даты разъедутся)
process.env.TZ = 'Europe/Kyiv';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium, devices } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'screenshots');
const CONF = JSON.parse(fs.readFileSync(path.join(__dirname, 'screenshots.json'), 'utf8'));
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'version.json'), 'utf8')).v;
const PORT = 8799;

// ---------- демо-сервер: файлы приложения + ответы «компьютерного» сервера ----------
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon' };
let devCalls = 0;
function api(p) {
  const t = Date.now() / 1000;
  if (p === '/api/stats') {
    const rx = (38 + 14 * Math.sin(t / 5)) * 1e6 / 8, tx = (3.2 + 1.2 * Math.sin(t / 4)) * 1e6 / 8;
    return {
      app: 'svet-i-set', sv: VERSION, localIp: '192.168.1.34', t: Date.now(), rx, tx,
      adapter: { name: 'Wi-Fi', kind: 'wifi', speed: 866e6, gw: '192.168.1.1', virtual: false }, adapters: [], hasWifi: true,
      wifi: { ssid: 'MyHome', signal: 86, rxRate: 866.7, channel: 6, bssid: 'aa:bb:cc:00:00:01' },
      gw: '192.168.1.1', gwPing: 2, gwStats: { last: 2, loss: 0, jitter: 0.6, avg: 2, n: 60 },
      inet: { last: 24, loss: 0, jitter: 3.1, avg: 25, n: 60, target: '1.1.1.1' }, ups: null,
    };
  }
  if (p === '/api/diag') return { dnsOk: true, dnsMs: 14, dnsServers: ['192.168.1.1'], gw: { last: 2, loss: 0, avg: 2, n: 60 }, inet: { last: 24, loss: 0, avg: 25, n: 60 } };
  if (p === '/api/devices') {
    if (++devCalls % 2) return { pending: true };
    return { devices: [
      { ip: '192.168.1.1', mac: '50-C7-BF-11-22-33', name: 'router.lan', gateway: true, online: true, rtt: 2 },
      { ip: '192.168.1.34', mac: 'A4C3F0112233', name: 'DESKTOP', me: true, online: true, rtt: 0 },
      { ip: '192.168.1.21', mac: '3C-22-FB-11-22-33', name: 'Galaxy-S23.lan', online: true, rtt: 38 },
      { ip: '192.168.1.25', mac: 'DA-11-22-33-44-55', name: null, online: true, rtt: 41 },
      { ip: '192.168.1.40', mac: '00-1A-11-22-33-44', name: 'LG-webOS-TV', online: true, rtt: 6 },
      { ip: '192.168.1.55', mac: '00-11-22-33-44-66', name: 'HP-LaserJet', online: false, rtt: null },
    ] };
  }
  if (p === '/api/wifi-scan') {
    const nets = [{ ssid: 'MyHome', bssids: [{ bssid: 'aa:bb:cc:00:00:01', signal: 86, channel: 6, band: '2.4 GHz' }] }];
    [[1, 62], [6, 48], [11, 35], [6, 30], [3, 22], [36, 58], [44, 31]].forEach(([ch, sg], i) =>
      nets.push({ ssid: 'Neighbor_' + (i + 1), bssids: [{ bssid: '11:22:33:44:55:0' + i, signal: sg, channel: ch, band: ch > 14 ? '5 GHz' : '2.4 GHz' }] }));
    return { nets, current: { ssid: 'MyHome', bssid: 'aa:bb:cc:00:00:01' } };
  }
  if (p === '/api/apps') {
    return { apps: [['chrome', 'Google Chrome', 24], ['Telegram', 'Telegram Desktop', 5], ['Discord', 'Discord', 4], ['steamwebhelper', 'Steam', 3], ['svchost', 'Хост-процесс для служб Windows', 3]]
      .map(([name, title, count]) => ({ name, title, count, icon: false })) };
  }
  if (p === '/api/info') return { log: [new Date().toISOString().slice(0, 16).replace('T', ' ') + ' · скачана версия ' + VERSION] };
  return { ok: true };
}
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(req.url.split('?')[0]);
  if (p.startsWith('/api/')) {
    const body = JSON.stringify(api(p));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(body);
  }
  const file = path.join(ROOT, p === '/' ? 'index.html' : p);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

// ---------- демо-данные в памяти приложения ----------
function seed(opts) {
  const now = Date.now(), H = 3600e3, D = 864e5;
  const set = (k, v) => localStorage.setItem('sv.' + k, JSON.stringify(v));
  set('welcomed', true);
  set('lang', opts.lang || 'ru');
  set('settings', { theme: opts.theme || 'dark', sound: false, vibro: false, notif: false, netInterval: 10, vMin: 190, vMax: 250, remindMin: 30, autoSpeed: 0, slowAlert: true, checkAuto: true, hideIp: false });
  set('netSamples', Array.from({ length: 300 }, (_, i) => ({ t: now - (300 - i) * 10e3, v: i === 212 ? null : Math.round(26 + 8 * Math.sin(i / 11) + ((i * 7919) % 9)) })));
  const hourly = {};
  for (let d = 0; d < 12; d++) for (let h = 0; h < 24; h++) {
    const x = new Date(now - d * D); x.setHours(h);
    hourly[`${x.getFullYear()}-${x.getMonth() + 1}-${x.getDate()}-${h}`] = { n: 30, sum: 30 * (h >= 19 && h <= 22 ? 68 : h < 6 ? 19 : 31), fail: h === 20 && d % 4 === 0 ? 2 : 0 };
  }
  set('netHourly', hourly);
  set('netLog', [{ s: now - 3 * D + 2 * H, e: now - 3 * D + 2 * H + 7 * 60e3 }, { s: now - 6 * D + 11 * H, e: now - 6 * D + 11 * H + 25 * 60e3 }]);
  set('netSpeeds', [{ t: now - 2 * H, d: 94.6, u: 41.2 }, { t: now - 26 * H, d: 88.1, u: 39.5 }]);
  const plog = [];
  for (let d = 1; d < 25; d++) {
    if (d % 5 === 0) continue;
    const s = new Date(now - d * D); s.setHours(d % 3 ? 18 : 8, d % 2 ? 0 : 30, 0, 0);
    plog.push({ id: 'p' + d, s: s.getTime(), e: s.getTime() + (2 + (d % 3)) * H });
  }
  set('powerLog', plog.reverse());
  set('volts', Array.from({ length: 14 }, (_, i) => ({ t: now - (14 - i) * 5 * H, v: 214 + ((i * 13) % 31) })));
  set('official', { region: 'kyiv', group: '1.1', detected: 'kyiv' });
  set('folds', Object.fromEntries((opts.open || []).map(id => [id, false])));
  set('game', {
    v: 2, energy: 41250, stage: 1, cities: 0, won: false, auto: false, buyQty: 1, taps: 1840, made: 2.6e6, started: now - 5 * H, last: now,
    prod: { can: 18, old: 12, petrol: 7, solar: 2, diesel: 0, wind: 0, chp: 0, hydro: 0, nuclear: 0 },
    obj: { lamp: 3, router: 1, fridge: 1, tv: 1, boiler: 1, flat: 1, stairs: 1, neighbors: 5 },
  });
}

// упрощённый официальный график в формате источника (Киев, очередь 1.1)
function scheduleJson() {
  const day = add => {
    const d = new Date(Date.now() + add * 864e5);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const slots = off => {
    const s = {};
    for (let m = 0; m < 1440; m += 30) {
      const h = Math.floor(m / 60);
      s[`${String(h).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`] = off(h) ? 2 : 1;
    }
    return s;
  };
  const days = {
    [day(0)]: slots(h => (h >= 8 && h < 12) || (h >= 18 && h < 22)),
    [day(1)]: slots(h => (h >= 4 && h < 8) || (h >= 14 && h < 18)),
  };
  return { date_today: day(0), regions: [{ cpu: 'kyiv', name_ru: 'Киев', name_ua: 'Київ', name_en: 'Kyiv', schedule: { '1.1': days, '1.2': days }, emergency: false }] };
}

async function shoot(browser, shot) {
  const phone = shot.device === 'phone';
  const ctx = await browser.newContext(phone
    ? { ...devices['Pixel 7'], viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: shot.theme || 'dark', locale: 'ru-RU', timezoneId: 'Europe/Kyiv' }
    : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, colorScheme: shot.theme || 'dark', locale: 'ru-RU', timezoneId: 'Europe/Kyiv' });
  await ctx.addInitScript(seed, { theme: shot.theme, open: shot.open, lang: shot.lang });
  await ctx.addInitScript(isPhone => {
    navigator.getBattery = () => Promise.resolve({ charging: true, level: isPhone ? 0.84 : 1, dischargingTime: Infinity, addEventListener() {} });
  }, phone);
  const json = (route, body) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
  await ctx.route(/gstatic\.com|cloudflare\.com\/cdn-cgi/, r => r.fulfill({ status: 204, body: '' }));
  await ctx.route(/favicon\.ico/, r => r.fulfill({ status: 200, body: '' }));
  await ctx.route(/geojs/, r => json(r, { ip: '203.0.113.42', country_code: 'UA', region: 'Kyiv City', city: 'Kyiv', organization_name: 'Мой провайдер' }));
  await ctx.route(/github\.io\/.*version\.json/, r => json(r, { v: VERSION }));
  await ctx.route(/UA-power-outages-monitor/, r => json(r, scheduleJson()));
  await ctx.route(/outage-data-ua/, r => r.fulfill({ status: 404, body: '' }));
  const page = await ctx.newPage();
  // компьютер — через localhost (с функциями сервера), телефон — как обычный сайт
  const host = phone ? '127.0.0.2' : 'localhost';
  await page.goto(`http://${host}:${PORT}/?tab=${shot.tab || 'home'}`);
  // ждём, пока догрузятся проверки (на «Главной» — «Где поломка» и «Кто в сети»)
  await page.waitForTimeout({ home: 14000, net: 10000 }[shot.tab || 'home'] || 4500);
  if (shot.tab === 'net' && !phone) await page.click('#pcAppsBox summary').catch(() => {});
  await page.waitForTimeout(800);
  await page.mouse.move(0, 0);
  await page.screenshot({ path: path.join(OUT, shot.file) });
  await ctx.close();
  console.log('готово:', shot.file);
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  await new Promise(r => server.listen(PORT, '0.0.0.0', r));
  const only = process.argv[2];
  const browser = await chromium.launch();
  try {
    for (const shot of CONF.shots) {
      if (only && shot.file.replace(/\.png$/, '') !== only) continue;
      await shoot(browser, shot);
    }
  } finally {
    await browser.close();
    server.close();
  }
})();
