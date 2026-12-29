// Иконки интерфейса. Сами рисунки — в index.html (<svg class="sprite">, символы i-имя),
// здесь только разметка для вставки: icon('bulb') → <svg class="ic"><use href="#i-bulb"/></svg>.
// Эмодзи остаются в системных уведомлениях (там картинку не нарисовать) и в игре (это её «рисунки»).

export const icon = (name, cls = '') =>
  `<svg class="ic${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="#i-${name}"/></svg>`;

// Эмодзи в начале строки → своя иконка. Нужно для строк, которые идут и в уведомления
// (с эмодзи), и в интерфейс (с иконкой): «✅ Всё работает», «🕯️ Света нет 0:12»…
const EMOJI = {
  '🏠': 'home', '📶': 'signal', '💡': 'bulb', '🕯': 'bulb-off', '🗓': 'calendar', '📅': 'history', '🎮': 'gamepad',
  '⚙': 'gear', '🌐': 'globe', '🌍': 'globe', '⬇': 'down', '⬆': 'up', '📊': 'chart', '🚀': 'gauge', '🩺': 'pulse',
  '🔋': 'battery', '👥': 'users', '📡': 'antenna', '📈': 'trend', '📉': 'trend-down', '🕐': 'clock', '⏰': 'clock',
  '📵': 'wifi-off', '🌙': 'moon', '📒': 'list', '⚡': 'bolt', '📥': 'file', '✏': 'pencil', '✅': 'check-circle',
  '📲': 'download', '💻': 'laptop', '📱': 'phone', '🎨': 'contrast', '🔔': 'bell', '💾': 'save', '📂': 'upload',
  '❓': 'help', '❔': 'help', '📍': 'pin', '🔄': 'refresh', '⚠': 'alert', '❌': 'x-circle', '🔤': 'server',
  '🧩': 'grid', '🐢': 'hourglass', '⏳': 'hourglass', '🔌': 'plug', '🎉': 'sparkle',
  '🟢': 'dot good', '🟡': 'dot warn', '🔴': 'dot bad',
};

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Текст для innerHTML: знакомый эмодзи в начале становится иконкой, остальное экранируется
export function iconText(s) {
  s = String(s ?? '');
  const cp = s.codePointAt(0);
  const first = cp == null ? '' : String.fromCodePoint(cp);
  const hit = EMOJI[first];
  if (!hit) return esc(s);
  const [name, cls] = hit.split(' ');
  return icon(name, cls) + esc(s.slice(first.length).replace(/^\uFE0F?\s*/, ''));
}

// Пустой список: иконка в кружке, заголовок и подсказка, что здесь появится
export const emptyState = (name, title, hint = '', cls = '') =>
  `<li class="empty rich${cls ? ' ' + cls : ''}">${icon(name)}<b>${title}</b>${hint ? `<small>${hint}</small>` : ''}</li>`;

// Заглушка, пока данные ещё грузятся: мягко мерцающая полоска вместо «—»
export const SKELETON = '<i class="sk" aria-label="…"></i>';
