import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {mountPortalTheme} from '../dist/portal-theme.js';
import {mountLanguageSwitch,mountSquishSwitches} from '../dist/squish-switch.js';
import {mountPortalEditors} from '../dist/portal-editors.js';
import {mountStaffSidebar} from '../dist/staff-sidebar.js';
const html=await readFile(new URL('../dist/portal.html',import.meta.url),'utf8');
const init=await readFile(new URL('../dist/appearance-init.js',import.meta.url),'utf8');
const scope=await readFile(new URL('../dist/portal-theme-init.js',import.meta.url),'utf8');
const css=await readFile(new URL('../dist/portal-theme.css',import.meta.url),'utf8');
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function harness({theme='automatic',hour=12,lang='en',role='staff',width=1440,stored=true}={}){
 const dom=new JSDOM(html,{url:'https://visa.garyhome.vn/portal.html?area=staff',pretendToBeVisual:true,runScripts:'outside-only'}),w=dom.window,d=w.document;
 Object.defineProperty(w,'innerWidth',{value:width,writable:true});Object.defineProperty(w,'innerHeight',{value:960,writable:true});
 const queries=new Map();w.matchMedia=query=>{
  if(!queries.has(query)){
   const media=new w.EventTarget();
   if(query==='(max-width: 900px)')Object.defineProperty(media,'matches',{get:()=>w.innerWidth<=900});
   else media.matches=false;
   queries.set(query,media);
  }
  return queries.get(query);
 };
 if(stored)w.localStorage.setItem('gary-visa-theme',theme);
 w.Date.prototype.getHours=()=>hour;
 w.eval(init);w.eval(scope);d.documentElement.lang=lang;d.body.dataset.role=role;
 d.getElementById('workspace').hidden=false;for(const view of ['customers','inbox','cms','trash'])d.querySelector(`[data-view=${view}]`).hidden=false;
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 const controller=mountPortalTheme(d);return {dom,w,d,queries,controller,wake(next){hour=next;w.dispatchEvent(new w.Event('pageshow'));},close(){controller.destroy();dom.window.close();}};
}
function change(h,value){const c=h.d.getElementById('portal-theme');c.value=value;c.dispatchEvent(new h.w.Event('change',{bubbles:true}));}

test('the compact staff header moves the language and Shared Apps controls into Preferences and restores desktop order',()=>{
 const h=harness({width:320});try{
  const button=h.d.getElementById('portal-language'),panel=h.d.getElementById('portal-preferences-panel');
  const tools=h.d.querySelector('.portal-header-right'),trigger=h.d.getElementById('portal-preferences-trigger');
  const apps=h.d.querySelector('[data-gary-apps="header"]'),account=h.d.getElementById('staff-account-menu');
  const menu=h.d.getElementById('visa-mobile-nav-trigger');
  const locales=[];
  const update=mountLanguageSwitch(button,'en',locale=>{
   locales.push(locale);
   update(locale);
   h.d.documentElement.lang=locale;
   h.d.dispatchEvent(new h.w.Event('gary:language'));
  });
  assert.equal(button.closest('.portal-preferences-panel'),panel);
  const languageRow=panel.querySelector('.portal-preferences-language');
  const appsLabel=languageRow.querySelector('[data-portal-apps-label]');
  assert.deepEqual([...languageRow.querySelector('.portal-preferences-language-controls').children],[button.parentElement,apps]);
  assert.deepEqual([...tools.children].filter(node=>[account,trigger.parentElement,menu].includes(node)),[account,trigger.parentElement,menu]);
  assert.equal(tools.lastElementChild,menu);
  assert.equal(appsLabel.hidden,false);
  assert.equal(appsLabel.textContent,'Shared Apps');
  assert.equal(h.d.querySelector('.visa-mobile-nav-drawer [data-gary-apps]'),null);
  assert.equal(panel.querySelector('.portal-preferences-heading').nextElementSibling,languageRow);
  assert.equal(languageRow.nextElementSibling.tagName,'FIELDSET');
  assert.equal(button.parentElement.parentElement.hidden,false);
  assert.equal(panel.hidden,true);
  trigger.click();assert.equal(h.d.activeElement,button);button.click();
  assert.deepEqual(locales,['vi']);
  assert.equal(panel.querySelector('[data-portal-language-label]').textContent,'Ngôn ngữ');
  assert.equal(appsLabel.textContent,'Ứng dụng chung');
  assert.equal(button.getAttribute('aria-checked'),'true');
  assert.equal(panel.hidden,false);
  h.w.innerWidth=901;h.w.dispatchEvent(new h.w.Event('resize'));
  assert.equal(button.parentElement.parentElement,tools);
  assert.equal(apps.parentElement,tools);
  assert.equal(apps.nextElementSibling,trigger.parentElement);
  assert.equal(account.previousElementSibling,button.parentElement);
  assert.equal(panel.querySelector('.portal-preferences-language').hidden,true);
  assert.equal(appsLabel.hidden,true);
  assert.equal(h.d.activeElement,button);
  h.w.innerWidth=900;h.w.dispatchEvent(new h.w.Event('resize'));
  assert.equal(button.closest('.portal-preferences-panel'),panel);
  assert.equal(apps.closest('.portal-preferences-panel'),panel);
  assert.equal(h.d.activeElement,trigger);
  assert.equal(h.d.querySelectorAll('#portal-language').length,1);
  trigger.click();button.click();
  assert.deepEqual(locales,['vi','en']);
  assert.match(css,/grid-template-columns:minmax\(0,1fr\) auto/);
  assert.doesNotMatch(css,/@media\(max-width:40rem\)/);
 }finally{h.close();}
});

