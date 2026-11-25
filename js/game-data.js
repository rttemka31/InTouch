// Данные игры «Генератор». Отдельный файл, чтобы баланс можно было
// проверять симуляцией без браузера.

// Модели генератора: b — сколько литров в секунду может сжечь,
// e — сколько Вт·ч даёт один литр, cost — цена в монетах.
export const GENS = [
  { name: 'Старый генератор', kw: '0,8 кВт', b: 0.5, e: 10, cost: 0 },
  { name: 'Бензиновый генератор', kw: '2 кВт', b: 1.5, e: 12, cost: 150 },
  { name: 'Инверторный генератор', kw: '3,5 кВт', b: 4, e: 15, cost: 2000 },
  { name: 'Дизельный генератор', kw: '10 кВт', b: 12, e: 20, cost: 25000 },
  { name: 'Промышленный дизель', kw: '60 кВт', b: 40, e: 30, cost: 3e5 },
  { name: 'Газопоршневая станция', kw: '400 кВт', b: 150, e: 45, cost: 4e6 },
  { name: 'Газовая турбина', kw: '2,5 МВт', b: 600, e: 70, cost: 6e7 },
  { name: 'Энергоблок ТЭС', kw: '20 МВт', b: 3000, e: 110, cost: 1e9 },
];

// Улучшение КПД: +15% энергии с литра за уровень.
export const EFF = { base: 60, growth: 2.4, bonus: 0.15 };

// Улучшение ручной подкачки.
export const TAP = { base: 10, growth: 1.8 };

// Источники топлива: f — литров в секунду за штуку.
export const PRODUCERS = [
  { id: 'can', icon: '🛢️', name: 'Канистра от соседа', f: 0.3, cost: 12 },
  { id: 'pump', icon: '⛽', name: 'Ручной насос', f: 1.5, cost: 120 },
  { id: 'truck', icon: '🚚', name: 'Бензовоз', f: 10, cost: 1500 },
  { id: 'refinery', icon: '🏭', name: 'Мини-НПЗ', f: 60, cost: 20000 },
  { id: 'rig', icon: '🛠️', name: 'Нефтевышка', f: 400, cost: 3e5 },
  { id: 'pipe', icon: '🧪', name: 'Трубопровод', f: 3000, cost: 5e6 },
];
export const PROD_GROWTH = 1.15;

// Накопители: c — ёмкость в Вт·ч за штуку.
export const BANKS = [
  { id: 'pb', icon: '🔋', name: 'Павербанк', c: 100, cost: 15 },
  { id: 'car', icon: '🚗', name: 'Автоаккумулятор', c: 1000, cost: 250 },
  { id: 'station', icon: '🔌', name: 'Зарядная станция', c: 5000, cost: 3000 },
  { id: 'home', icon: '🏠', name: 'Домашний накопитель', c: 50000, cost: 40000 },
  { id: 'ind', icon: '🏗️', name: 'Промышленный накопитель', c: 1e6, cost: 8e5 },
  { id: 'sub', icon: '⚡', name: 'Подстанция', c: 25e6, cost: 2e7 },
  { id: 'hydro', icon: '🌊', name: 'ГАЭС', c: 500e6, cost: 5e8 },
];
export const BANK_GROWTH = 1.15;
export const BASE_CAP = 100;

