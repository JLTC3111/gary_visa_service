const expandEasing = 'cubic-bezier(.22,.72,.25,1)';
const returnEasing = 'cubic-bezier(.38,0,.28,1)';

// The wrapper clips the photograph while the inner layer moves at a uniform scale.
// This matches object-fit: cover at the thumbnail, then reveals the whole image.
export function photoPose(photo, rect, viewport, crop) {
  const scale = (crop ? Math.max : Math.min)(rect.width / photo.width, rect.height / photo.height);
  const [fx, fy] = crop ? photo.focal.map(value => value / 100) : [.5, .5];
  const width = photo.width * scale, height = photo.height * scale;
  const left = rect.left + (rect.width - width) * fx;
  const top = rect.top + (rect.height - height) * fy;
  const clip = crop?.clip ?? {left, top, right: left + width, bottom: top + height};
  const insets = [clip.top - viewport.top, viewport.right - clip.right,
    viewport.bottom - clip.bottom, clip.left - viewport.left];
  return {
    transform: `translate(${left - viewport.left}px, ${top - viewport.top}px) scale(${scale})`,
    clipPath: `inset(${insets.map(value => `${Math.max(0, value)}px`).join(' ')} round ${crop?.radius ?? '0px'})`,
    bounds: {left, top, width, height}
  };
}

const ui = {
  en: {label: 'Office photo gallery', close: 'Close photo gallery', previous: 'Previous photo', next: 'Next photo', choose: 'Choose a photo'},
  vi: {label: 'Thư viện ảnh văn phòng', close: 'Đóng thư viện ảnh', previous: 'Ảnh trước', next: 'Ảnh tiếp theo', choose: 'Chọn ảnh'}
};

