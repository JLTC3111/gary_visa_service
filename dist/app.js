import {vi,ui,services} from './content.js';
import {homePath,homeSeo} from './home-seo.js';
import {applyServiceView,cmsCopyOverrides,renderServiceCms} from './cms-public.js';
import {bindHeaderHover} from './header-hover.js';
let cmsCopy={en:{},vi:{}};

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const english = {};
for (const node of $$('[data-i18n]')) {
  const clone=node.cloneNode(true);
  clone.querySelectorAll('br').forEach(br=>br.replaceWith('\n'));
  english[node.dataset.i18n] ??= node.dataset.i18nEn ?? clone.textContent.trim();
}
for(const kind of ['placeholder','aria','alt']) for(const node of $$(`[data-i18n-${kind}]`)){
  const key=node.getAttribute('data-i18n-'+kind);
  english[key]??=node.getAttribute('data-i18n-'+kind+'-en')??node.getAttribute(kind==='aria'?'aria-label':kind);
}
let language='en';
let selectedService=null;
let heroServiceEntries=null,selectedHeroEntry=null;
let currentFilter='all';
let messageText='';
let enquiryResult='',replyDrafts={};
const t=(key)=>cmsCopy[language]?.[key]??(language==='vi'?(vi[key]??ui.vi[key]??ui.en[key]??english[key]??key):(ui.en[key]??english[key]??key));

export function setLanguage(next){
  language=next==='vi'?'vi':'en';
  document.documentElement.lang=language;
  const seo=homeSeo(language);
  document.title=seo.title;
  document.querySelector('link[rel=canonical]')?.setAttribute('href',seo.url);
  document.querySelector('meta[property="og:url"]')?.setAttribute('content',seo.url);
  document.querySelector('meta[property="og:locale"]')?.setAttribute('content',seo.locale);
  document.querySelector('meta[property="og:title"]').content=document.title;
  document.querySelector('meta[name="description"]').content=t('metaDescription');
  document.querySelector('meta[property="og:description"]').content=t('metaDescription');
  $$('[data-i18n]').forEach(node=>{node.textContent=t(node.dataset.i18n)});
  for(const kind of ['placeholder','aria','alt']) for(const node of $$(`[data-i18n-${kind}]`)) node.setAttribute(kind==='aria'?'aria-label':kind,t(node.dataset[`i18n${kind[0].toUpperCase()+kind.slice(1)}`]));
$$('[data-lang]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.lang===language)));
  try{localStorage.setItem('gary-language',language)}catch{}
  const menu=$('#menu-toggle');
  if(menu.getAttribute('aria-expanded')==='true') menu.setAttribute('aria-label',t('closeMenu'));
  renderHeroChoices();
  if(selectedHeroEntry) renderServiceCms({doc:document,entries:heroServiceEntries,slug:selectedHeroEntry.slug,language});
  else if(selectedService&&services[selectedService]) renderService(selectedService);
  renderReplyChoice();
  if($('#enquiry-dialog').open) renderEnquiry();
  applyServiceView(document,language);
  if(currentFilter!=='all') updateFilterStatus();
  document.dispatchEvent(new CustomEvent('gary:language',{detail:{language}}));
}
function heroChoices(){return heroServiceEntries??Object.entries(services).map(([slug,service])=>({slug,title_en:t(service.title),title_vi:t(service.title),summary_en:t(service.intro),summary_vi:t(service.intro),data:{service_type:slug}}));}
function renderHeroChoices({refreshOptions=true}={}){
  const select=$('#hero-service');if(!select)return;
  const selected=select.value,choices=heroChoices();
  if(refreshOptions){
    select.replaceChildren(...choices.map(entry=>{const option=document.createElement('option');option.value=entry.slug;option.textContent=entry[`title_${language}`]||entry.title_en||entry.title_vi||entry.slug;return option}));
    if(choices.some(entry=>entry.slug===selected))select.value=selected;
  }
  const entry=choices.find(item=>item.slug===select.value),kind=entry?.data?.service_type||entry?.slug;
  select.disabled=!entry;$('#hero-review-service').disabled=!entry;
  if(heroServiceEntries&&entry)$('#hero-review-service').dataset.openCmsService=entry.slug;else delete $('#hero-review-service').dataset.openCmsService;
  $('#hero-service-title').textContent=entry?.[`title_${language}`]||entry?.title_en||entry?.title_vi||'';
  $('#hero-service-summary').textContent=entry?.[`summary_${language}`]||entry?.summary_en||entry?.summary_vi||(language==='vi'?vi.heroUnavailable:'No services are published yet. Contact the team for help.');
  $('.hero-panel-icon use').setAttribute('href',`#i-${services[kind]?.icon||'documents'}`);
}
document.addEventListener('gary:cms-ready',event=>{const entries=event.detail?.entries||[];cmsCopy=cmsCopyOverrides(entries);heroServiceEntries=entries.filter(entry=>entry.kind==='service');setLanguage(language)});
$('#hero-service').addEventListener('change',()=>renderHeroChoices({refreshOptions:false}));
function openHeroService(){
  if(!$('#hero-service-form').reportValidity())return;
  const key=$('#hero-service').value,entry=heroChoices().find(item=>item.slug===key);if(!entry)return;
  selectedService=key;selectedHeroEntry=heroServiceEntries?entry:null;
  if(selectedHeroEntry)renderServiceCms({doc:document,entries:heroServiceEntries,slug:key,language});else renderService(key);
  showDialog($('#service-dialog'));
}
$('#hero-review-service').addEventListener('click',openHeroService);
$('#hero-service-form').addEventListener('submit',event=>{event.preventDefault();$('#hero-review-service').click()});
$$('[data-lang]').forEach(button=>button.addEventListener('click',()=>{
  setLanguage(button.dataset.lang);
  const url=new URL(location.href);
  url.pathname=homePath(language);
  url.searchParams.delete('lang');
  history.replaceState(history.state,'',url.pathname+url.search+url.hash);
}));
let initialLanguage=location.pathname==='/vi'?'vi':new URL(location.href).searchParams.get('lang');
if(!initialLanguage) try{initialLanguage=localStorage.getItem('gary-language')}catch{}
setLanguage(initialLanguage);

const menu=$('#menu-toggle'),mobileNav=$('#mobile-nav');
function setMenuOpen(open){mobileNav.hidden=!open;mobileNav.inert=!open;menu.setAttribute('aria-expanded',String(open));menu.setAttribute('aria-label',t(open?'closeMenu':'openMenu'))}
function closeMenu(){setMenuOpen(false)}
menu.addEventListener('click',()=>setMenuOpen(mobileNav.hidden));
bindHeaderHover(menu,mobileNav,()=>setMenuOpen(true),closeMenu);
mobileNav.addEventListener('click',event=>{if(event.target.closest('a'))closeMenu()});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!mobileNav.hidden){closeMenu();menu.focus()}});
document.addEventListener('click',event=>{if(!mobileNav.hidden&&!event.target.closest('.header'))closeMenu()});

