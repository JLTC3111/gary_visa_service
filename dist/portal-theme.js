/* Every portal page shares the website appearance preference. */
const words = {
  en: {
    preferences: 'Site preferences',
    close: 'Close preferences',
    appearance: 'Appearance',
    language: 'Language',
    sharedApps: 'Shared Apps',
    help: 'Auto uses light from 6 AM to 6 PM local time.',
    light: 'Light',
    dark: 'Dark',
    automatic: 'Auto',
    staff: 'Staff Workspace',
    viewWebsite: 'View website',
    backWebsite: 'Back to website',
    agencyHome: 'Gary Agency home'
  },
  vi: {
    preferences: 'Tùy chọn website',
    close: 'Đóng tùy chọn',
    appearance: 'Giao diện',
    language: 'Ngôn ngữ',
    sharedApps: 'Ứng dụng chung',
    help: 'Tự động dùng giao diện sáng từ 6:00 đến 18:00 theo giờ địa phương.',
    light: 'Sáng',
    dark: 'Tối',
    automatic: 'Tự động',
    staff: 'Không gian nhân viên',
    viewWebsite: 'Xem trang web',
    backWebsite: 'Về trang web',
    agencyHome: 'Trang chủ Gary Agency'
  }
};
const instances = new WeakMap();
export function mountPortalTheme(doc = document) {
  if (instances.has(doc)) return instances.get(doc);
  const win = doc.defaultView, root = doc.documentElement;
  const control = doc.getElementById('portal-theme');
  const group = doc.querySelector('.portal-appearance');
  const trigger = doc.querySelector('[data-portal-preferences]');
  const panel = doc.getElementById('portal-preferences-panel');
  const closeButton = doc.querySelector('[data-portal-preferences-close]');
  const languageSlot = panel?.querySelector('.portal-preferences-language');
  const languageControls = languageSlot?.querySelector('.portal-preferences-language-controls');
  const appsLabel = languageSlot?.querySelector('[data-portal-apps-label]');
  const languageButton = doc.getElementById('portal-language');
  const languageSwitch = languageButton?.parentElement;
  const languageHome = languageSwitch?.parentElement;
  const languageNext = languageSwitch?.nextSibling;
  const mobile = win.matchMedia?.('(max-width: 900px)');
  const context = doc.getElementById('portal-context');
  const header = doc.querySelector('.portal-header');
  const headerActions = header?.querySelector('.portal-header-right');
  const sharedApps = headerActions?.querySelector(':scope > [data-gary-apps="header"]');
  const account = doc.getElementById('staff-account-menu');
  const accountNext = account?.nextElementSibling;
  const website = header?.querySelector('.portal-home');
  const wordmark = header?.querySelector('.wordmark');
  let selectedArea = root.dataset.visaPortal || (new URLSearchParams(win.location.search).get('area') === 'staff' ? 'staff' : 'customer');
  let open = false;
  const copy = () => words[root.lang === 'vi' ? 'vi' : 'en'];
  function placeLanguage(inPreferences) {
    if (!languageControls || !languageHome) return;
    const target = inPreferences ? languageControls : languageHome;
    if (languageSwitch.parentElement === target) return;
    const focused = doc.activeElement === languageButton;
    target.insertBefore(languageSwitch, inPreferences ? languageControls.firstChild : languageNext);
    languageSlot.hidden = !inPreferences;
    if (focused) (inPreferences && !open ? trigger : languageButton)?.focus({ preventScroll: true });
  }
  function closeSharedApps() {
    const menu = sharedApps?.querySelector('.gary-apps-menu[open]');
    if (!menu) return;
    menu.open = false;
    menu.querySelector('summary')?.setAttribute('aria-expanded', 'false');
  }
  function placeStaffControls(inPreferences) {
    if (!headerActions || !languageControls || !group) return;
    if (appsLabel) appsLabel.hidden = !inPreferences || !sharedApps;
    const appsTarget = inPreferences ? languageControls : headerActions;
    if (sharedApps && sharedApps.parentElement !== appsTarget) {
      const focused = sharedApps.contains(doc.activeElement);
      closeSharedApps();
      appsTarget.insertBefore(sharedApps, inPreferences ? null : group);
      if (focused) (inPreferences && !open ? trigger : sharedApps.querySelector('summary'))?.focus({ preventScroll: true });
    }
    const afterAccount = inPreferences ? group : accountNext;
    if (account && account.nextElementSibling !== afterAccount) {
      const focused = account.contains(doc.activeElement) ? doc.activeElement : null;
      headerActions.insertBefore(account, afterAccount ?? null);
      focused?.focus({ preventScroll: true });
    }
  }
  const layout = () => {
    const compact = mobile?.matches ?? win.innerWidth <= 900;
    placeLanguage(root.dataset.visaPortal === 'staff' && compact);
    placeStaffControls(doc.body.dataset.role === 'staff' && compact);
    const height = header?.getBoundingClientRect().height;
    if (height) root.style.setProperty('--visa-portal-header-height', `${Math.round(height)}px`);
  };
  const resize = win.ResizeObserver ? new win.ResizeObserver(layout) : null;
  if (header) resize?.observe(header);
  win.addEventListener('resize', layout);
  const setOpen = (next, restore = false) => {
    if (!panel || !trigger) return;
    open = next;
    if (!open && sharedApps?.parentElement === languageControls) closeSharedApps();
    panel.hidden = !open;
    panel.inert = !open;
    trigger.setAttribute('aria-expanded', String(open));
    if (open) {
      const mobileLanguage = languageSlot && !languageSlot.hidden && !languageButton?.disabled ? languageButton : null;
      (mobileLanguage || panel.querySelector('[role=radiogroup]') || control || closeButton)?.focus?.({ preventScroll: true });
    } else if (restore) trigger.focus({ preventScroll: true });
  };
  const onTrigger = () => setOpen(!open, true);
  const onClose = () => setOpen(false, true);
  const onPointer = event => { if (open && !event.target.closest('.portal-preferences')) setOpen(false); };
  const onFocus = event => { if (open && !event.target.closest?.('.portal-preferences')) setOpen(false); };
  const onKey = event => { if (open && event.key === 'Escape') { event.preventDefault(); setOpen(false, true); } };
  function render() {
    const role = doc.body.dataset.role;
    const staff = role ? role === 'staff' : selectedArea === 'staff';
    root.dataset.visaPortal = staff ? 'staff' : 'customer';
    const profile = role === 'customer' && doc.body.dataset.visaView === 'profile';
    const choosesTheme = staff || profile;
    root.toggleAttribute('data-visa-profile', profile);
    // One resolved preference drives the host and all current/future overlays.
    // Retain the former sidebar attribute as a compatibility alias, never a second preference.
    root.dataset.visaStaffTheme = win.garyVisaPreferences?.resolvedTheme || root.dataset.visaTheme || 'light';
    root.style.colorScheme = root.dataset.visaStaffTheme;
    // Customers choose their appearance on My profile; it then applies to every page.
    if (group) group.hidden = !choosesTheme;
    if (!choosesTheme) setOpen(false);
    const t = copy();
    if (context) {
      context.hidden = role !== 'staff';
      context.textContent = t.staff;
    }
    if (website) {
      const label = staff ? t.viewWebsite : t.backWebsite;
      website.setAttribute('aria-label', label);
      website.title = label;
      website.querySelector('.portal-home-label').textContent = label;
    }
    wordmark?.setAttribute('aria-label', t.agencyHome);
    if (trigger) {
      trigger.setAttribute('aria-label', t.preferences);
      trigger.title = t.preferences;
    }
    if (closeButton) closeButton.setAttribute('aria-label', t.close);
    const title = doc.getElementById('portal-preferences-title');
    if (title) title.textContent = t.preferences;
    const help = doc.querySelector('[data-portal-appearance-help]');
    if (help) help.textContent = t.help;
    const languageLabel = languageSlot?.querySelector('[data-portal-language-label]');
    if (languageLabel) languageLabel.textContent = t.language;
    if (appsLabel) appsLabel.textContent = t.sharedApps;
    if (control) {
      doc.querySelector('[data-portal-appearance-label]').textContent = t.appearance;
      control.setAttribute('aria-label', t.appearance);
      for (const option of control.options) option.textContent = t[option.value];
      control.value = win.garyVisaPreferences?.theme || 'automatic';
    }
    const meta = doc.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = root.dataset.visaStaffTheme === 'dark' ? '#0D1924' : '#173954';
    layout();
  }
  const change = () => { win.setGaryVisaTheme?.(control.value); };
  control?.addEventListener('change', change);
  doc.addEventListener('gary:visual-preferences', render);
  doc.addEventListener('gary:language', render);
  trigger?.addEventListener('click', onTrigger);
  closeButton?.addEventListener('click', onClose);
  doc.addEventListener('pointerdown', onPointer);
  doc.addEventListener('focusin', onFocus);
  doc.addEventListener('keydown', onKey);
  const observer = new win.MutationObserver(render);
  observer.observe(doc.body, { attributes: true, attributeFilter: ['data-role', 'data-visa-view'] });
  observer.observe(root, { attributes: true, attributeFilter: ['lang'] });
  const chooseArea = event => { const button = event.target.closest('[data-area]'); if (button) { selectedArea = button.dataset.area; render(); } };
  doc.addEventListener('click', chooseArea);
  if (panel) { panel.hidden = true; panel.inert = true; }
  render();
  const controller = {
    refresh: render,
    destroy() {
      observer.disconnect(); resize?.disconnect();
      win.removeEventListener('resize', layout);
      control?.removeEventListener('change', change);
      doc.removeEventListener('gary:visual-preferences', render);
      doc.removeEventListener('gary:language', render);
      doc.removeEventListener('click', chooseArea);
      trigger?.removeEventListener('click', onTrigger);
      closeButton?.removeEventListener('click', onClose);
      doc.removeEventListener('pointerdown', onPointer);
      doc.removeEventListener('focusin', onFocus);
      doc.removeEventListener('keydown', onKey);
      placeLanguage(false);
      placeStaffControls(false);
      instances.delete(doc);
    }
  };
  instances.set(doc, controller); return controller;
}
if (typeof document !== 'undefined') mountPortalTheme(document);