test('staff bootstrap resolves the website preference before styles and portal host has an accessible localized control',()=>{
 assert.ok(html.indexOf('appearance-init.js')<html.indexOf('rel="stylesheet"'));assert.ok(html.indexOf('portal-theme-init.js')<html.indexOf('rel="stylesheet"'));
 for(const lang of ['en','vi'])for(const theme of ['light','dark','automatic'])for(const hour of [12,22]){
  const h=harness({theme,hour,lang});try{
   const expected=theme==='automatic'?(hour===22?'dark':'light'):theme;
   assert.equal(h.d.documentElement.dataset.visaTheme,expected);assert.equal(h.d.documentElement.dataset.visaStaffTheme,expected);assert.equal(h.d.documentElement.dataset.visaPortal,'staff');assert.equal(h.d.documentElement.style.colorScheme,expected);
   assert.equal(h.d.getElementById('portal-theme').value,theme);assert.equal(h.d.querySelector('.portal-appearance').hidden,false);
   assert.equal(h.d.getElementById('portal-context').textContent,lang==='vi'?'Không gian nhân viên':'Staff Workspace');
   assert.equal(h.d.querySelector('.portal-home').getAttribute('aria-label'),lang==='vi'?'Xem trang web':'View website');
   assert.equal(h.d.querySelector('[data-portal-appearance-label]').textContent,lang==='vi'?'Giao diện':'Appearance');
   assert.equal(h.d.querySelector('[data-portal-preferences]').getAttribute('aria-label'),lang==='vi'?'Tùy chọn website':'Site preferences');
  }finally{h.close();}
 }
});

test('Automatic, clock updates, cross-tab changes and reload share one persisted preference',()=>{
 const h=harness({hour:22,stored:false});let saved;try{
  assert.equal(h.w.garyVisaPreferences.theme,'automatic');
  assert.equal(h.d.documentElement.dataset.visaTheme,'dark');
  h.wake(6);assert.equal(h.d.documentElement.dataset.visaTheme,'light');
  change(h,'dark');assert.equal(h.w.localStorage.getItem('gary-visa-theme'),'dark');assert.equal(h.d.documentElement.dataset.visaTheme,'dark');
  h.wake(12);assert.equal(h.d.documentElement.dataset.visaTheme,'dark','explicit preference wins over the clock');
  h.w.localStorage.setItem('gary-visa-theme','light');h.w.dispatchEvent(new h.w.StorageEvent('storage',{key:'gary-visa-theme'}));assert.equal(h.d.documentElement.dataset.visaStaffTheme,'light');assert.equal(h.d.getElementById('portal-theme').value,'light');
  change(h,'automatic');h.wake(18);assert.equal(h.d.documentElement.dataset.visaStaffTheme,'dark');saved=h.w.localStorage.getItem('gary-visa-theme');
 }finally{h.close();}
 const reload=harness({theme:saved,hour:22});try{assert.equal(reload.d.getElementById('portal-theme').value,'automatic');assert.equal(reload.d.documentElement.dataset.visaTheme,'dark');}finally{reload.close();}
});