export function mountPhotoLightbox(dialog, {photos, measureThumbnail, findThumbnail, restoreFocus, onModalChange}) {
  const document = dialog.ownerDocument, browser = document.defaultView;
  const backdrop = dialog.querySelector('.visa-gallery-backdrop');
  const fit = dialog.querySelector('.visa-lightbox-fit');
  const counter = dialog.querySelector('.visa-lightbox-counter');
  const controls = [...dialog.querySelectorAll('[data-gallery-controls]')];
  const closeButton = dialog.querySelector('[data-gallery-close]');
  const desktopClose = browser.matchMedia?.('(min-width: 761px)');
  const previous = dialog.querySelector('[data-previous]');
  const next = dialog.querySelector('[data-next]');
  const filmstrip = dialog.querySelector('.visa-lightbox-filmstrip');
  const reduceMotion = browser.matchMedia?.('(prefers-reduced-motion: reduce)');
  const animations = new Set(), preloaded = new Map();
  let phase = 'closed', motion = 0, selected = 0, origin, lifted, active, outgoing, queued;
  let swipe, suppressClick = false;
  const language = () => document.documentElement.lang === 'vi' ? 'vi' : 'en';

  const filmButtons = photos.map((photo, index) => {
    const button = document.createElement('button'), image = document.createElement('img');
    button.type = 'button';
    button.style.setProperty('--photo-focal', photo.focal.map(value => `${value}%`).join(' '));
    image.alt = '';
    image.src = photo.thumbnail;
    button.append(image);
    button.addEventListener('click', () => select(index, Math.sign(index - selected)));
    filmstrip.append(button);
    return button;
  });
  previous.hidden = next.hidden = photos.length < 2;

  function updateLabels() {
    const lang = language(), copy = ui[lang];
    dialog.setAttribute('aria-label', copy.label);
    closeButton.setAttribute('aria-label', copy.close);
    previous.setAttribute('aria-label', copy.previous);
    next.setAttribute('aria-label', copy.next);
    filmstrip.setAttribute('aria-label', copy.choose);
    counter.textContent = `${selected + 1} / ${photos.length}`;
    filmButtons.forEach((button, index) => {
      button.setAttribute('aria-label', `${index + 1} / ${photos.length} · ${photos[index].alt[lang]}`);
      button.setAttribute('aria-current', String(index === selected));
    });
    if (active) active.picture.firstElementChild.alt = photos[selected].alt[lang];
  }

  function preload(index) {
    if (!preloaded.has(index)) {
      const image = new browser.Image();
      const entry = {image, loaded: false};
      image.decoding = 'async';
      image.src = photos[index].full;
      entry.ready = image.decode?.().then(() => { entry.loaded = true; }, () => {});
      preloaded.set(index, entry);
    }
    return preloaded.get(index);
  }

  function showFullPhoto(layer) {
    const entry = preload(layer.index);
    void entry.ready?.then(() => {
      if (active !== layer || phase !== 'open' || !entry.loaded) return;
      entry.image.alt = photos[layer.index].alt[language()];
      layer.picture.replaceChildren(entry.image);
    });
    for (const index of [(layer.index + 1) % photos.length, (layer.index + photos.length - 1) % photos.length]) {
      preload(index);
    }
  }

  function makeLayer(index) {
    const frame = document.createElement('div'), picture = document.createElement('div');
    const photo = photos[index];
    const ready = phase === 'open' && preloaded.get(index)?.loaded;
    const image = ready ? preloaded.get(index).image : new browser.Image();
    image.alt = photo.alt[language()];
    if (!ready) image.src = photo.thumbnail;
    frame.className = 'visa-lightbox-frame';
    picture.className = 'visa-lightbox-picture';
    picture.style.width = `${photo.width}px`;
    picture.style.height = `${photo.height}px`;
    picture.append(image);
    frame.append(picture);
    dialog.append(frame);
    return {index, frame, picture};
  }

  function animate(node, from, to, duration, easing, hold = 0) {
    Object.assign(node.style, to);
    if (!node.animate) return Promise.resolve();
    const frames = hold ? [from, {...from, offset: hold}, to] : [from, to];
    const animation = node.animate(frames, {duration, easing});
    animations.add(animation);
    return animation.finished.catch(() => {}).finally(() => animations.delete(animation));
  }

  function cancelMotion() {
    ++motion;
    for (const animation of animations) animation.cancel();
    animations.clear();
    return motion;
  }

  function lift(tile) {
    lifted?.removeAttribute('data-lifted');
    lifted = tile;
    lifted?.setAttribute('data-lifted', '');
  }

  function syncCloseButton() {
    closeButton.hidden = desktopClose?.matches === true;
  }

  function focusOpenControl() {
    if (!closeButton.hidden) { closeButton.focus({preventScroll: true}); return; }
    const fallback = dialog.querySelector('button:not([hidden])');
    (fallback || dialog).focus({preventScroll: true});
  }

  function fullPose(index) {
    return photoPose(photos[index], fit.getBoundingClientRect(), dialog.getBoundingClientRect());
  }

  function anchorControls(pose) {
    const {left, top, width, height} = pose.bounds;
    const view = dialog.getBoundingClientRect();
    dialog.style.setProperty('--lightbox-photo-left', `${left}px`);
    dialog.style.setProperty('--lightbox-photo-top', `${top}px`);
    dialog.style.setProperty('--lightbox-photo-width', `${width}px`);
    dialog.style.setProperty('--lightbox-photo-height', `${height}px`);
    dialog.style.setProperty('--lightbox-view-right', `${view.right}px`);
  }

  function thumbnailPose(index, thumbnail) {
    return photoPose(photos[index], thumbnail.rect, dialog.getBoundingClientRect(), thumbnail);
  }

  function place(layer, pose) {
    layer.frame.style.clipPath = pose.clipPath;
    layer.picture.style.transform = pose.transform;
  }

  function playQueuedSelection() {
    if (queued) {
      const [index, direction] = queued;
      queued = undefined;
      select(index, direction);
    }
  }

  function settleOpening() {
    phase = 'open';
    showFullPhoto(active);
    playQueuedSelection();
  }

  async function open(index, tile) {
    if (phase !== 'closed' || !dialog.showModal) return;
    phase = 'opening';
    const token = ++motion;
    origin = tile;
    selected = index;
    onModalChange(true);
    const thumbnail = measureThumbnail(tile);
    active = makeLayer(index);
    preload(index);
    updateLabels();
    backdrop.style.opacity = '0';
    controls.forEach(node => { node.style.opacity = '0'; });
    // The document's reserved scrollbar gutter must not shrink the top-layer dialog.
    dialog.style.width = `${browser.innerWidth}px`;
    syncCloseButton();
    dialog.showModal();
    focusOpenControl();
    lift(tile);
    const end = fullPose(index);
    anchorControls(end);
    const travels = thumbnail && !reduceMotion?.matches;
    const start = travels ? thumbnailPose(index, thumbnail) : end;
    const duration = travels ? 520 : 140;
    await Promise.all([
      animate(active.frame, {clipPath: start.clipPath, opacity: travels ? '1' : '0'}, {clipPath: end.clipPath, opacity: '1'}, duration, expandEasing),
      animate(active.picture, {transform: start.transform}, {transform: end.transform}, duration, expandEasing),
      animate(backdrop, {opacity: '0'}, {opacity: '1'}, duration, 'ease-out'),
      ...controls.map(node => animate(node, {opacity: '0'}, {opacity: '1'}, duration, 'linear', travels ? .68 : 0))
    ]);
    if (token === motion) settleOpening();
  }

  function finishClose(restore = true) {
    if (phase === 'closed') return;
    cancelMotion();
    phase = 'closed';
    queued = swipe = undefined;
    suppressClick = false;
    active?.frame.remove();
    outgoing?.frame.remove();
    active = outgoing = undefined;
    lift(null);
    if (dialog.open) dialog.close();
    if (restore) restoreFocus(origin);
    origin = null;
    onModalChange(false);
  }

  async function close() {
    if (phase === 'closed' || phase === 'closing') return;
    phase = 'closing';
    const style = node => browser.getComputedStyle(node);
    const {clipPath, opacity, transform} = style(active.frame);
    const pictureTransform = style(active.picture).transform;
    const backdropOpacity = style(backdrop).opacity;
    const controlStarts = controls.map(node => style(node).opacity);
    const outgoingOpacity = outgoing && style(outgoing.frame).opacity;
    const token = cancelMotion();
    const destination = findThumbnail(selected, origin);
    const thumbnail = !reduceMotion?.matches && measureThumbnail(destination);
    const end = thumbnail && thumbnailPose(selected, thumbnail);
    if (thumbnail) lift(destination);
    const duration = end ? 390 : reduceMotion?.matches ? 120 : 200;
    const fade = end ? '1' : '0';
    await Promise.all([
      animate(active.frame, {clipPath, opacity, transform}, {clipPath: end?.clipPath ?? clipPath, opacity: fade, transform: 'none'}, duration, returnEasing),
      animate(active.picture, {transform: pictureTransform}, {transform: end?.transform ?? pictureTransform}, duration, returnEasing),
      animate(backdrop, {opacity: backdropOpacity}, {opacity: '0'}, duration, 'ease-in'),
      ...(outgoing ? [animate(outgoing.frame, {opacity: outgoingOpacity}, {opacity: '0'}, 110, 'ease-out')] : []),
      ...controls.map((node, index) => animate(node, {opacity: controlStarts[index]}, {opacity: '0'}, end ? 155 : duration, 'ease-out'))
    ]);
    if (token === motion) finishClose();
  }

  function select(index, direction) {
    if (phase === 'opening' || (phase === 'open' && outgoing)) { queued = [index, direction]; return; }
    if (phase !== 'open' || index === selected) return;
    const token = cancelMotion();
    outgoing = active;
    outgoing.frame.setAttribute('aria-hidden', 'true');
    selected = index;
    active = makeLayer(index);
    const pose = fullPose(index);
    place(active, pose);
    anchorControls(pose);
    updateLabels();
    showFullPhoto(active);
    const duration = reduceMotion?.matches ? 115 : 240;
    const distance = reduceMotion?.matches ? 0 : 24 * direction;
    void Promise.all([
      animate(outgoing.frame, {opacity: '1'}, {opacity: '0'}, duration, 'ease-in'),
      animate(active.frame, {opacity: '0', transform: `translateX(${distance}px)`}, {opacity: '1', transform: 'none'}, duration, expandEasing)
    ]).then(() => {
      if (token !== motion) return;
      outgoing?.frame.remove();
      outgoing = undefined;
      playQueuedSelection();
    });
  }

  function step(direction) {
    const current = queued?.[0] ?? selected;
    select((current + photos.length + direction) % photos.length, direction);
  }

  function resize() {
    if (phase === 'closed') return;
    if (phase === 'closing') { finishClose(); return; }
    dialog.style.width = `${browser.innerWidth}px`;
    cancelMotion();
    outgoing?.frame.remove();
    outgoing = undefined;
    active.frame.style.opacity = backdrop.style.opacity = '1';
    active.frame.style.transform = 'none';
    controls.forEach(node => { node.style.opacity = '1'; });
    syncCloseButton();
    if (closeButton.hidden && document.activeElement === closeButton) focusOpenControl();
    const pose = fullPose(selected);
    place(active, pose);
    anchorControls(pose);
    settleOpening();
  }

  previous.addEventListener('click', () => step(-1));
  next.addEventListener('click', () => step(1));
  closeButton.addEventListener('click', close);
  dialog.addEventListener('cancel', event => { event.preventDefault(); void close(); });
  dialog.addEventListener('close', () => { if (!dialog.open) finishClose(); });
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); void close(); }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      step(event.key === 'ArrowLeft' ? -1 : 1);
    }
    if (event.key !== 'Tab') return;
    const buttons = [...dialog.querySelectorAll('button:not([hidden])')];
    const first = buttons[0], last = buttons.at(-1);
    if (event.shiftKey ? document.activeElement === first : document.activeElement === last) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  });
  dialog.addEventListener('pointerdown', event => {
    suppressClick = false;
    if (event.pointerType !== 'touch' || event.target.closest('button, .visa-lightbox-filmstrip')) return;
    swipe = {id: event.pointerId, x: event.clientX, y: event.clientY};
  });
  dialog.addEventListener('pointerup', event => {
    if (swipe?.id !== event.pointerId) return;
    const x = event.clientX - swipe.x, y = event.clientY - swipe.y;
    swipe = undefined;
    if (Math.abs(x) < 48 || Math.abs(x) < Math.abs(y) * 1.3) return;
    suppressClick = true;
    step(x < 0 ? 1 : -1);
  });
  dialog.addEventListener('pointercancel', () => { swipe = undefined; });
  dialog.addEventListener('click', event => {
    if (!active || suppressClick || event.target.closest('button, .visa-lightbox-filmstrip')) return;
    const {left, top, right, bottom} = active.picture.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) void close();
  });
  document.addEventListener('gary:language', updateLabels);
  browser.addEventListener('resize', resize);
  browser.visualViewport?.addEventListener('resize', resize);
  reduceMotion?.addEventListener('change', resize);
  browser.addEventListener('pagehide', () => finishClose(false));
  updateLabels();
  return {open};
}