function updateFilterStatus(){const count=$$('.service-card:not([hidden])').length;$('#filter-status').textContent=`${count} ${t('results')}`}
$$('[data-filter]').forEach(button=>button.addEventListener('click',()=>{currentFilter=button.dataset.filter;$$('[data-filter]').forEach(item=>{const active=item===button;item.classList.toggle('active',active);item.setAttribute('aria-pressed',String(active))});applyServiceView(document,language);updateFilterStatus()}));
$('#services-toggle').addEventListener('click',event=>{const toggle=event.currentTarget,expanded=toggle.getAttribute('aria-expanded')!=='true',top=toggle.getBoundingClientRect().top;toggle.setAttribute('aria-expanded',String(expanded));applyServiceView(document,language);updateFilterStatus();const shift=toggle.getBoundingClientRect().top-top;if(!expanded&&shift)scrollBy({top:shift,behavior:'instant'})});

function showDialog(dialog){if(!dialog.open){dialog.showModal();document.body.classList.add('dialog-open')}}
function closeDialog(dialog){dialog.close();if(!document.querySelector('dialog[open]'))document.body.classList.remove('dialog-open')}
$$('dialog').forEach(dialog=>{dialog.addEventListener('close',()=>{if(dialog.id==='service-dialog'){selectedHeroEntry=null;selectedService=null}if(!document.querySelector('dialog[open]'))document.body.classList.remove('dialog-open')});dialog.addEventListener('click',event=>{if(event.target===dialog){const box=dialog.getBoundingClientRect();if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)closeDialog(dialog)}})});
document.addEventListener('click',event=>{const close=event.target.closest('[data-close-dialog]');if(close)closeDialog(document.getElementById(close.dataset.closeDialog));const open=event.target.closest('[data-open-service]');if(open&&services[open.dataset.openService]){selectedHeroEntry=null;selectedService=open.dataset.openService;renderService(selectedService);showDialog($('#service-dialog'))}});
function renderService(key){$('#cms-service-details')?.remove();const service=services[key];if(!service)return;$('#service-dialog-title').textContent=t(service.title);$('#service-dialog-intro').textContent=t(service.intro);$('#dialog-service-symbol').setAttribute('href',`#i-${service.icon}`);$('#service-dialog-includes').replaceChildren(...service.includes[language].map(item=>{const li=document.createElement('li');li.textContent=item;return li}))}
$('#service-enquire').addEventListener('click',()=>{const service=selectedHeroEntry?.data?.service_type||selectedService;closeDialog($('#service-dialog'));$('#enquiry-service').value=['visa','work','residence','documents'].includes(service)?service:'unsure';selectedHeroEntry=null;selectedService=null;$('#contact').scrollIntoView({behavior:globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});$('#enquiry-name').focus({preventScroll:true})});