// Этапы и объекты, в которых включаешь свет.
// cost — энергия (Вт·ч) за первую штуку, g — рост цены, max — сколько штук,
// y — монет в секунду за штуку.
export const STAGES = [
  {
    name: 'Моя квартира', icon: '🏠',
    objs: [
      { id: 'lamp', icon: '💡', name: 'Лампочка', cost: 20, g: 1.6, max: 3, y: 1 },
      { id: 'router', icon: '📶', name: 'Роутер', cost: 60, max: 1, y: 3 },
      { id: 'fridge', icon: '🧊', name: 'Холодильник', cost: 150, max: 1, y: 6 },
      { id: 'tv', icon: '📺', name: 'Телевизор', cost: 300, max: 1, y: 10 },
      { id: 'boiler', icon: '🚿', name: 'Бойлер', cost: 600, max: 1, y: 18 },
      { id: 'flat', icon: '🏠', name: 'Вся квартира', cost: 1200, max: 1, y: 35 },
    ],
  },
  {
    name: 'Подъезд', icon: '🏢',
    objs: [
      { id: 'stairs', icon: '💡', name: 'Свет на лестнице', cost: 3000, max: 1, y: 25 },
      { id: 'neighbors', icon: '🚪', name: 'Квартира соседей', cost: 2250, g: 1.25, max: 8, y: 15 },
      { id: 'intercom', icon: '🔔', name: 'Домофон и камеры', cost: 7500, max: 1, y: 60 },
      { id: 'elevator', icon: '🛗', name: 'Лифт', cost: 18000, max: 1, y: 125 },
      { id: 'water', icon: '💧', name: 'Насос для воды', cost: 30000, max: 1, y: 200 },
    ],
  },
  {
    name: 'Улица', icon: '🛣️',
    objs: [
      { id: 'streetlamp', icon: '🏮', name: 'Фонарь', cost: 60000, g: 1.2, max: 10, y: 150 },
      { id: 'shop', icon: '🏪', name: 'Магазин', cost: 300000, g: 1.3, max: 2, y: 750 },
      { id: 'pharmacy', icon: '💊', name: 'Аптека', cost: 500000, max: 1, y: 1200 },
      { id: 'house', icon: '🏘️', name: 'Соседний дом', cost: 800000, g: 1.3, max: 4, y: 1800 },
      { id: 'cafe', icon: '☕', name: 'Кофейня с Wi-Fi', cost: 1.2e6, max: 1, y: 2700 },
    ],
  },
  {
    name: 'Район', icon: '🌆',
    objs: [
      { id: 'traffic', icon: '🚦', name: 'Светофор', cost: 5e6, g: 1.2, max: 6, y: 3750 },
      { id: 'tower', icon: '🏢', name: 'Многоэтажка', cost: 12.5e6, g: 1.25, max: 6, y: 7500 },
      { id: 'school', icon: '🏫', name: 'Школа', cost: 20e6, max: 1, y: 13500 },
      { id: 'hospital', icon: '🏥', name: 'Больница', cost: 37.5e6, max: 1, y: 24000 },
      { id: 'heat', icon: '🔥', name: 'Котельная', cost: 75e6, max: 1, y: 45000 },
      { id: 'mall', icon: '🛍️', name: 'Торговый центр', cost: 125e6, max: 1, y: 75000 },
    ],
  },
  {
    name: 'Город', icon: '🏙️',
    objs: [
      { id: 'district', icon: '🌃', name: 'Микрорайон', cost: 300e6, g: 1.3, max: 5, y: 180000 },
      { id: 'metro', icon: '🚇', name: 'Метро', cost: 400e6, max: 1, y: 240000 },
      { id: 'tvtower', icon: '📡', name: 'Телевышка', cost: 800e6, max: 1, y: 480000 },
      { id: 'stadium', icon: '🏟️', name: 'Стадион', cost: 1.2e9, max: 1, y: 720000 },
      { id: 'city', icon: '🏙️', name: 'Весь город', cost: 3e9, max: 1, y: 1.8e6 },
    ],
  },
];

// Ограничение на заработок, пока игра закрыта.
export const OFFLINE_MAX_SEC = 8 * 3600;
// Бонус за каждый полностью освещённый город.
export const PRESTIGE_MULT = 1.5;

export function newGame(cities = 0) {
  const s = {
    v: 1, fuel: 0, energy: 0, coins: 0,
    tapLvl: 0, genLvl: 0, effLvl: 0,
    prod: {}, bank: {}, obj: {},
    stage: 0, cities, won: false,
    taps: 0, made: 0, started: Date.now(), last: Date.now(),
  };
  PRODUCERS.forEach(p => (s.prod[p.id] = 0));
  BANKS.forEach(b => (s.bank[b.id] = 0));
  STAGES.forEach(st => st.objs.forEach(o => (s.obj[o.id] = 0)));
  return s;
}

export const mult = s => Math.pow(PRESTIGE_MULT, s.cities || 0);
export const fuelPerSec = s => PRODUCERS.reduce((a, p) => a + s.prod[p.id] * p.f, 0) * mult(s);
export const tapFuel = s => (1 + 2 * s.tapLvl) * mult(s) + fuelPerSec(s) * 0.1;
export const tapCost = s => Math.ceil(TAP.base * Math.pow(TAP.growth, s.tapLvl));
export const effCost = s => Math.ceil(EFF.base * Math.pow(EFF.growth, s.effLvl));
export const burnRate = s => GENS[s.genLvl].b * mult(s);
export const whPerL = s => GENS[s.genLvl].e * (1 + EFF.bonus * s.effLvl);
export const capacity = s => BASE_CAP + BANKS.reduce((a, b) => a + s.bank[b.id] * b.c, 0);
export const prodCost = (s, p) => Math.ceil(p.cost * Math.pow(PROD_GROWTH, s.prod[p.id]));
export const bankCost = (s, b) => Math.ceil(b.cost * Math.pow(BANK_GROWTH, s.bank[b.id]));
export const objCost = (s, o) => Math.ceil(o.cost * Math.pow(o.g || 1, s.obj[o.id]));
export const coinsPerSec = s => {
  let y = 0;
  STAGES.forEach(st => st.objs.forEach(o => (y += s.obj[o.id] * o.y)));
  return y * mult(s);
};
export const stageDone = (s, i) => STAGES[i].objs.every(o => s.obj[o.id] >= o.max);
export const stageProgress = (s, i) => {
  let have = 0, all = 0;
  STAGES[i].objs.forEach(o => { have += Math.min(s.obj[o.id], o.max); all += o.max; });
  return have / all;
};

// Один шаг симуляции. Возвращает, сколько топлива сожжено.
export function step(s, dt) {
  s.fuel += fuelPerSec(s) * dt;
  const cap = capacity(s);
  const e = whPerL(s);
  const room = Math.max(0, cap - s.energy);
  const burn = Math.min(burnRate(s) * dt, s.fuel, room / e);
  s.fuel -= burn;
  s.energy = Math.min(cap, s.energy + burn * e);
  s.made += burn * e;
  s.coins += coinsPerSec(s) * dt;
  return burn;
}
