// Язык интерфейса: русский, украинский или английский.
// Русский текст в коде — он же ключ словаря: tr('Свет есть') → 'Power is on' / 'Світло є'.
// Подстановки: tr('через {0}', x). Пробелы по краям сохраняются: tr(' мин') → ' min'.
// Язык меняется с перезагрузкой страницы, поэтому строки можно переводить сразу при загрузке модулей.

const STORE = 'sv.lang';

function detect() {
  try {
    const v = JSON.parse(localStorage.getItem(STORE));
    if (v === 'ru' || v === 'uk' || v === 'en') return v;
    // кто уже пользовался приложением до появления английского — остаётся на русском
    let old = false;
    for (let i = 0; i < localStorage.length; i++) if (localStorage.key(i).startsWith('sv.')) old = true;
    // при первом запуске смотрим на язык браузера (первый из знакомых): украинский — украинский интерфейс,
    // русский и соседние — русский, остальные — английский
    const langs = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || 'ru'];
    const hit = langs.find(x => /^(uk|ru|be|kk)\b/i.test(x)) || '';
    const l = old ? 'ru' : /^uk/i.test(hit) ? 'uk' : hit ? 'ru' : 'en';
    // запоминаем выбор, чтобы язык не менялся сам
    localStorage.setItem(STORE, JSON.stringify(l));
    return l;
  } catch (e) { return 'ru'; }
}

export const lang = detect();
export const LOCALE = { en: 'en-GB', uk: 'uk-UA' }[lang] || 'ru-RU';
// десятичный разделитель: 2,5 по-русски и 2.5 по-английски
export const DEC = lang === 'en' ? '.' : ',';
document.documentElement.lang = lang;

// словарь грузим только тем, кому он нужен; для русского он не нужен вовсе
const DICT = lang === 'en' ? (await import('./lang-en.js')).EN : lang === 'uk' ? (await import('./lang-uk.js')).UK : null;
const missing = new Set();

export function tr(s, ...args) {
  // «Есть§net» — та же русская строка, но с подсказкой, к чему она относится (для перевода)
  const ctx = s.indexOf('§');
  let r = ctx < 0 ? s : s.slice(0, ctx);
  if (DICT) {
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
    let v = DICT[m[2]];
    if (v == null && ctx >= 0) v = DICT[m[2].slice(0, m[2].indexOf('§'))];
    if (v != null) r = m[1] + v + m[3];
    else if (m[2]) missing.add(m[2]);
  }
  return args.length ? r.replace(/\{(\d+)\}/g, (_, i) => args[i]) : r;
}

// для проверки: какие строки остались без перевода
window.__svMissing = () => [...missing];

export function setLang(l) {
  try { localStorage.setItem(STORE, JSON.stringify(l)); } catch (e) { /* ignore */ }
  location.reload();
}

// Перевод готовой разметки страницы (index.html): тексты и подсказки.
const norm = s => s.replace(/\s+/g, ' ').trim();
const ATTRS = ['title', 'placeholder', 'aria-label', 'alt', 'data-desk', 'data-desk-html', 'data-tip', 'download'];
export function translatePage(root = document.body) {
  if (!DICT) return;
  // целые абзацы со ссылками и выделением переводим целиком
  root.querySelectorAll('[data-t]').forEach(el => {
    const v = DICT[norm(el.innerHTML)];
    if (v != null) el.innerHTML = v; else missing.add(norm(el.innerHTML));
  });
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const CYR = /[А-Яа-яЁёІіЇїЄє]/;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const raw = n.nodeValue;
    if (!CYR.test(raw)) continue;
    const key = norm(raw);
    const v = DICT[key];
    if (v != null) {
      const lead = raw.match(/^\s*/)[0] ? ' ' : '', trail = raw.match(/\s*$/)[0] ? ' ' : '';
      n.nodeValue = lead + v + trail;
    } else missing.add(key);
  }
  for (const a of ATTRS) {
    root.querySelectorAll('[' + a + ']').forEach(el => {
      const raw = el.getAttribute(a);
      if (!CYR.test(raw)) return;
      const v = DICT[norm(raw)];
      if (v != null) el.setAttribute(a, v); else missing.add(norm(raw));
    });
  }
  document.title = tr(document.title);
}
