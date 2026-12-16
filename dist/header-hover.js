export function bindHeaderHover(trigger, panel, open, close) {
  const doc = trigger.ownerDocument;
  const win = doc.defaultView;
  let closeTimer;
  function enter(event) {
    if (event.pointerType !== 'mouse') return;
    win.clearTimeout(closeTimer);
    if (event.currentTarget === trigger) open();
  }
  function leave(event) {
    if (event.pointerType !== 'mouse') return;
    if (trigger.contains(event.relatedTarget) || panel.contains(event.relatedTarget)) return;
    win.clearTimeout(closeTimer);
    // Give the pointer time to cross the space between the button and panel.
    closeTimer = win.setTimeout(() => {
      const focused = doc.activeElement;
      if (panel.contains(focused) && focused.matches(':focus-visible')) return;
      close();
    }, 220);
  }
  for (const surface of [trigger, panel]) {
    surface.addEventListener('pointerenter', enter);
    surface.addEventListener('pointerleave', leave);
  }
  doc.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !trigger.contains(event.target) && !panel.contains(event.target)) close();
  });
}
