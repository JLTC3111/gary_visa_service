import {photos} from './photos.js';
import {mountPhotoLightbox} from './lightbox.js';

const pixelsPerSecond = 15;
const copy = {
  en: {label: 'Office photo gallery', pause: 'Pause photo scrolling', resume: 'Resume photo scrolling'},
  vi: {label: 'Thư viện ảnh văn phòng', pause: 'Tạm dừng cuộn ảnh', resume: 'Tiếp tục cuộn ảnh'}
};

export function mountHeroGallery(gallery, dialog, images = photos) {
  if (!images.length) { gallery.hidden = true; return; }
  const document = gallery.ownerDocument, browser = document.defaultView;
  const hero = gallery.closest('#visa-cinematic-hero');
  const viewport = gallery.querySelector('.visa-gallery-viewport');
  const track = gallery.querySelector('.visa-gallery-track');
  const primary = gallery.querySelector('[data-gallery-photos]');
  const copies = gallery.querySelector('[data-gallery-copies]');
  const pause = gallery.querySelector('.visa-gallery-pause');
  const motionMedia = browser.matchMedia('(prefers-reduced-motion: no-preference)');
  const nativeMedia = browser.matchMedia('(max-width: 900px), (any-pointer: coarse)');
  const loopAnimation = () => track.getAnimations?.().find(item => item.animationName === 'visa-gallery-scroll');
  let userPaused = false, touching = false, cycle, nativeStart, resumeTimer;

  function makeTile(photo, index, duplicate = false) {
    const tile = document.createElement('button'), image = document.createElement('img');
    tile.type = 'button';
    tile.className = 'visa-gallery-thumb';
    tile.dataset.photoIndex = index;
    tile.setAttribute('aria-haspopup', 'dialog');
    tile.setAttribute('aria-controls', dialog.id);
    tile.style.setProperty('--photo-focal', photo.focal.map(value => `${value}%`).join(' '));
    if (duplicate) {
      tile.tabIndex = -1;
      tile.setAttribute('aria-hidden', 'true');
    }
    image.alt = '';
    image.src = photo.thumbnail;
    tile.append(image);
    return tile;
  }

  const thumbnails = images.map((photo, index) => makeTile(photo, index));
  const loopTiles = images.map((photo, index) => makeTile(photo, index, true));
  primary.append(...thumbnails);
  copies.append(...loopTiles);

  function updateLabels() {
    const language = document.documentElement.lang === 'vi' ? 'vi' : 'en';
    const text = copy[language];
    gallery.setAttribute('aria-label', text.label);
    if (pause) {
      pause.setAttribute('aria-label', userPaused ? text.resume : text.pause);
      pause.querySelector('use').setAttribute('href', userPaused ? '#i-play' : '#i-pause');
    }
    images.forEach((photo, index) => {
      thumbnails[index].setAttribute('aria-label', photo.alt[language]);
      loopTiles[index].setAttribute('aria-label', photo.alt[language]);
    });
  }

  function updateLoop() {
    const width = primary.getBoundingClientRect().width;
    const overflow = width > 0 && width + 8 > viewport.clientWidth + 1;
    const loop = overflow && motionMedia.matches && images.length > 1;
    const wasLooping = gallery.hasAttribute('data-loop');
    gallery.toggleAttribute('data-native-scroll', nativeMedia.matches);
    if (loop) {
      cycle = width + (parseFloat(browser.getComputedStyle(track).columnGap) || 0);
      track.style.setProperty('--gallery-cycle', `${cycle}px`);
      track.style.setProperty('--gallery-duration', `${cycle / pixelsPerSecond}s`);
    } else {
      browser.clearTimeout(resumeTimer);
      nativeStart = undefined;
      gallery.removeAttribute('data-browsing');
    }
    gallery.toggleAttribute('data-overflow', overflow);
    gallery.toggleAttribute('data-loop', loop);
    copies.hidden = !loop;
    if (pause) pause.hidden = !loop;
    if (loop && !wasLooping && viewport.scrollLeft > 0) {
      startNativeScroll();
      resumeLoop();
    }
  }

  function startNativeScroll() {
    const animation = loopAnimation();
    if (!animation || nativeStart) return;
    browser.clearTimeout(resumeTimer);
    // Use scrollLeft in place of the paused transform so touch scrolling stays native.
    const position = ((animation.currentTime ?? 0) / 1000 * pixelsPerSecond) % cycle + viewport.scrollLeft;
    gallery.setAttribute('data-browsing', '');
    viewport.scrollLeft = position;
    nativeStart = {position, scrollLeft: viewport.scrollLeft};
  }

  function resumeLoop() {
    if (!nativeStart || gallery.hasAttribute('data-locked') || touching) return;
    const animation = loopAnimation();
    const position = viewport.scrollLeft === nativeStart.scrollLeft ? nativeStart.position : viewport.scrollLeft;
    if (animation) animation.currentTime = (position % cycle) / pixelsPerSecond * 1000;
    viewport.scrollLeft = 0;
    nativeStart = undefined;
    gallery.removeAttribute('data-browsing');
  }

  function waitForScrollEnd() {
    if (!nativeStart || gallery.hasAttribute('data-locked') || touching) return;
    browser.clearTimeout(resumeTimer);
    resumeTimer = browser.setTimeout(resumeLoop, 160);
  }

  function measureThumbnail(tile) {
    if (!tile?.isConnected || (tile.parentElement === copies && copies.hidden)) return;
    const rect = tile.getBoundingClientRect(), bounds = viewport.getBoundingClientRect();
    const clip = {
      left: Math.max(0, rect.left, bounds.left),
      top: Math.max(0, rect.top, bounds.top),
      right: Math.min(document.documentElement.clientWidth, rect.right, bounds.right),
      bottom: Math.min(document.documentElement.clientHeight, rect.bottom, bounds.bottom)
    };
    const area = (clip.right - clip.left) * (clip.bottom - clip.top);
    if (clip.right <= clip.left || clip.bottom <= clip.top) return;
    return {rect, clip, area, radius: browser.getComputedStyle(tile).borderRadius};
  }

  function findThumbnail(index, preferred) {
    if (Number(preferred?.dataset.photoIndex) === index && measureThumbnail(preferred)) return preferred;
    const first = measureThumbnail(thumbnails[index]), second = measureThumbnail(loopTiles[index]);
    const visible = first && (!second || first.area >= second.area) ? [thumbnails[index], first] : [loopTiles[index], second];
    const [tile, measurement] = visible;
    if (measurement && measurement.area >= measurement.rect.width * measurement.rect.height * .2) return tile;
  }

  const lightbox = mountPhotoLightbox(dialog, {
    photos: images, measureThumbnail, findThumbnail,
    restoreFocus(tile) {
      const index = Number(tile?.dataset.photoIndex);
      const target = findThumbnail(index, tile) || thumbnails[index] || pause;
    if (!target) return;
      if (target.parentElement === copies) {
        target.removeAttribute('aria-hidden');
        target.addEventListener('blur', () => target.setAttribute('aria-hidden', 'true'), {once: true});
      }
      target.focus({preventScroll: true});
      if (target.parentElement === primary && !gallery.hasAttribute('data-loop') && !measureThumbnail(target)) {
        const rect = target.getBoundingClientRect(), bounds = viewport.getBoundingClientRect();
        viewport.scrollLeft += rect.left - bounds.left - 4;
      }
    },
    onModalChange(open) {
      gallery.toggleAttribute('data-locked', open);
      hero.toggleAttribute('data-gallery-lightbox-open', open);
      if (open) browser.clearTimeout(resumeTimer);
      else resumeLoop();
      browser.dispatchEvent(new browser.Event('gary:gallery-lightbox'));
    }
  });

  viewport.addEventListener('click', event => {
    const tile = event.target.closest('.visa-gallery-thumb');
    if (tile) void lightbox.open(Number(tile.dataset.photoIndex), tile);
  });
  viewport.addEventListener('focusin', event => {
    const tile = event.target.closest('.visa-gallery-thumb');
    if (!tile || tile.parentElement !== primary || gallery.hasAttribute('data-locked') || nativeStart || !gallery.hasAttribute('data-loop')) return;
    const rect = tile.getBoundingClientRect(), bounds = viewport.getBoundingClientRect();
    const visibleWidth = Math.min(rect.right, bounds.right) - Math.max(rect.left, bounds.left);
    if (visibleWidth >= 44) return;
    if (!tile.matches(':focus-visible')) return;
    const animation = loopAnimation();
    if (animation) animation.currentTime = (rect.left - primary.getBoundingClientRect().left) / pixelsPerSecond * 1000;
  });
  pause?.addEventListener('click', () => {
    userPaused = !userPaused;
    gallery.toggleAttribute('data-paused', userPaused);
    updateLabels();
  });
  gallery.addEventListener('pointermove', event => event.stopPropagation());
  viewport.addEventListener('mousedown', event => {
    if (event.target.closest('.visa-gallery-thumb')?.parentElement === copies) event.preventDefault();
  });
  viewport.addEventListener('touchstart', () => {
    touching = true;
    browser.clearTimeout(resumeTimer);
    startNativeScroll();
  }, {passive: true});
  function endTouch(event) {
    if (event.touches.length) return;
    touching = false;
    waitForScrollEnd();
  }
  browser.addEventListener('touchend', endTouch, {passive: true});
  browser.addEventListener('touchcancel', endTouch, {passive: true});
  viewport.addEventListener('scroll', waitForScrollEnd, {passive: true});
  viewport.addEventListener('wheel', event => {
    if (!nativeMedia.matches || Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
    startNativeScroll();
    waitForScrollEnd();
  }, {passive: true});
  motionMedia.addEventListener('change', updateLoop);
  nativeMedia.addEventListener('change', updateLoop);
  if (browser.ResizeObserver) {
    const observer = new browser.ResizeObserver(updateLoop);
    observer.observe(viewport);
    observer.observe(primary);
  } else {
    browser.addEventListener('resize', updateLoop);
  }
  if (browser.IntersectionObserver) {
    const observer = new browser.IntersectionObserver(([entry]) => gallery.toggleAttribute('data-offscreen', !entry.isIntersecting));
    observer.observe(gallery);
  }
  document.addEventListener('gary:language', updateLabels);
  updateLabels();
  updateLoop();
}

if (typeof document !== 'undefined') {
  const gallery = document.querySelector('[data-hero-gallery]');
  const dialog = document.getElementById('visa-photo-lightbox');
  if (gallery && dialog) mountHeroGallery(gallery, dialog);
}
