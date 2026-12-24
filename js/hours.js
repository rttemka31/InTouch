// Статистика по времени суток: когда интернет хуже и когда чаще пропадает свет.
import { $, on, WEEKDAYS } from './util.js';
import { net } from './net.js';
import { power } from './power.js';
import { tr, DEC } from './i18n.js';

const DAY = 864e5;
const span = h => `${h}:00–${(h + 1) % 24}:00`;

// ---------- интернет по часам ----------
function netByHour() {
  const hours = Array.from({ length: 24 }, () => ({ n: 0, sum: 0, fail: 0 }));
  for (const [key, b] of Object.entries(net.hourly)) {
    const h = Number(key.split('-')[3]);
    if (!(h >= 0 && h < 24)) continue;
    hours[h].n += b.n; hours[h].sum += b.sum; hours[h].fail += b.fail;
  }
  // сколько раз интернет пропадал в каждый час (за 4 недели)
  const drops = new Array(24).fill(0);
  const since = Date.now() - 28 * DAY;
  for (const r of net.log) if (r.s >= since) drops[new Date(r.s).getHours()]++;
  return hours.map((b, h) => ({ h, n: b.n, avg: b.n ? b.sum / b.n : null, fail: b.fail, drops: drops[h] }));
}

function renderNet() {
  const data = netByHour();
  const withData = data.filter(d => d.n >= 6);
  const max = Math.max(60, ...withData.map(d => d.avg));
  const now = new Date().getHours();
  $('#hourNetBars').innerHTML = data.map(d => {
    const cls = d.avg == null || d.n < 3 ? 'none' : d.avg < 60 ? 'good' : d.avg < 150 ? 'warn' : 'bad';
    const hgt = d.avg == null || d.n < 3 ? 4 : Math.max(6, (d.avg / max) * 100);
    const tip = d.avg == null ? tr('{0}: нет данных', span(d.h)) : tr('{0}: пинг {1} мс{2}', span(d.h), Math.round(d.avg), d.drops ? tr(', пропадал {0} раз', d.drops) : '');
    return `<div class="hb${d.h === now ? ' now' : ''}" title="${tip}"><i class="${cls}" style="height:${hgt}%"></i>${d.drops ? '<em></em>' : ''}<small>${d.h % 3 === 0 ? d.h : ''}</small></div>`;
  }).join('');

  let text = tr('Собираю данные: статистика появится, когда приложение поработает в разное время суток.');
  if (withData.length >= 4) {
    const best = withData.reduce((a, b) => (b.avg < a.avg ? b : a));
    const worst = withData.reduce((a, b) => (b.avg > a.avg ? b : a));
    text = tr('Лучше всего интернет в {0} (пинг {1} мс), хуже всего — в {2} ({3} мс', span(best.h), Math.round(best.avg), span(worst.h), Math.round(worst.avg));
    text += worst.avg > best.avg * 1.3 ? tr(', на {0}% медленнее).', Math.round((worst.avg / best.avg - 1) * 100)) : ').';
  }
  const dr = data.reduce((a, b) => (b.drops > a.drops ? b : a));
  if (dr.drops >= 2) text += tr(' Чаще всего интернет пропадает в {0} ({1} раз за 4 недели).', span(dr.h), dr.drops);
  $('#hourNetText').textContent = text;
}

// ---------- свет: тепловая карта день недели × час ----------
function powerGrid() {
  const grid = Array.from({ length: 7 }, () => new Array(24).fill(0)); // минуты без света
  const since = Date.now() - 28 * DAY;
  for (const r of power.log) {
    const s = Math.max(r.s, since), e = r.e ?? Date.now();
    for (let t = s; t < e; t += 5 * 60e3) {
      const d = new Date(t);
      grid[(d.getDay() + 6) % 7][d.getHours()] += Math.min(5, (e - t) / 60e3);
    }
  }
  return grid;
}

function renderPower() {
  const grid = powerGrid();
  const max = Math.max(1, ...grid.flat());
  const order = [1, 2, 3, 4, 5, 6, 0];
  let html = '<div class="hm-row hm-head"><span></span>' + Array.from({ length: 24 }, (_, h) => `<b>${h % 6 === 0 ? h : ''}</b>`).join('') + '</div>';
  grid.forEach((row, i) => {
    html += `<div class="hm-row"><span>${WEEKDAYS[order[i]]}</span>` + row.map((m, h) => {
      const a = m ? 0.18 + 0.82 * (m / max) : 0;
      return `<i style="${a ? `background:color-mix(in srgb, var(--bad) ${Math.round(a * 100)}%, var(--card-2))` : ''}" title="${WEEKDAYS[order[i]]}, ${span(h)}: ${m ? Math.round(m) + tr(' мин без света') : tr('свет был')}"></i>`;
    }).join('') + '</div>';
  });
  $('#hourPowerMap').innerHTML = html;

  const byHour = new Array(24).fill(0);
  const byDay = new Array(7).fill(0);
  grid.forEach((row, i) => row.forEach((m, h) => { byHour[h] += m; byDay[i] += m; }));
  const total = byHour.reduce((a, b) => a + b, 0);
  let text = tr('Пока нет записанных отключений за последние 4 недели.');
  if (total > 0) {
    // самое «тяжёлое» окно из двух часов подряд
    let bestH = 0, bestV = -1;
    for (let h = 0; h < 24; h++) { const v = byHour[h] + byHour[(h + 1) % 24]; if (v > bestV) { bestV = v; bestH = h; } }
    const dayI = byDay.indexOf(Math.max(...byDay));
    const ON_DAY = [tr('в воскресенье'), tr('в понедельник'), tr('во вторник'), tr('в среду'), tr('в четверг'), tr('в пятницу'), tr('в субботу')];
    text = tr('Чаще всего света нет в {0}:00–{1}:00. Больше всего отключений {2}. Всего за 4 недели без света {3} ч.', bestH, (bestH + 2) % 24, ON_DAY[order[dayI]], Math.round(total / 60));
  }
  $('#hourPowerText').textContent = text;
}

export function init() {
  on('tab', t => {
    if (t === 'net') renderNet();
    if (t === 'power') renderPower();
  });
  setInterval(() => {
    if ($('#tab-net').classList.contains('active')) renderNet();
    if ($('#tab-power').classList.contains('active')) renderPower();
  }, 60e3);
}
