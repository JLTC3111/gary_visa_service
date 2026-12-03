/* Runs before styles. Shared website/portal appearance preference; hosts own their styling. */
(() => {
  const root = document.documentElement;
  const read = key => { try { return localStorage.getItem(key); } catch { return null; } };
  const themeKey = 'gary-visa-theme';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const mobileEffects = document.querySelector('script[data-disable-mobile-effects]')
    ? matchMedia('(max-width: 760px)') : null;
  const normalize = value => value === 'light' || value === 'dark' ? value : 'automatic';
  function readTheme() {
    const stored = read(themeKey);
    if (stored === 'system') {
      try { localStorage.setItem(themeKey, 'automatic'); } catch {}
    }
    return normalize(stored);
  }
  let theme = readTheme();
  let motion = read('gary-visa-effects');
  let timer;
  if (!['on', 'off'].includes(motion)) motion = null;
  function apply() {
    clearTimeout(timer);
    const hour = new Date().getHours();
    const resolvedTheme = theme === 'automatic' ? (hour >= 6 && hour < 18 ? 'light' : 'dark') : theme;
    if (theme === 'automatic' && !document.hidden) timer = setTimeout(apply, 60000 - Date.now() % 60000);
    const effectsDisabled = mobileEffects?.matches ?? false;
    const effects = !effectsDisabled && (motion ? motion === 'on' : !reduce.matches && !navigator.connection?.saveData);
    const previous = window.garyVisaPreferences;
    if (previous?.theme === theme && previous.resolvedTheme === resolvedTheme && previous.effects === effects && previous.effectsDisabled === effectsDisabled && previous.effectsPreference === motion) return;
    root.dataset.visaTheme = resolvedTheme;
    root.dataset.visaThemePreference = theme;
    root.dataset.visaEffects = effects ? 'on' : 'off';
    root.style.colorScheme = resolvedTheme;
    window.garyVisaPreferences = { ready: true, theme, resolvedTheme, effects, effectsDisabled, effectsPreference: motion };
    document.dispatchEvent(new CustomEvent('gary:visual-preferences', { detail: window.garyVisaPreferences, bubbles: true }));
  }
  window.setGaryVisaTheme = value => {
    theme = normalize(value); try { localStorage.setItem(themeKey, theme); } catch {} apply();
  };
  window.setGaryVisaEffects = enabled => {
    if (mobileEffects?.matches) return;
    motion = enabled ? 'on' : 'off'; try { localStorage.setItem('gary-visa-effects', motion); } catch {} apply();
  };
  mobileEffects?.addEventListener('change', apply);
  reduce.addEventListener('change', apply);
  navigator.connection?.addEventListener('change', apply);
  addEventListener('storage', event => {
    if (event.key === themeKey || event.key === null) theme = readTheme();
    if (event.key === 'gary-visa-effects' || event.key === null) { const value = read('gary-visa-effects'); motion = ['on', 'off'].includes(value) ? value : null; }
    if (event.key === themeKey || event.key === 'gary-visa-effects' || event.key === null) apply();
  });
  addEventListener('focus', apply);
  addEventListener('pageshow', apply);
  document.addEventListener('visibilitychange', apply);
  apply();
})();