test('every staff route and expanded/collapsed/mobile navigation share theme without replacing content, editors, errors or selected files',async()=>{
 for(const width of [1440,390]){
  const h=harness({width});try{
   const sidebar=mountStaffSidebar(h.d),editors=mountPortalEditors(h.d),dialog=h.d.getElementById('request-dialog'),form=h.d.getElementById('request-form'),title=h.d.getElementById('request-subject'),file=h.d.getElementById('document-file');
   const selected=new h.w.File(['demo'],'document.pdf',{type:'application/pdf'});Object.defineProperty(file,'files',{value:[selected]});title.value='Unsaved case title';h.d.getElementById('request-notice').textContent='Existing validation message';dialog.showModal();dialog.querySelector('[data-gw-toggle]').click();const style=dialog.getAttribute('style');
   for(const route of ['applications','customers','inbox','cms','trash','profile'])for(const theme of ['light','dark','automatic']){
    h.d.querySelectorAll('.workspace-content>section').forEach(section=>section.hidden=section.id!==route+'-view');const node=h.d.getElementById(route+'-view');change(h,theme);
    assert.equal(h.d.getElementById(route+'-view'),node);assert.equal(h.d.getElementById('request-form'),form);assert.equal(title.value,'Unsaved case title');assert.equal(file.files[0],selected);assert.equal(h.d.getElementById('request-notice').textContent,'Existing validation message');assert.equal(dialog.getAttribute('style'),style);assert.equal(dialog.open,true);
   }
   if(width<=900){dialog.close();h.d.getElementById('visa-mobile-nav-trigger').click();assert.equal(h.d.getElementById('visa-mobile-nav').open,true);}
   else h.d.querySelector('[data-visa-sidebar-toggle]').click();
   change(h,'dark');assert.equal(h.d.getElementById('request-form'),form);assert.equal(title.value,'Unsaved case title');
   h.d.documentElement.lang='vi';await settle();assert.equal(h.d.getElementById('portal-theme').selectedOptions[0].textContent,'Tối');
   editors.destroy();sidebar.destroy();
  }finally{h.close();}
 }
});

test('customers follow the chosen theme without the staff presentation or access; blocked storage is safe',async()=>{
 const h=harness({theme:'dark',role:'customer',width:390});try{
  assert.equal(h.d.documentElement.dataset.visaPortal,'customer');assert.equal(h.d.querySelector('.portal-appearance').hidden,true);assert.equal(h.d.documentElement.style.colorScheme,'dark');
  assert.equal(h.d.querySelector('.portal-home-label').textContent,'Back to website');
  assert.ok(h.d.getElementById('portal-language').closest('.portal-header-right > [data-squish-key]'));
  h.d.body.dataset.role='staff';await settle();assert.equal(h.d.documentElement.dataset.visaPortal,'staff');assert.equal(h.d.documentElement.style.colorScheme,'dark');assert.equal(h.d.body.dataset.role,'staff','theme never assigns a role');
  const denied={getItem(){throw Error('denied');},setItem(){throw Error('denied');}};Object.defineProperty(h.w,'localStorage',{value:denied});change(h,'light');assert.equal(h.d.documentElement.dataset.visaTheme,'light');
 }finally{h.close();}
});

test('a signed-in customer profile can use Light, Dark and Auto while keeping its photo controls',async()=>{
 const h=harness({theme:'dark',role:'customer'});try{
  const input=h.d.getElementById('profile-avatar-file');
  h.d.body.dataset.visaView='profile';await settle();
  assert.equal(h.d.documentElement.dataset.visaPortal,'customer');
  assert.equal(h.d.documentElement.hasAttribute('data-visa-profile'),true);
  assert.equal(h.d.querySelector('.portal-appearance').hidden,false);
  assert.equal(h.d.documentElement.style.colorScheme,'dark');
  change(h,'light');assert.equal(h.d.documentElement.style.colorScheme,'light');
  change(h,'automatic');assert.equal(h.d.getElementById('portal-theme').value,'automatic');
  assert.equal(h.d.getElementById('profile-avatar-file'),input);
  change(h,'dark');
  h.d.body.dataset.visaView='applications';await settle();
  assert.equal(h.d.documentElement.style.colorScheme,'dark','the choice applies to every customer page');
  assert.equal(h.d.documentElement.hasAttribute('data-visa-profile'),false);
  assert.equal(h.d.querySelector('.portal-appearance').hidden,true);
 }finally{h.close()}
});

