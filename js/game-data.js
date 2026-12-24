// Данные игры «Генератор» (простая версия).
import { tr, DEC } from './i18n.js';
// Одна валюта — энергия (Вт·ч). Всё, что покупаешь, даёт «+N Вт·ч в секунду».

// Генераторы: e — Вт·ч в секунду за штуку, cost — цена в Вт·ч.
export const PRODUCERS = [
  { id: 'can', icon: '🛢️', name: tr('Сосед с канистрой'), e: 0.5, cost: 15 },
  { id: 'old', icon: '🔧', name: tr('Старый генератор'), e: 4, cost: 100 },
  { id: 'petrol', icon: '⛽', name: tr('Бензиновый генератор'), e: 30, cost: 1100 },
  { id: 'solar', icon: '☀️', name: tr('Солнечная панель'), e: 180, cost: 12000 },
  { id: 'diesel', icon: '🚚', name: tr('Дизель на прицепе'), e: 1000, cost: 130000 },
  { id: 'wind', icon: '🌬️', name: tr('Ветряк'), e: 5500, cost: 1.4e6 },
  { id: 'chp', icon: '🏭', name: tr('Мини-ТЭЦ'), e: 30000, cost: 2e7 },
  { id: 'hydro', icon: '🌊', name: tr('ГЭС'), e: 170000, cost: 3.3e8 },
  { id: 'nuclear', icon: '⚛️', name: tr('АЭС'), e: 1e6, cost: 5.1e9 },
];
export const PROD_GROWTH = 1.15;

// Этапы. Объекты включаются строго по очереди, каждый даёт +y Вт·ч/с.
// cost — цена первой штуки, g — рост цены для повторяющихся, max — сколько штук.
export const STAGES = [
  {
    name: tr('Моя квартира'), icon: '🏠',
    objs: [
      { id: 'lamp', icon: '💡', name: tr('Лампочка'), cost: 10, g: 1.6, max: 3, y: 0.3 },
      { id: 'router', icon: '📶', name: tr('Роутер'), cost: 60, max: 1, y: 1 },
      { id: 'fridge', icon: '🧊', name: tr('Холодильник'), cost: 150, max: 1, y: 2 },
      { id: 'tv', icon: '📺', name: tr('Телевизор'), cost: 300, max: 1, y: 3.5 },
      { id: 'boiler', icon: '🚿', name: tr('Бойлер'), cost: 600, max: 1, y: 6 },
      { id: 'flat', icon: '🏠', name: tr('Вся квартира'), cost: 1200, max: 1, y: 10 },
    ],
  },
  {
    name: tr('Подъезд'), icon: '🏢',
    objs: [
      { id: 'stairs', icon: '💡', name: tr('Свет на лестнице'), cost: 5000, max: 1, y: 15 },
      { id: 'neighbors', icon: '🚪', name: tr('Квартира соседей'), cost: 6000, g: 1.3, max: 8, y: 15 },
      { id: 'intercom', icon: '🔔', name: tr('Домофон и камеры'), cost: 60000, max: 1, y: 100 },
      { id: 'elevator', icon: '🛗', name: tr('Лифт'), cost: 100000, max: 1, y: 150 },
      { id: 'water', icon: '💧', name: tr('Насос для воды'), cost: 160000, max: 1, y: 220 },
    ],
  },
  {
    name: tr('Улица'), icon: '🛣️',
    objs: [
      { id: 'streetlamp', icon: '🏮', name: tr('Фонарь'), cost: 240000, g: 1.25, max: 10, y: 250 },
      { id: 'shop', icon: '🏪', name: tr('Магазин'), cost: 2.4e6, g: 1.3, max: 2, y: 1800 },
      { id: 'pharmacy', icon: '💊', name: tr('Аптека'), cost: 5e6, max: 1, y: 3000 },
      { id: 'house', icon: '🏘️', name: tr('Соседний дом'), cost: 7e6, g: 1.3, max: 4, y: 3500 },
      { id: 'cafe', icon: '☕', name: tr('Кофейня с Wi-Fi'), cost: 2e7, max: 1, y: 7000 },
    ],
  },
  {
    name: tr('Район'), icon: '🌆',
    objs: [
      { id: 'traffic', icon: '🚦', name: tr('Светофор'), cost: 2.6e7, g: 1.2, max: 6, y: 9000 },
      { id: 'tower', icon: '🏢', name: tr('Многоэтажка'), cost: 6.5e7, g: 1.25, max: 6, y: 18000 },
      { id: 'school', icon: '🏫', name: tr('Школа'), cost: 2.6e8, max: 1, y: 50000 },
      { id: 'hospital', icon: '🏥', name: tr('Больница'), cost: 4.55e8, max: 1, y: 80000 },
      { id: 'heat', icon: '🔥', name: tr('Котельная'), cost: 7.8e8, max: 1, y: 120000 },
      { id: 'mall', icon: '🛍️', name: tr('Торговый центр'), cost: 1.3e9, max: 1, y: 180000 },
    ],
  },
  {
    name: tr('Город'), icon: '🏙️',
    objs: [
      { id: 'district', icon: '🌃', name: tr('Микрорайон'), cost: 2e9, g: 1.3, max: 5, y: 250000 },
      { id: 'metro', icon: '🚇', name: tr('Метро'), cost: 1.2e10, max: 1, y: 900000 },
      { id: 'tvtower', icon: '📡', name: tr('Телевышка'), cost: 2e10, max: 1, y: 1.2e6 },
      { id: 'stadium', icon: '🏟️', name: tr('Стадион'), cost: 3e10, max: 1, y: 1.6e6 },
      { id: 'city', icon: '🏙️', name: tr('Весь город'), cost: 6e10, max: 1, y: 3e6 },
    ],
  },
];

