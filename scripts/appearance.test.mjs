import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import { createVisualEffectsController } from '../src/visuals/bootstrap.js';
import { mountSquishSwitches } from '../dist/squish-switch.js';
import { renderArticleDocument } from '../dist/cms-articles.js';
import { mountPublicAccountMenu } from '../dist/public-account-menu.js';
const init = await readFile(new URL('../dist/appearance-init.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');
const css = await readFile(new URL('../dist/public-design.css', import.meta.url), 'utf8');
const controls = await build({ entryPoints: ['dist/appearance.js'], bundle: true, write: false, format: 'iife', platform: 'browser' });
const app = await build({ entryPoints: ['dist/app.js'], bundle: true, write: false, format: 'iife', platform: 'browser' });
function environment({ dark = false, hour = 12, reduce = false, saveData = false, stored = {}, language = false, squish = false, mobile = false } = {}) {
  const dom = new JSDOM(html, { url: 'https://visa.garyhome.vn/', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, queries = new Map();
  w.matchMedia = query => {
    const matches = query === '(max-width: 760px)' ? mobile : query.includes('color-scheme') ? dark : reduce;
    if (!queries.has(query)) queries.set(query, { matches, listeners: [], addEventListener(_, fn) { this.listeners.push(fn); } });
    return queries.get(query);
  };
  w.HTMLElement.prototype.scrollIntoView = function () {};
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
  Object.defineProperty(w.navigator, 'connection', { value: { saveData, addEventListener() {} } });
  for (const [key, value] of Object.entries(stored)) w.localStorage.setItem(key, value);
  w.Date.prototype.getHours = () => hour;
  w.eval(init);
  const switches = squish ? mountSquishSwitches(w.document) : null;
  if (language) w.eval(app.outputFiles[0].text);
  w.eval(controls.outputFiles[0].text);
  const d = w.document;
  return { dom, w, d, queries, switches, trigger: d.getElementById('visa-preferences-trigger'), panel: d.getElementById('visa-preferences-panel') };
}
function status(h, value) { h.w.dispatchEvent(new h.w.CustomEvent('gary:visual-status', { detail: { status: value } })); }
function key(h, node, value, options = {}) { return node.dispatchEvent(new h.w.KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true, ...options })); }
function storedValues(h) { return Object.fromEntries(['gary-language', 'gary-visa-theme', 'gary-visa-effects'].map(name => [name, h.w.localStorage.getItem(name)])); }

test('mobile preferences put Language then Appearance below the heading and retain focus across resize', () => {
  const h = environment({ mobile: true, squish: true });
  try {
    const row = h.panel.querySelector('.preferences-language-row');
    const language = row.querySelector('[role=switch]');
    const appearance = h.panel.querySelector('[data-preferences-appearance]').parentElement;
    const effects = h.panel.querySelector('[data-preferences-switches]').parentElement;
    assert.deepEqual([...h.panel.children].slice(1), [row, appearance, effects]);
    assert.equal(effects.querySelector('legend').textContent, 'Visual effects');
    h.trigger.click();
    assert.equal(h.d.activeElement, language);

    const media = h.queries.get('(max-width: 760px)');
    media.matches = false;
    media.listeners.forEach(listener => listener());
    assert.deepEqual([...h.panel.children].slice(1), [effects, appearance]);
    assert.equal(effects.querySelector('legend').textContent, 'Language and visual effects');
    assert.equal(row.parentElement, effects);
    assert.equal(h.d.activeElement, language);
    assert.equal(h.panel.hidden, false);
  } finally { h.dom.window.close(); }
});

test('Squish Switch uses Visa’s existing preferences, localized accessible state and reduced motion', () => {
  const h = environment({ language: true, reduce: true, squish: true });
  try {
    const language = h.panel.querySelector('.preferences-language [role=switch]');
    const effects = h.panel.querySelector('[data-squish-mode=effects] [role=switch]');
    const group = language.closest('fieldset');
    const languageRow = group.querySelector('.preferences-language-row');
    assert.equal(group.previousElementSibling.className, 'preferences-heading');
    assert.ok(languageRow.contains(language));
    const controls = languageRow.querySelector('.preferences-switch-controls');
    assert.equal(controls.firstElementChild, language.parentElement);
    assert.equal(controls.lastElementChild, effects.parentElement);
    assert.equal(languageRow.querySelector('[data-preferences-visual]').textContent, 'Visual');
    assert.equal(languageRow.querySelector('[data-preferences-language]').nextElementSibling, languageRow.querySelector('[data-preferences-visual]'));
    assert.match(css, /@media\(max-width:760px\)\s*\{[\s\S]*?\.preferences-language-row \{ display:grid;/);
    assert.match(css, /\.preferences-language\[data-squish-ready\] > \.squish-switch \{ --ss-width:76px; \}/);
    assert.match(css, /\.preferences-switch-controls \{ display:flex;align-items:center;justify-content:space-between;flex-basis:100%;width:100%;gap:12px; \}/);
    assert.match(css, /\.preferences-language-row \{ display:grid;grid-template-columns:minmax\(0,1fr\) auto;align-items:baseline;/);
    assert.deepEqual([...group.querySelectorAll('[role=switch]')], [language, effects]);
    assert.equal(group.querySelector('legend').textContent, 'Language and visual effects');
    h.trigger.click();
    assert.equal(h.d.activeElement, language);
    assert.equal(language.getAttribute('aria-label'), 'Use Vietnamese');
    assert.equal(language.getAttribute('aria-checked'), 'false');
    assert.equal(h.panel.querySelector('[data-lang=en]').hidden, true);
    key(h, language, 'ArrowRight');
    assert.equal(h.d.documentElement.lang, 'vi');
    assert.equal(h.w.localStorage.getItem('gary-language'), 'vi');
    assert.equal(language.getAttribute('aria-label'), 'Dùng tiếng Việt');
    assert.equal(group.querySelector('legend').textContent, 'Ngôn ngữ và hiệu ứng');
    assert.equal(language.getAttribute('aria-checked'), 'true');
    assert.equal(language.style.getPropertyValue('--ss-position'), '1');
    assert.equal(language.style.getPropertyValue('--ss-squish'), '1');
    assert.equal(h.panel.hidden, false);

    h.d.querySelector('[data-open-preferences=effects]').click();
    assert.equal(h.d.activeElement, effects);
    assert.equal(effects.getAttribute('aria-label'), 'Hiệu ứng');
    assert.equal(effects.getAttribute('aria-checked'), 'false');
    effects.click();
    assert.equal(h.w.localStorage.getItem('gary-visa-effects'), 'on');
    assert.equal(effects.getAttribute('aria-checked'), 'true');
    h.w.setGaryVisaEffects(false);
    assert.equal(effects.getAttribute('aria-checked'), 'false');
    assert.equal(h.w.garyVisaPreferences.theme, 'automatic');
  } finally { h.switches.destroy(); h.dom.window.close(); }
});

test('Squish Switch stretches on drag, cancels on Escape and commits once on release', () => {
  const h = environment({ language: true, squish: true });
  try {
    h.trigger.click();
    const button = h.panel.querySelector('.preferences-language [role=switch]');
    const pointer = (type, clientX) => {
      const event = new h.w.MouseEvent(type, { bubbles: true, button: 0, clientX, detail: 1 });
      Object.defineProperty(event, 'pointerId', { value: 1 });
      button.dispatchEvent(event);
    };
    let frame;
    h.w.requestAnimationFrame = callback => { frame = callback; return 1; };
    h.w.cancelAnimationFrame = () => { frame = null; };
    pointer('pointerdown', 0);
    pointer('pointermove', 3);
    assert.equal(button.style.getPropertyValue('--ss-position'), '0');
    pointer('pointermove', 30);
    assert.ok(Number(button.style.getPropertyValue('--ss-squish')) > 1);
    assert.equal(button.getAttribute('aria-checked'), 'false');
    key(h, button, 'Escape');
    assert.equal(h.panel.hidden, false);
    assert.equal(h.d.documentElement.lang, 'en');
    assert.equal(button.hasAttribute('data-held'), false);
    assert.ok(frame, 'an interrupted drag springs back');

    const motion = h.queries.get('(prefers-reduced-motion: reduce)');
    motion.matches = true;
    motion.listeners.forEach(listener => listener());
    assert.equal(button.style.getPropertyValue('--ss-position'), '0');
    let changes = 0;
    h.d.addEventListener('gary:language', () => changes++);
    pointer('pointerdown', 0);
    pointer('pointermove', 30);
    assert.equal(button.style.getPropertyValue('--ss-squish'), '1');
    pointer('pointerup', 30);
    pointer('click', 30);
    assert.equal(changes, 1);
    assert.equal(button.getAttribute('aria-checked'), 'true');
    assert.equal(button.style.getPropertyValue('--ss-position'), '1');
    assert.equal(frame, null);
  } finally { h.switches.destroy(); h.dom.window.close(); }
});

test('the Visa news page serves localized article links and the three appearance choices', async () => {
  const shell = await readFile(new URL('../dist/articles.html', import.meta.url), 'utf8');
  const slug = 'work-permit-guide';
  const dom = new JSDOM(renderArticleDocument(shell, { language: 'vi', slug }), { url: `https://visa.garyhome.vn/vi/news/${slug}` });
  const d = dom.window.document, switches = mountSquishSwitches(d);
  try {
    const button = d.querySelector('#article-languages [role=switch]');
    const english = d.querySelector('[data-article-lang=en]');
    const routes = [];
    const appearance = d.getElementById('article-theme');
    assert.deepEqual([...appearance.options].map(option => [option.value, option.textContent]), [['automatic','Tự động'],['light','Sáng'],['dark','Tối']]);
    assert.equal(appearance.value, 'automatic');
    english.addEventListener('click', event => { event.preventDefault(); routes.push(event.currentTarget.pathname); });
    assert.equal(button.getAttribute('aria-checked'), 'true');
    button.click();
    assert.deepEqual(routes, [`/en/news/${slug}`]);
    assert.equal(d.documentElement.lang, 'vi', 'the destination determines the article locale');
  } finally { switches.destroy(); dom.window.close(); }
});

test('preferences resolve before public CSS; one header trigger owns the three settings', () => {
  assert.ok(html.indexOf('appearance-init.js') < html.indexOf('href="./styles.css"'));
  const h = environment({ reduce: true });
  try {
    assert.equal(h.w.garyVisaPreferences.effects, false);
    assert.equal(h.d.querySelector('#hero-title').textContent, 'Your next journey starts here.');
    assert.equal(h.d.querySelector('#visa-cinematic-hero select'), null);
    assert.equal(h.d.querySelector('#visa-cinematic-hero .hero-journey'), null);
    assert.ok(h.d.querySelector('#visa-service-discovery #hero-service'));
    assert.equal(h.d.querySelectorAll('.header [data-open-preferences]').length, 1);
    assert.equal(h.d.querySelector('.header .appearance-controls,.header .language-control,.header [data-effects-toggle]'), null);
    assert.ok(h.d.querySelector('.header [data-gary-apps="header"]'));
    assert.equal(h.panel.getAttribute('role'), 'dialog');
    assert.equal(h.panel.getAttribute('aria-modal'), 'false');
    assert.equal(h.trigger.getAttribute('aria-controls'), h.panel.id);
    const sections = h.panel.querySelectorAll('fieldset');
    assert.equal(sections.length, 2);
    assert.ok(sections[0].querySelector('[data-preferences-language]'));
    assert.ok(sections[0].querySelector('[data-preferences-effects]'));
    assert.ok(sections[1].querySelector('[data-preferences-appearance]'));
    assert.equal(h.panel.hidden, true);
  } finally { h.dom.window.close(); }
});

test('reduced motion and data saving default to no WebGL; explicit preference is respected', () => {
  for (const settings of [{ reduce: true }, { saveData: true }]) {
    const h = environment(settings);
    try {
      assert.equal(h.w.garyVisaPreferences.effects, false);
      assert.equal(h.d.querySelector('[data-effects-hint]').hidden, true);
      h.w.setGaryVisaEffects(true);
      assert.equal(h.w.garyVisaPreferences.effects, true);
      assert.equal(h.w.localStorage.getItem('gary-visa-effects'), 'on');
    } finally { h.dom.window.close(); }
  }
});

test('legacy System becomes Automatic, and changing appearance preserves visual effects', () => {
  const h = environment({ dark: true, hour: 22, stored: { 'gary-visa-effects': 'off', 'gary-visa-theme': 'system' } });
  try {
    assert.equal(h.w.localStorage.getItem('gary-visa-theme'), 'automatic');
    assert.equal(h.d.documentElement.dataset.visaTheme, 'dark');
    h.w.Date.prototype.getHours = () => 6;
    h.w.dispatchEvent(new h.w.Event('pageshow'));
    assert.equal(h.d.documentElement.dataset.visaTheme, 'light');
    h.d.querySelector('[data-theme-choice="dark"]').click();
    assert.equal(h.w.localStorage.getItem('gary-visa-theme'), 'dark');
    assert.equal(h.w.garyVisaPreferences.effects, false);
    assert.equal(h.d.querySelector('[data-theme-choice="dark"]').getAttribute('aria-pressed'), 'true');
    h.w.dispatchEvent(new h.w.Event('focus'));
    assert.equal(h.d.documentElement.dataset.visaTheme, 'dark', 'explicit appearance ignores clock updates');
  } finally { h.dom.window.close(); }
});

test('preferences open at the selected language; Escape and Close restore the opening control', () => {
  const h = environment();
  try {
    h.trigger.focus(); h.trigger.click();
    assert.equal(h.panel.hidden, false);
    assert.equal(h.trigger.getAttribute('aria-expanded'), 'true');
    assert.equal(h.d.activeElement, h.panel.querySelector('[data-lang="en"]'));
    assert.equal(key(h, h.d.activeElement, 'Escape'), false);
    assert.equal(h.panel.hidden, true);
    assert.equal(h.trigger.getAttribute('aria-expanded'), 'false');
    assert.equal(h.d.activeElement, h.trigger);
    h.trigger.click(); h.panel.querySelector('[data-close-preferences]').click();
    assert.equal(h.panel.hidden, true);
    assert.equal(h.d.activeElement, h.trigger);
  } finally { h.dom.window.close(); }
});

test('inside interactions keep preferences open; outside pointer and keyboard focus dismiss without stealing focus', () => {
  const h = environment();
  try {
    h.trigger.click();
    h.panel.querySelector('[data-theme-choice="dark"]').dispatchEvent(new h.w.Event('pointerdown', { bubbles: true }));
    assert.equal(h.panel.hidden, false);
    h.panel.querySelector('[data-effects-choice="off"]').focus();
    assert.equal(h.panel.hidden, false);
    h.panel.dispatchEvent(new h.w.FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
    assert.equal(h.panel.hidden, false, 'touch focus loss with no destination must not discard a pending tap');
    h.d.body.dispatchEvent(new h.w.Event('pointerdown', { bubbles: true }));
    assert.equal(h.panel.hidden, true);
    h.trigger.click();
    const outside = h.d.querySelector('.portal-link');
    key(h, h.d.activeElement, 'Tab'); outside.focus();
    assert.equal(h.panel.hidden, true);
    assert.equal(h.d.activeElement, outside, 'Tab dismissal must not send focus back to trigger');
  } finally { h.dom.window.close(); }
});

test('hero shortcut opens the effects group without toggling effects or duplicating a toggle', () => {
  const h = environment({ stored: { 'gary-visa-effects': 'off' } });
  try {
    let changes = 0;
    h.w.addEventListener('gary:visual-preferences', () => changes++);
    const shortcut = h.d.querySelector('[data-open-preferences="effects"]');
    assert.equal(h.d.querySelector('#visa-cinematic-hero [data-effects-toggle],#visa-cinematic-hero [data-effects-choice]'), null);
    shortcut.click();
    assert.equal(h.panel.hidden, false);
    assert.equal(h.d.activeElement, h.panel.querySelector('[data-effects-choice="off"]'));
    assert.equal(h.w.garyVisaPreferences.effects, false);
    assert.equal(changes, 0, 'opening preferences must not request a WebGL preference change');
    key(h, h.d.activeElement, 'Escape');
    assert.equal(h.d.activeElement, shortcut);
    assert.equal(changes, 0);
  } finally { h.dom.window.close(); }
});

test('opening preferences closes competing header navigation without changing selected settings', () => {
  const h = environment({ language: true });
  try {
    const shared = h.d.createElement('details'); shared.className = 'gary-apps-menu'; shared.open = true;
    h.d.querySelector('[data-gary-apps="header"]').append(shared);
    const menu = h.d.getElementById('menu-toggle'); menu.click();
    assert.equal(menu.getAttribute('aria-expanded'), 'true');
    h.trigger.click();
    assert.equal(shared.open, false);
    assert.equal(menu.getAttribute('aria-expanded'), 'false');
    assert.equal(h.d.getElementById('mobile-nav').hidden, true);
    assert.equal(h.panel.hidden, false);
  } finally { h.dom.window.close(); }
});

test('public header menus open on mouse entry and close after the pointer leaves both surfaces', async () => {
  const h = environment({ language: true }), {w, d} = h;
  try {
    const apps = await build({ entryPoints: ['dist/gary-apps.js'], bundle: true, write: false, format: 'iife', platform: 'browser' });
    w.eval(apps.outputFiles[0].text);
    mountPublicAccountMenu(d, {auth: {onAuthStateChange: callback => callback('INITIAL_SESSION', null)}});
    const outside = d.querySelector('.wordmark');
    const timers = new Map();
    let serial = 0;
    w.setTimeout = (callback, delay) => { const id = ++serial; timers.set(id, {callback, delay}); return id; };
    w.clearTimeout = id => timers.delete(id);
    const pointer = (node, type, relatedTarget, pointerType = 'mouse') => {
      node.dispatchEvent(Object.assign(new w.MouseEvent(type, {relatedTarget}), {pointerType}));
    };
    for (const selector of ['.gary-apps-menu--header summary', '#visa-preferences-trigger', '.visa-account-trigger', '#menu-toggle']) {
      const trigger = d.querySelector(selector);
      const panel = d.getElementById(trigger.getAttribute('aria-controls'));
      assert.ok(panel, selector);
      pointer(trigger, 'pointerenter', outside, 'touch');
      assert.equal(trigger.getAttribute('aria-expanded'), 'false', selector);
      pointer(trigger, 'pointerenter', outside);
      assert.equal(trigger.getAttribute('aria-expanded'), 'true', selector);
      assert.equal(d.activeElement, d.body, selector);
      pointer(trigger, 'pointerleave', outside);
      assert.equal(timers.size, 1, selector);
      pointer(panel, 'pointerenter', outside);
      assert.equal(timers.size, 0, selector);
      pointer(panel, 'pointerleave', trigger);
      assert.equal(timers.size, 0, selector);
      pointer(panel, 'pointerleave', outside);
      assert.equal(trigger.getAttribute('aria-expanded'), 'true', selector);
      assert.equal(timers.size, 1, selector);
      for (const {callback, delay} of timers.values()) { assert.ok(delay > 0); callback(); }
      timers.clear();
      assert.equal(trigger.getAttribute('aria-expanded'), 'false', selector);
      pointer(trigger, 'pointerenter', outside);
      key(h, outside, 'Escape');
      assert.equal(trigger.getAttribute('aria-expanded'), 'false', selector);
      assert.equal(d.activeElement, d.body, selector);
    }
  } finally { w.close(); }
});

test('all languages, appearance modes and effects combinations persist independently after reopening and reload', () => {
  for (const locale of ['en', 'vi']) for (const theme of ['light', 'dark', 'automatic']) for (const effects of ['on', 'off']) {
    const h = environment({ dark: true, language: true });
    let saved;
    try {
      h.trigger.click();
      h.panel.querySelector(`[data-lang="${locale}"]`).click();
      h.panel.querySelector(`[data-theme-choice="${theme}"]`).click();
      h.panel.querySelector(`[data-effects-choice="${effects}"]`).click();
      assert.equal(h.panel.hidden, false, 'choosing settings keeps the popover open');
      assert.equal(h.d.documentElement.lang, locale);
      assert.equal(h.d.documentElement.dataset.visaTheme, theme === 'automatic' ? 'light' : theme);
      assert.equal(h.w.garyVisaPreferences.effects, effects === 'on');
      assert.equal(h.panel.querySelector('[data-theme-choice][aria-pressed="true"]').dataset.themeChoice, theme);
      assert.equal(h.panel.querySelector('[data-effects-choice][aria-pressed="true"]').dataset.effectsChoice, effects);
      assert.equal(h.panel.querySelector('[data-preferences-appearance]').textContent, locale === 'vi' ? 'Giao diện' : 'Appearance');
      assert.equal(h.panel.querySelector('[data-preferences-visual]').textContent, locale === 'vi' ? 'Hiệu ứng' : 'Visual');
      assert.equal(h.trigger.getAttribute('aria-label'), locale === 'vi' ? 'Tùy chọn website' : 'Website preferences');
      saved = storedValues(h);
      assert.deepEqual(saved, { 'gary-language': locale, 'gary-visa-theme': theme, 'gary-visa-effects': effects });
      h.panel.querySelector('[data-close-preferences]').click(); h.trigger.click();
      assert.equal(h.panel.querySelector('[data-lang][aria-pressed="true"]').dataset.lang, locale);
      assert.equal(h.panel.querySelector('[data-theme-choice][aria-pressed="true"]').dataset.themeChoice, theme);
      assert.equal(h.panel.querySelector('[data-effects-choice][aria-pressed="true"]').dataset.effectsChoice, effects);
    } finally { h.dom.window.close(); }
    const reloaded = environment({ dark: true, language: true, stored: saved });
    try {
      assert.equal(reloaded.d.documentElement.lang, locale);
      assert.equal(reloaded.w.garyVisaPreferences.theme, theme);
      assert.equal(reloaded.w.garyVisaPreferences.effects, effects === 'on');
      assert.equal(reloaded.panel.hidden, true);
      assert.deepEqual(storedValues(reloaded), saved);
    } finally { reloaded.dom.window.close(); }
  }
});

test('empty acceleration guidance stays hidden for every highway state', () => {
  assert.match(html, /<p data-effects-hint hidden><\/p>/);
  assert.match(css, /html:not\(\[data-visa-effects=on\]\)\s+\.visa-public\s+\[data-effects-hint\]\s*\{\s*display:none/);
  const h = environment({ stored: { 'gary-visa-effects': 'off' } });
  try {
    const hint = h.d.querySelector('[data-effects-hint]');
    for (const value of ['idle', 'loading', 'active', 'paused', 'unavailable']) { status(h, value); assert.equal(hint.hidden, true); assert.equal(hint.textContent, ''); }
    h.d.querySelector('[data-effects-choice="on"]').click();
    assert.equal(hint.hidden, true, 'unavailable animation never displays acceleration guidance');
    for (const value of ['idle', 'loading', 'active', 'paused']) { status(h, value); assert.equal(hint.hidden, true); assert.equal(hint.textContent, ''); }
    h.d.querySelector('[data-effects-choice="off"]').click();
    assert.equal(hint.hidden, true, 'Off keeps empty guidance hidden');
    status(h, 'active'); assert.equal(hint.hidden, true, 'late readiness cannot show instructions after Off');
  } finally { h.dom.window.close(); }
});

test('unavailable WebGL exposes translated static status only while effects remain enabled', () => {
  const h = environment({ language: true });
  try {
    const fallback = h.d.querySelector('[data-effects-fallback]');
    status(h, 'unavailable');
    assert.equal(fallback.hidden, false);
    assert.equal(fallback.getAttribute('role'), 'status');
    h.d.querySelector('[data-lang="vi"]').click();
    assert.match(fallback.textContent, /Thiết bị này không hỗ trợ hoạt ảnh/);
    h.d.querySelector('[data-effects-choice="off"]').click();
    assert.equal(fallback.hidden, true);
    status(h, 'unavailable'); assert.equal(fallback.hidden, true);
  } finally { h.dom.window.close(); }
});


test('unified controls preserve the real lazy lifecycle: no disabled import, no theme remount, genuine Off teardown', async () => {
  const h = environment({ reduce: true, language: true });
  const calls = { loads: 0, mounts: 0, unmounts: 0 };
  let ready;
  const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
  const controller = createVisualEffectsController({
    window: h.w, document: h.d,
    loadMount: async () => {
      calls.loads++;
      return { mountHyperspeed(_host, _hero, options) {
        calls.mounts++; ready = options.onReady;
        return { setPaused() {}, unmount() { calls.unmounts++; } };
      } };
    }
  });
  try {
    h.trigger.click();
    h.d.querySelector('[data-theme-choice="dark"]').click();
    h.d.querySelector('[data-lang="vi"]').click();
    await settle();
    assert.deepEqual(calls, { loads: 0, mounts: 0, unmounts: 0 });
    h.d.querySelector('[data-effects-choice="on"]').click();
    await settle(); ready();
    assert.deepEqual(calls, { loads: 1, mounts: 1, unmounts: 0 });
    assert.equal(h.d.querySelector('[data-effects-hint]').hidden, true);
    h.d.querySelector('[data-theme-choice="light"]').click();
    h.d.querySelector('[data-lang="en"]').click();
    await settle();
    assert.deepEqual(calls, { loads: 1, mounts: 1, unmounts: 0 }, 'appearance and language reuse the active renderer');
    h.d.querySelector('[data-effects-choice="off"]').click();
    assert.deepEqual(calls, { loads: 1, mounts: 1, unmounts: 1 });
    assert.equal(h.d.querySelector('[data-effects-hint]').hidden, true);
    h.d.querySelector('[data-effects-choice="off"]').click();
    assert.equal(calls.unmounts, 1, 'reselecting Off is idempotent');
    h.d.querySelector('[data-effects-choice="on"]').click(); await settle();
    assert.deepEqual(calls, { loads: 1, mounts: 2, unmounts: 1 }, 'explicit re-enable reuses the loaded module');
  } finally { controller.destroy(); h.dom.window.close(); }
  assert.equal(calls.unmounts, 2);
});

test('theme Squish Switch keeps Light, Dark and Auto through clock changes', () => {
  const h = environment({ hour: 22, reduce: true, squish: true });
  try {
    const theme = h.panel.querySelector('[data-squish-mode="theme"] [role="radiogroup"]');
    const radios = [...theme.querySelectorAll('[role="radio"]')];
    assert.deepEqual(radios.map(radio => radio.textContent), ['Light', 'Dark', 'Auto']);
    assert.equal(radios.filter(radio => radio.getAttribute('aria-checked') === 'true').length, 1);
    assert.equal(theme.dataset.choice, 'automatic');
    assert.equal(theme.dataset.resolved, 'dark');
    assert.equal(theme.getAttribute('aria-label'), 'Appearance, Auto, currently dark');
    assert.equal(theme.style.getPropertyValue('--ss-position'), '1');
    assert.equal(theme.style.getPropertyValue('--ss-squish'), '1');
    assert.equal(h.panel.querySelector('[data-theme-choice="automatic"]').hidden, true);
    assert.equal(h.panel.querySelectorAll('[data-squish-mode="theme"] [role="radiogroup"]').length, 1);
    key(h, theme, 'ArrowLeft');
    assert.equal(h.w.localStorage.getItem('gary-visa-theme'), 'dark');
    assert.equal(theme.dataset.choice, 'dark');
    assert.equal(theme.style.getPropertyValue('--ss-position'), '0.5');
    assert.equal(h.panel.querySelector('[data-theme-choice="dark"]').getAttribute('aria-pressed'), 'true');
    h.w.Date.prototype.getHours = () => 12;
    h.w.dispatchEvent(new h.w.Event('pageshow'));
    assert.equal(h.d.documentElement.dataset.visaTheme, 'dark');
    assert.equal(theme.dataset.resolved, 'dark');
    key(h, theme, 'ArrowRight');
    assert.equal(h.w.garyVisaPreferences.theme, 'automatic');
    assert.equal(h.d.documentElement.dataset.visaTheme, 'light');
    assert.equal(theme.dataset.resolved, 'light');
    assert.equal(theme.dataset.choice, 'automatic');
    assert.equal(theme.getAttribute('aria-label'), 'Appearance, Auto, currently light');
    assert.equal(theme.style.getPropertyValue('--ss-position'), '1');
    h.d.documentElement.lang = 'vi';
    h.d.dispatchEvent(new h.w.Event('gary:language'));
    assert.equal(theme.getAttribute('aria-label'), 'Giao diện, Tự động, đang sáng');
    assert.equal(theme.querySelector('[role="radio"][aria-checked="true"]').textContent, 'Tự động');
    key(h, theme, 'Home');
    assert.equal(h.w.garyVisaPreferences.theme, 'light');
    assert.equal(h.d.documentElement.dataset.visaTheme, 'light');
    h.w.Date.prototype.getHours = () => 22;
    h.w.dispatchEvent(new h.w.Event('pageshow'));
    assert.equal(theme.dataset.choice, 'light', 'an explicit theme stays put when the clock changes');
    h.w.Date.prototype.getHours = () => 12;
    key(h, theme, 'End');
    assert.equal(h.w.localStorage.getItem('gary-visa-theme'), 'automatic');
    assert.equal(theme.dataset.resolved, 'light');
    h.w.Date.prototype.getHours = () => 18;
    h.w.dispatchEvent(new h.w.Event('pageshow'));
    assert.equal(theme.dataset.resolved, 'dark');
  } finally { h.switches.destroy(); h.dom.window.close(); }
});

test('theme Squish Switch squashes while dragged, cancels on Escape and snaps when motion is reduced', () => {
  const h = environment({ squish: true });
  try {
    h.trigger.click();
    const theme = h.panel.querySelector('[data-squish-mode="theme"] [role="radiogroup"]');
    assert.equal(h.panel.hidden, false);
    assert.equal(theme.style.getPropertyValue('--ss-position'), '1');
    const pointer = (type, clientX) => {
      const event = new h.w.MouseEvent(type, { bubbles: true, button: 0, clientX, detail: 1 });
      Object.defineProperty(event, 'pointerId', { value: 7 });
      theme.dispatchEvent(event);
    };
    let frame;
    h.w.requestAnimationFrame = callback => { frame = callback; return 1; };
    h.w.cancelAnimationFrame = () => { frame = null; };
    pointer('pointerdown', 200);
    pointer('pointermove', 197);
    assert.equal(theme.style.getPropertyValue('--ss-position'), '1');
    pointer('pointermove', 80);
    assert.ok(Number(theme.style.getPropertyValue('--ss-squish')) > 1);
    assert.equal(theme.dataset.choice, 'automatic');
    key(h, theme, 'Escape');
    assert.equal(h.panel.hidden, false);
    assert.equal(theme.dataset.choice, 'automatic');
    assert.equal(theme.hasAttribute('data-held'), false);
    assert.ok(frame, 'an interrupted drag springs back');
    const motion = h.queries.get('(prefers-reduced-motion: reduce)');
    motion.matches = true;
    motion.listeners.forEach(listener => listener());
    assert.equal(theme.style.getPropertyValue('--ss-position'), '1');
    assert.equal(theme.style.getPropertyValue('--ss-squish'), '1');
    pointer('pointerdown', 200);
    pointer('pointermove', 40);
    assert.equal(theme.style.getPropertyValue('--ss-squish'), '1');
    pointer('pointerup', 40);
    pointer('click', 40);
    assert.equal(h.w.localStorage.getItem('gary-visa-theme'), 'light');
    assert.equal(theme.dataset.choice, 'light');
    assert.equal(theme.style.getPropertyValue('--ss-position'), '0');
    assert.equal(frame, null);
  } finally { h.switches.destroy(); h.dom.window.close(); }
});

test('Squish Switch mirrors its glass, stretches further across two stops and restores the matte thumb', async () => {
  const h = environment({ squish: true });
  try {
    const theme = h.panel.querySelector('[data-squish-mode="theme"] [role="radiogroup"]');
    theme.querySelector('.squish-switch__track').getBoundingClientRect = () => ({ width: 248, height: 38 });
    let frame;
    h.w.requestAnimationFrame = callback => { frame = callback; return 1; };
    h.w.cancelAnimationFrame = () => { frame = null; };
    const measure = (key, side, destination) => {
      theme.dispatchEvent(new h.w.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      let elapsed = 0, peak = 1, recoil = 1;
      while (frame && elapsed < 480) {
        const tick = frame;
        frame = null;
        tick(elapsed);
        if (elapsed === 96) assert.equal(theme.dataset.glass, side);
        const scale = Number(theme.style.getPropertyValue('--ss-squish'));
        peak = Math.max(peak, scale);
        recoil = Math.min(recoil, scale);
        elapsed += 16;
      }
      assert.ok(elapsed - 16 >= 350 && elapsed - 16 <= 450);
      assert.ok(peak >= 1.2 && peak <= 1.35 && recoil < 1 && recoil >= .95);
      assert.equal(theme.dataset.glass, undefined);
      assert.equal(theme.style.getPropertyValue('--ss-squish'), '1');
      assert.equal(Number(theme.style.getPropertyValue('--ss-position')), destination);
      return peak;
    };
    const short = measure('ArrowLeft', 'left', .5);
    measure('End', 'right', 1);
    assert.ok(measure('Home', 'left', 0) > short);
  } finally { h.switches.destroy(); h.dom.window.close(); }
});
