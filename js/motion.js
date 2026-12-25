// Плавность интерфейса: всё здесь срабатывает только в ответ на действие человека,
// поэтому в покое ничего не анимируется и не грузит процессор.

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- скользящая подложка у переключателей и в меню ----------
// Выбранная кнопка помечена классом .on; подложка плавно переезжает к ней.
function place(box) {
  const thumb = box._thumb;
  const on = box.querySelector(':scope > .on');
  if (!on || !box.offsetWidth) { thumb.style.opacity = '0'; box._placed = false; box._w = 0; return; }
  const key = on.offsetLeft + ',' + on.offsetTop + ',' + on.offsetWidth + ',' + on.offsetHeight;
  if (key === box._key) return;
  box._key = key;
  // первое появление (или после смены размеров) — без анимации, сразу на место
  const jump = !box._placed;
  if (jump) thumb.style.transition = 'none';
  thumb.style.transform = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`;
  thumb.style.width = on.offsetWidth + 'px';
  thumb.style.height = on.offsetHeight + 'px';
  thumb.style.opacity = '1';
  if (jump) {
    void thumb.offsetWidth; // применяем позицию до того, как вернуть анимацию
    thumb.style.transition = '';
    box._placed = true;
  }
}

function slider(box) {
  const thumb = document.createElement('i');
  thumb.className = 'thumb';
  thumb.setAttribute('aria-hidden', 'true');
  box.prepend(thumb);
  box._thumb = thumb;
  box.classList.add('has-thumb');
  // кнопку выбрали — двигаем подложку (наблюдаем только смену классов у кнопок)
  new MutationObserver(() => place(box)).observe(box, { subtree: true, attributes: true, attributeFilter: ['class'] });
  // размер поменялся: если переключатель только что появился (был скрыт) — ставим подложку сразу,
  // иначе плавно подстраиваем, не обрывая начатое движение
  new ResizeObserver(() => {
    const w = box.offsetWidth;
    if (!box._w) box._placed = false;
    box._w = w;
    box._key = '';
    place(box);
  }).observe(box);
  place(box);
}

// ---------- раскрытие карточек и «Показать все» ----------
// Новое содержимое мягко проявляется, а не выскакивает рывком.
export function opening(el) {
  if (reduced()) return;
  el.classList.remove('opening');
  void el.offsetWidth;
  el.classList.add('opening');
  clearTimeout(el._openT);
  el._openT = setTimeout(() => el.classList.remove('opening'), 350);
}

// ---------- плавная смена темы ----------
export function smoothly(fn) {
  if (!document.startViewTransition || reduced()) { fn(); return; }
  document.startViewTransition(fn);
}

export function init() {
  document.querySelectorAll('.seg, .tabs').forEach(slider);
  document.addEventListener('toggle', e => { if (e.target.open) opening(e.target); }, true);
}
