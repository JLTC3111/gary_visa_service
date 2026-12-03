// Closed geometry from Hugeicons Menu08Icon (MIT), https://hugeicons.com/icon/menu-08.
const closedStrokes = [[4, 5, 20, 5], [8, 19, 16, 19], [18, 12, 6, 12]];
const openStrokes = [[6, 6, 18, 18], [6, 18, 18, 6], [12, 12, 12, 12]];
const duration = 260;

function strokePath(index, amount) {
  const [x1, y1, x2, y2] = closedStrokes[index].map((start, coordinate) =>
    start + (openStrokes[index][coordinate] - start) * amount);
  return `M${x1} ${y1}L${x2} ${y2}`;
}

for (const icon of document.querySelectorAll('[data-menu08]')) {
  const button = icon.closest('button');
  const [outer, middle] = icon.querySelectorAll('path');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const readOpen = () => Number(button.getAttribute('aria-expanded') === 'true');
  let target = readOpen(), progress = target, frame = 0, lastTime;

  function paint() {
    const amount = progress * progress * (3 - 2 * progress);
    outer.setAttribute('d', strokePath(0, amount) + strokePath(1, amount));
    middle.setAttribute('d', strokePath(2, amount));
    middle.setAttribute('opacity', String(1 - amount));
  }

  function step(now) {
    const distance = Math.max(0, now - lastTime) / duration;
    progress = target > progress ? Math.min(target, progress + distance) : Math.max(target, progress - distance);
    lastTime = now;
    paint();
    frame = progress === target ? 0 : requestAnimationFrame(step);
  }

  function update() {
    target = readOpen();
    if (motion.matches) {
      cancelAnimationFrame(frame);
      frame = 0;
      progress = target;
      paint();
    } else if (!frame && progress !== target) {
      lastTime = performance.now();
      frame = requestAnimationFrame(step);
    }
  }

  paint();
  new MutationObserver(update).observe(button, { attributes: true, attributeFilter: ['aria-expanded'] });
  motion.addEventListener('change', update);
}