export const OFFLINE_MAX_SEC = 8 * 3600;
export const PRESTIGE_MULT = 1.5;
export const TAP_SHARE = 0.1; // нажатие даёт ещё 10% секундной выработки

export function newGame(cities = 0) {
  const s = {
    v: 2, energy: 0, prod: {}, obj: {}, stage: 0, cities, won: false, auto: false,
    taps: 0, made: 0, started: Date.now(), last: Date.now(),
  };
  PRODUCERS.forEach(p => (s.prod[p.id] = 0));
  STAGES.forEach(st => st.objs.forEach(o => (s.obj[o.id] = 0)));
  return s;
}

export const mult = s => Math.pow(PRESTIGE_MULT, s.cities || 0);
export const prodCost = (s, p) => Math.ceil(p.cost * Math.pow(PROD_GROWTH, s.prod[p.id]));
export const objCost = (s, o) => Math.ceil(o.cost * Math.pow(o.g || 1, s.obj[o.id]));

export function perSec(s) {
  let e = 0;
  PRODUCERS.forEach(p => (e += s.prod[p.id] * p.e));
  STAGES.forEach(st => st.objs.forEach(o => (e += s.obj[o.id] * o.y)));
  return e * mult(s);
}
export const tapPower = s => mult(s) + perSec(s) * TAP_SHARE;

// Следующий объект, который можно включить (строго по порядку).
export function nextGoal(s) {
  for (let i = 0; i < STAGES.length; i++) {
    for (const o of STAGES[i].objs) if (s.obj[o.id] < o.max) return { o, stage: i };
  }
  return null;
}

export const stageDone = (s, i) => STAGES[i].objs.every(o => s.obj[o.id] >= o.max);
export function stageProgress(s, i) {
  let have = 0, all = 0;
  STAGES[i].objs.forEach(o => { have += Math.min(s.obj[o.id], o.max); all += o.max; });
  return have / all;
}

export function step(s, dt) {
  const e = perSec(s) * dt;
  s.energy += e;
  s.made += e;
}

// Перенос старого сохранения (версия с топливом и монетами).
export function migrate(old) {
  const s = newGame(old.cities || 0);
  if (old.obj) for (const k in s.obj) s.obj[k] = Math.max(0, Math.min(old.obj[k] || 0, 99));
  s.stage = Math.min(old.stage || 0, STAGES.length - 1);
  s.taps = old.taps || 0;
  s.made = old.made || 0;
  s.started = old.started || Date.now();
  // компенсация: хватит на пару генераторов
  s.energy = Math.max(200, perSec(s) * 120);
  return s;
}