function luminance(c){const rgb=[1,3,5].map(i=>parseInt(c.slice(i,i+2),16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;}
function contrast(a,b){return(Math.max(luminance(a),luminance(b))+.05)/(Math.min(luminance(a),luminance(b))+.05);}
test('semantic palette gives AA text/status contrast and visible form borders across staff surfaces',async()=>{
 const palette=Object.fromEntries([...css.matchAll(/--vp-([\w-]+):(#[a-f\d]{6});/gi)].map(m=>[m[1],m[2]]));
 assert.equal(palette.page,'#0D1924');assert.equal(palette.surface,'#142838');assert.equal(palette.raised,'#1E3545');assert.equal(palette.text,'#F4F2ED');assert.equal(palette.accent,'#83CCD1');
 for(const background of ['page','surface','raised','soft','hover','control'])for(const foreground of ['text','muted','accent'])assert.ok(contrast(palette[foreground],palette[background])>=4.5,`${foreground}/${background}`);
 for(const state of ['success','warning','danger','info'])assert.ok(contrast(palette[state],palette[state+'-soft'])>=4.5,state);
 assert.ok(contrast(palette['on-brand'],palette.button)>=4.5);assert.ok(contrast(palette.line,palette.control)>=3);assert.ok(contrast(palette.focus,palette.surface)>=3);
 for(const name of ['portal.css','portal-editors.css','workspace-tools.css','chat.css','controls.css','cms-foundation/styles.css']){
  const source=await readFile(new URL('../dist/'+name,import.meta.url),'utf8');assert.match(source,/var\(--vp-/);assert.doesNotMatch(source,/data-visa-theme=dark/,'components consume tokens instead of deciding themes');
 }
 const sidebar=await readFile(new URL('../dist/staff-sidebar.css',import.meta.url),'utf8');assert.match(sidebar,/--visa-nav-bg:var\(--vp-surface/);assert.doesNotMatch(sidebar,/prefers-color-scheme/);assert.match(css,/scrollbar-color:var\(--vp-scrollbar/);assert.match(css,/\.gary-apps-menu/);assert.match(css,/dialog::backdrop/);
});

test('the dark palette covers customers, and the light portal keeps every colour defined and its small text readable',async()=>{
 assert.match(css,/^html\[data-visa-portal\]\[data-visa-theme=dark\]\{/m);
 const portal=await readFile(new URL('../dist/portal.css',import.meta.url),'utf8');
 const muted=portal.match(/\.portal-body\{--muted:var\(--vp-muted,(#[\da-f]{6})\)/i)[1];
 for(const ground of ['#ffffff','#f5f7f5','#f0f5e9'])assert.ok(contrast(muted,ground)>=4.5,ground);
 for(const name of ['portal.css','workspace-tools.css','chat.css','controls.css']){
  const source=(await readFile(new URL('../dist/'+name,import.meta.url),'utf8')).replace(/\/\*[\s\S]*?\*\//g,'');
  assert.deepEqual(source.match(/var\(--vp-[\w-]+\)/g)??[],[],`${name}: shared colours need a light value`);
  for(const [,selector,rule] of source.matchAll(/([^{};]+)\{([^{}]*)\}/g)){
   // Icons, disabled controls, the typing dots and the logo dot are not reading text.
   if(/\.icon$|disabled|:before$|site-chat-brand>span$/.test(selector.trim()))continue;
   for(const [,color] of rule.matchAll(/(?<![\w-])color:\s*var\(--vp-muted,\s*(#[\da-f]{6})\)/gi))assert.ok(contrast(color,'#ffffff')>=4.5,`${name} ${selector.trim()} ${color}`);
  }
 }
});

test('hold to publish keeps a readable label and a distinct progress fill in both themes',async()=>{
 const css=await readFile(new URL('../dist/action-buttons.css',import.meta.url),'utf8');
 const [light,dark]=[...css.matchAll(/--action-publish-tint: [^}]+/g)].map(([block])=>
  Object.fromEntries([...block.matchAll(/--action-publish-([a-z-]+): (#[0-9a-f]+);/g)].map(([,name,color])=>[name,color.length===4?color.replace(/[0-9a-f]/g,'$&$&'):color])));
 for(const [name,colors,surface] of [['light',light,'#ffffff'],['dark',dark,'#142838']]){
  for(const tint of ['tint','tint-hover']){
   assert.ok(contrast(colors.ink,colors[tint])>=7,`${name} label on ${tint}`);
   assert.ok(contrast(colors.progress,colors[tint])>=4.5,`${name} progress against ${tint}`);
  }
  assert.ok(contrast(colors['progress-ink'],colors.progress)>=7,`${name} label on progress`);
  assert.ok(contrast(colors.border,surface)>=3,`${name} outline against the dialog`);
 }
});
test('portal theme Squish Switch follows the shared preference and clock changes', () => {
  const h = harness({theme: 'system', hour: 22});
  const switches = mountSquishSwitches(h.d);
  try {
    h.d.querySelector('[data-portal-preferences]').click();
    const theme = h.d.querySelector('[data-squish-key="visa-portal-theme"] [role=radiogroup]');
    const select = h.d.getElementById('portal-theme');
    assert.equal(h.d.getElementById('portal-preferences-panel').hidden, false);
    assert.equal(select.getAttribute('aria-hidden'), 'true');
    assert.equal(h.d.querySelectorAll('[data-squish-key="visa-portal-theme"] [role=radiogroup]').length, 1);
    assert.equal(theme.dataset.choice, 'automatic');
    assert.equal(theme.dataset.resolved, 'dark');
    assert.equal(theme.style.getPropertyValue('--ss-position'), '1');
    theme.dispatchEvent(new h.w.KeyboardEvent('keydown', {key: 'Home', bubbles: true, cancelable: true}));
    assert.equal(select.value, 'light');
    assert.equal(h.w.localStorage.getItem('gary-visa-theme'), 'light');
    assert.equal(h.d.documentElement.dataset.visaTheme, 'light');
    h.wake(12);
    assert.equal(theme.dataset.choice, 'light');
    change(h, 'automatic');
    assert.equal(theme.dataset.choice, 'automatic');
    assert.equal(theme.dataset.resolved, 'light');
    assert.equal(theme.getAttribute('aria-label'), 'Appearance, Auto, currently light');
    h.d.documentElement.lang = 'vi';
    h.d.dispatchEvent(new h.w.Event('gary:language'));
    assert.equal(theme.querySelector('[role=radio][aria-checked=true]').textContent, 'Tự động');
    theme.dispatchEvent(new h.w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true}));
    assert.equal(h.d.getElementById('portal-preferences-panel').hidden,true);
    assert.equal(h.d.activeElement,h.d.querySelector('[data-portal-preferences]'));
  } finally { switches.destroy(); h.close(); }
});

test('password recovery controls explicitly use the portal palette and suppress native button appearance',()=>{
 const nativeReset=css.match(/\.auth-box button\s*\{([^}]+)\}/)?.[1];
 assert.match(nativeReset,/appearance:none/);
 const primary=css.match(/\.portal-body \.auth-box #auth-submit\s*\{([^}]+)\}/)?.[1];
 assert.match(primary,/background:var\(--vp-button,var\(--ink\)\)/);
 assert.match(primary,/color:var\(--vp-on-brand,var\(--white\)\)/);
 assert.match(primary,/border-color:var\(--vp-button,var\(--ink\)\)/);
 assert.match(css,/\.auth-box \.portal-area-switch\[hidden\]\s*\{\s*display:none/);
 assert.match(css,/\.auth-box button:is\(\.inline-button,\.text-link,\.password-toggle\)\s*\{[^}]*background:transparent;[^}]*border:0/);
});

test('password reveal buttons are separate from the input credential area',()=>{
 assert.match(css,/\.auth-box \.password-input\s*\{[^}]*display:grid;[^}]*grid-template-columns:minmax\(0,1fr\) auto/);
 assert.match(css,/\.auth-box \.password-input>\.password-toggle\s*\{[^}]*position:static;[^}]*min-height:44px/);
 assert.match(css,/\.auth-box \.password-input>input::-ms-reveal\s*\{\s*display:none/);
});
