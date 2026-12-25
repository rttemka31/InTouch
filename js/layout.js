// Раскладка на компьютере: у каждой карточки своя постоянная колонка,
// поэтому при догрузке данных или раскрытии карточек ничего не перепрыгивает.
// На телефоне — одна колонка в исходном порядке.
// Здесь же сворачиваемые карточки: второстепенное спрятано, чтобы не было тесно.
import { $, $$, load, save, emit } from './util.js';
import { opening } from './motion.js';

const LAYOUT = {
  net: {
    3: [['pcCard', 'diagCard'], ['pingCard', 'speedCard', 'hoursCard'], ['outCard', 'lanCard', 'wifiCard']],
    2: [['pcCard', 'diagCard', 'outCard'], ['pingCard', 'speedCard', 'hoursCard', 'lanCard', 'wifiCard']],
  },
  power: {
    3: [['upsCard', 'monCard'], ['barsCard', 'heatCard'], ['logCard', 'voltCard']],
    2: [['upsCard', 'monCard', 'logCard'], ['barsCard', 'heatCard', 'voltCard']],
  },
  plan: {
    3: [['offCard'], ['schedCard'], ['checkCard']],
    2: [['offCard', 'checkCard'], ['schedCard']],
  },
  more: {
    3: [['installCard', 'pcInstallCard', 'themeCard', 'langCard', 'signalCard'], ['netSetCard', 'voltSetCard', 'dataCard'], ['helpCard']],
    2: [['installCard', 'pcInstallCard', 'themeCard', 'langCard', 'signalCard', 'voltSetCard'], ['netSetCard', 'dataCard', 'helpCard']],
  },
};

// Свёрнуты по умолчанию — второстепенные карточки. Пользователь может раскрыть, мы запомним.
const FOLDABLE = ['hoursCard', 'outCard', 'lanCard', 'wifiCard', 'heatCard', 'logCard', 'speedCard', 'barsCard'];
const CLOSED_BY_DEFAULT = ['hoursCard', 'outCard', 'lanCard', 'wifiCard', 'heatCard', 'logCard'];

const columnsFor = w => (w >= 1500 ? 3 : w >= 900 ? 2 : 1);

// Возвращает true, если раскладка поменялась (тогда графики надо перерисовать).
export function apply() {
  const n = columnsFor(window.innerWidth);
  let changed = false;
  for (const [tab, conf] of Object.entries(LAYOUT)) {
    const sec = $('#tab-' + tab);
    if (!sec) continue;
    if (!sec._order) sec._order = [...sec.children].filter(el => !el.classList.contains('hero') && !el.classList.contains('cols'));
    if (sec._n === n) continue;
    sec._n = n;
    changed = true;
    const old = sec.querySelector(':scope > .cols');
    if (n === 1) {
      sec._order.forEach(el => sec.appendChild(el));
    } else {
      const wrap = document.createElement('div');
      wrap.className = 'cols';
      wrap.style.setProperty('--n', n);
      const placed = new Set();
      const cols = conf[n].map(ids => {
        const col = document.createElement('div');
        col.className = 'col';
        ids.forEach(id => { const el = document.getElementById(id); if (el) { col.appendChild(el); placed.add(el); } });
        return col;
      });
      // карточки, которых нет в схеме, — в последнюю колонку
      sec._order.forEach(el => { if (!placed.has(el)) cols[cols.length - 1].appendChild(el); });
      cols.forEach(c => wrap.appendChild(c));
      sec.appendChild(wrap);
    }
    if (old) old.remove();
  }
  return changed;
}

export const isClosed = id => { const el = document.getElementById(id); return !!(el && el.classList.contains('closed')); };

function initFolds() {
  const folds = load('folds', {});
  for (const id of FOLDABLE) {
    const card = document.getElementById(id);
    const head = card && card.querySelector(':scope > .card-h');
    if (!head) continue;
    card.classList.add('foldable');
    card.classList.toggle('closed', id in folds ? folds[id] : CLOSED_BY_DEFAULT.includes(id));
    head.setAttribute('role', 'button');
    head.tabIndex = 0;
    const toggle = () => {
      const closed = !card.classList.contains('closed');
      card.classList.toggle('closed', closed);
      folds[id] = closed;
      save('folds', folds);
      if (!closed) { opening(card); emit('open', id); }
    };
    head.addEventListener('click', e => { if (!e.target.closest('button, select, input, a')) toggle(); });
    head.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === head) { e.preventDefault(); toggle(); } });
  }
}

export function init(onChange) {
  initFolds();
  apply();
  let t;
  window.addEventListener('resize', () => {
    clearTimeout(t);
    t = setTimeout(() => { if (apply() && onChange) onChange(); }, 150);
  });
}