// The contact field asks for what the chosen way to reply needs. The other value is kept in case the visitor changes their mind.
function renderReplyChoice(){
  const input=$('#enquiry-contact'),label=$('[for=enquiry-contact]'),kind=$('#enquiry-reply').value==='email'?'email':'tel';
  if(input.type!==kind){replyDrafts[input.type]=input.value;input.type=kind;input.value=replyDrafts[kind]??''}
  input.autocomplete=kind;input.placeholder=kind==='email'?'name@example.com':'+84 912 345 678';
  input.pattern=kind==='email'?'[^\\s@]+@[^\\s@]+\\.[^\\s@]+':'\\+?[0-9 \\(\\)\\.\\-]{8,20}';
  input.title=t(kind==='email'?'replyEmailHint':'replyPhoneHint');
  label.dataset.i18n=kind==='email'?'replyEmail':'replyPhone';label.textContent=t(label.dataset.i18n);
}
$('#enquiry-reply').addEventListener('change',renderReplyChoice);
function enquiry(){
  const form=new FormData($('#enquiry-form')),value=name=>String(form.get(name)??'').trim(),service=value('service');
  return {name:value('name'),contact:value('contact'),reply:$('#enquiry-reply').selectedOptions[0].textContent,email:value('reply')==='email'?value('contact'):'',service:services[service]?service:'',title:services[service]?t(services[service].title):t('unsure'),timing:$('#enquiry-timing').selectedOptions[0].textContent,details:value('message')};
}
function renderEnquiry(){
  const sent=enquiryResult==='sent',part=sent?'sent':'unsent';
  $('#enquiry-dialog-eyebrow').textContent=t(part+'Eyebrow');$('#enquiry-dialog-title').textContent=t(part+'Title');
  $('#enquiry-dialog-intro').textContent=t(sent?'sentIntro':enquiryResult+'Intro');
  $('#enquiry-sent').hidden=!sent;$('#enquiry-unsent').hidden=sent;$('#copy-status').textContent='';
  if(sent)return;
  const {name,contact,reply,title,timing,details}=enquiry();
  messageText=[t('enquiryGreeting'),'',`${t('enquiryName')} ${name}.`,`${t('enquiryReply')} ${reply}: ${contact}`,`${t('enquiryService')}: ${title}.`,`${t('enquiryTiming')}: ${timing}.`,...(details?['',details]:[]),'',t('enquiryThanks')].join('\n');
  $('#enquiry-preview').textContent=messageText;$('#enquiry-whatsapp').href='https://wa.me/84363327342?text='+encodeURIComponent(messageText);
}
// The message goes to the staff inbox through the live chat on this page. If that is not possible, the visitor can still copy it.
$('#enquiry-form').addEventListener('submit',async event=>{
  event.preventDefault();const form=event.currentTarget,button=form.querySelector('[type=submit]'),label=button.querySelector('[data-i18n]');
  if(button.disabled||!form.reportValidity())return;
  const say=key=>{label.dataset.i18n=key;label.textContent=t(key)};
  enquiryResult='failed';renderEnquiry();button.disabled=true;button.setAttribute('aria-busy','true');say('sendingEnquiry');
  const {name,email,service}=enquiry(),detail={name,email,service,message:messageText};
  try{document.dispatchEvent(new CustomEvent('gary:enquiry',{detail}));enquiryResult=await detail.answer||'failed'}catch{enquiryResult='failed'}
  button.disabled=false;button.removeAttribute('aria-busy');say('sendEnquiry');
  if(enquiryResult==='sent'){form.reset();replyDrafts={};renderReplyChoice()}
  renderEnquiry();showDialog($('#enquiry-dialog'));
});
$('#enquiry-open-chat').addEventListener('click',()=>{closeDialog($('#enquiry-dialog'));if($('#site-chat').hidden)$('#chat-launcher').click()});
$('#copy-enquiry').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(messageText);$('#copy-status').textContent=t('copied')}catch{$('#copy-status').textContent=t('copyFailed');const selection=globalThis.getSelection();const range=document.createRange();range.selectNodeContents($('#enquiry-preview'));selection?.removeAllRanges();selection?.addRange(range);$('#enquiry-preview').focus()}});
$('#copyright-year').textContent=String(new Date().getFullYear());
if('IntersectionObserver'in globalThis){const navLinks=$$('.desktop-nav a');const observer=new IntersectionObserver(entries=>{const active=entries.filter(item=>item.isIntersecting).sort((a,b)=>b.intersectionRatio-a.intersectionRatio)[0];if(active)navLinks.forEach(link=>link.classList.toggle('nav-active',link.hash===`#${active.target.id}`))},{rootMargin:'-15% 0px -45% 0px',threshold:[0,.1,.3]});$$('#services,#cms-articles,#contact').forEach(section=>observer.observe(section))}
