import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import {initFormControls} from '../dist/form-controls.js';
import {mountHeroGallery} from '../dist/hero-gallery/gallery.js';
import {photoPose} from '../dist/hero-gallery/lightbox.js';

async function publicPage(){
 const html=await readFile(new URL('../dist/index.html',import.meta.url),'utf8');
 const dom=new JSDOM(html,{url:'https://visa.garyhome.vn/',runScripts:'outside-only',pretendToBeVisual:true}),w=dom.window;
 w.matchMedia=()=>({matches:false,addEventListener(){}});
 w.HTMLElement.prototype.scrollIntoView=function(){};
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
 w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'))};
 const errors=[];w.addEventListener('error',event=>errors.push(event.error||event.message));
 const bundle=await build({entryPoints:['dist/app.js'],bundle:true,write:false,format:'iife',platform:'browser'});
 w.eval(bundle.outputFiles[0].text);return {dom,w,d:w.document,errors};
}

test('hovered filters and links keep their theme colours; text buttons and the chat status stay readable',async()=>{
 const [base,design,chat]=await Promise.all(['styles.css','public-design.css','chat.css'].map(name=>readFile(new URL('../dist/'+name,import.meta.url),'utf8')));
 assert.match(design,/\.visa-public \.filter\.active,\.visa-public \.filter\.active:hover \{[^}]*background:var\(--visa-accent\)[^}]*color:var\(--visa-bg\)/);
 assert.doesNotMatch(base,/\.button-tertiary:hover\{[^}]*color:/);
 assert.match(base,/:where\(button\)\.text-link\{[^}]*border:0;background:transparent/);
 assert.match(chat,/:where\(\.site-chat\) \.inline-button\{[^}]*border:0;background:transparent/);
 assert.match(design,/\.visa-public \.chat-live-availability \{ color:var\(--visa-muted\); \}/);
});

test('chat and portal text, phone fields and the skip link stay readable, and one service picker is left',async()=>{
 const [base,design,chat,portal,tools]=await Promise.all(['styles.css','public-design.css','chat.css','portal.css','workspace-tools.css'].map(name=>readFile(new URL('../dist/'+name,import.meta.url),'utf8')));
 assert.deepEqual([...chat.matchAll(/font-size:([\d.]+)px/g)].map(match=>+match[1]).filter(size=>size<11),[],'nothing in the chat is smaller than 11px');
 for(const selector of ['.document-reminder','.document-row small','.upload-form>p','.staff-status-form>p','.auth-eyebrow','.request-dialog>.eyebrow'])for(const match of portal.matchAll(new RegExp(`${selector.replace(/[.>]/g,'\\$&')}[^{}]*\\{[^}]*font-size:([\\d.]+)px`,'g')))assert.ok(+match[1]>=11,`${selector}: ${match[1]}px`);
 // iPhones zoom the page in on fields under 16px. These sizes must come after the general ones, which weigh the same.
 for(const [css,general,phone]of [[portal,'.profile-panel input,.profile-panel select,.request-dialog','.profile-panel input,.profile-panel select,.compose-form>textarea{font-size:16px}'],[tools,'.chat-queue-filters input,.chat-queue-filters select,.chat-thread-tools select{font-size:14px','.chat-queue-filters input,.chat-queue-filters select,.chat-thread-tools select{font-size:16px}']])assert.ok(css.includes(general)&&css.lastIndexOf(phone)>css.lastIndexOf(general),phone);
 assert.match(design,/\.visa-public \.skip-link \{ background:var\(--visa-text\);color:var\(--visa-bg\); \}/);
 assert.doesNotMatch(base,/html\[lang=vi\] \.service-category\{font-size/,'Vietnamese service labels are as large as the English ones');
 assert.doesNotMatch(base+design,/finder/);
});

test('Visa service discovery sits below the cinematic hero and keeps details and enquiry journey',async()=>{
 const h=await publicPage();try{
  const {d,w}=h,hero=d.querySelector('.visa-service-discovery'),select=d.querySelector('#hero-service');
  assert.equal(hero.querySelector('img'),null,'Decorative hero photography no longer displaces service discovery');
  assert.equal(hero.querySelector('.hero-ticket'),null);
  assert.equal(hero.querySelectorAll('.hero-journey li').length,3);
  assert.equal(select.options.length,4);assert.ok(d.querySelector('label[for="hero-service"]'));
  const workOption=select.options[1];
  select.value='work';select.dispatchEvent(new w.Event('change',{bubbles:true}));
  assert.equal(select.selectedOptions[0],workOption,'choosing a service keeps the existing select options');
  assert.equal(d.querySelector('#hero-service-title').textContent,'Work permits');
  d.querySelector('#hero-service-form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  assert.equal(d.querySelector('#service-dialog').open,true);
  assert.equal(d.querySelector('#service-dialog-title').textContent,'Work permits');
  d.querySelector('#service-enquire').click();assert.equal(d.querySelector('#enquiry-service').value,'work');
  assert.equal(d.activeElement.id,'enquiry-name');
  assert.equal(d.querySelector('#hero-customer-portal').href,'https://visa.garyhome.vn/portal.html');
  assert.equal(d.querySelector('.hero-home-link').href,'https://garyhome.vn/');
 }finally{h.dom.window.close();assert.deepEqual(h.errors,[])}
});

test('Visa service selector preserves the chosen service through English/Vietnamese changes',async()=>{
 const h=await publicPage();try{
  const {d,w}=h,select=d.querySelector('#hero-service');select.value='residence';select.dispatchEvent(new w.Event('change',{bubbles:true}));
  d.querySelector('[data-lang="vi"]').click();
  assert.equal(d.documentElement.lang,'vi');assert.equal(select.value,'residence');
  assert.match(d.querySelector('meta[name="description"]').content,/Hỗ trợ visa/);assert.equal(d.querySelector('meta[property="og:description"]').content,d.querySelector('meta[name="description"]').content);
  assert.equal(d.querySelector('#hero-service-title').textContent,'Thẻ tạm trú');
  assert.match(d.querySelector('#hero-selector-title').textContent,/Bạn cần hỗ trợ/);
  assert.match(d.querySelector('.hero-journey').textContent,/Bắt đầu hồ sơ của bạn/);
  d.querySelector('#hero-service-form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  assert.equal(d.querySelector('#service-dialog-title').textContent,'Thẻ tạm trú');
  d.querySelector('[data-lang="en"]').click();assert.equal(select.value,'residence');
  assert.equal(d.querySelector('#service-dialog-title').textContent,'Residence cards');
 }finally{h.dom.window.close();assert.deepEqual(h.errors,[])}
});

test('Visa hero follows published CMS services, handles new types safely and never invents unavailable services',async()=>{
 const h=await publicPage();try{
  const {d,w}=h,service={id:'cms-service',kind:'service',slug:'employer-support',title_en:'Employer support <script>',title_vi:'Hỗ trợ doanh nghiệp',summary_en:'Published employer document support.',summary_vi:'Hỗ trợ hồ sơ doanh nghiệp đã được đăng.',body_en:'Current service details.',body_vi:'Chi tiết dịch vụ hiện tại.',data:{service_type:'work',includes_en:['Company document review'],includes_vi:['Xem xét hồ sơ doanh nghiệp']}};
  d.dispatchEvent(new w.CustomEvent('gary:cms-ready',{detail:{entries:[service]}}));
  const select=d.querySelector('#hero-service');assert.equal(select.options.length,1);assert.equal(select.value,service.slug);
  assert.equal(d.querySelector('#hero-service-title').textContent,service.title_en);
  assert.equal(d.querySelector('#hero-service-title script'),null);
  d.querySelector('#hero-service-form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
  assert.equal(d.querySelector('#service-dialog-title').textContent,service.title_en);
  d.querySelector('#service-enquire').click();assert.equal(d.querySelector('#enquiry-service').value,'work');
  d.dispatchEvent(new w.CustomEvent('gary:cms-ready',{detail:{entries:[]}}));
  assert.equal(select.options.length,0);assert.equal(select.disabled,true);assert.equal(d.querySelector('#hero-review-service').disabled,true);
  assert.match(d.querySelector('#hero-service-summary').textContent,/No services are published/);
  d.querySelector('[data-lang="vi"]').click();assert.match(d.querySelector('#hero-service-summary').textContent,/Chưa có dịch vụ/);
 }finally{h.dom.window.close();assert.deepEqual(h.errors,[])}
});

test('hero selection stays synchronized with the existing CMS detail and enquiry controller',async()=>{
 const h=await publicPage();try{
  const {d,w}=h,{renderPublicCms,renderServiceCms}=await import('../dist/cms-public.js');
  const {renderLatestArticles}=await import('../dist/cms-articles.js');
  const service=(slug,en,vi,type)=>({id:slug,kind:'service',slug,title_en:en,title_vi:vi,summary_en:'Current published service support.',summary_vi:'Hỗ trợ dịch vụ đã được đăng.',body_en:'Service information.',body_vi:'Thông tin dịch vụ.',data:{service_type:type,includes_en:['Document review'],includes_vi:['Xem xét hồ sơ']}});
  const entries=[service('visa','Visa services','Dịch vụ visa','visa'),service('employer-support','Employer support','Hỗ trợ doanh nghiệp','work'),{id:'hero',kind:'landing',slug:'hero',title_en:'Visa and residence.',title_vi:'Visa và lưu trú.',summary_en:'Review your service options.',summary_vi:'Tìm hiểu các dịch vụ phù hợp.',data:{slot:'hero'}}];
  w.__cms={
   db:{},loadHomepageCms:async()=>({content:entries,news:{entries:[],state:'ready'}}),
   renderPublicCms,renderServiceCms,renderLatestArticles
  };
  const source=(await readFile(new URL('../dist/cms-public-bootstrap.js',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'');
  await w.eval(`(async()=>{const {db,loadHomepageCms,renderPublicCms,renderServiceCms,renderLatestArticles}=window.__cms;${source}})()`);
  d.querySelector('[data-open-cms-service="visa"]').click();d.querySelector('[data-close-dialog="service-dialog"]').click();
  d.querySelector('#hero-service').value='employer-support';d.querySelector('#hero-service').dispatchEvent(new w.Event('change',{bubbles:true}));
  d.querySelector('#hero-review-service').click();assert.equal(d.querySelector('#service-dialog-title').textContent,'Employer support');
  d.querySelector('[data-lang="vi"]').click();assert.equal(d.querySelector('#service-dialog-title').textContent,'Hỗ trợ doanh nghiệp');
  d.querySelector('#service-enquire').click();assert.equal(d.querySelector('#enquiry-service').value,'work');
 }finally{h.dom.window.close();assert.deepEqual(h.errors,[])}
});
test('services show the four newest published cards and the toggle expands and collapses every service',async()=>{
 const h=await publicPage();try{
  const {d,w}=h,{renderPublicCms,renderServiceCms}=await import('../dist/cms-public.js');
  const {renderLatestArticles}=await import('../dist/cms-articles.js');
  const service=(slug,day,category)=>({id:slug,kind:'service',slug,title_en:slug,title_vi:slug,summary_en:'Published service.',summary_vi:'Dịch vụ đã đăng.',published_at:`2026-12-0${day}T00:00:00Z`,data:{category,service_type:'documents'}});
  const entries=[service('one',1,'travel'),service('two',2,'documents'),service('three',3,'settle'),service('four',4,'documents'),service('five',5,'documents'),service('six',6,'documents')];
  w.__cms={db:{},loadHomepageCms:async()=>({content:entries,news:{entries:[],state:'ready'}}),renderPublicCms,renderServiceCms,renderLatestArticles};
  const source=(await readFile(new URL('../dist/cms-public-bootstrap.js',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'');
  await w.eval(`(async()=>{const {db,loadHomepageCms,renderPublicCms,renderServiceCms,renderLatestArticles}=window.__cms;${source}})()`);
  await new Promise(resolve=>setImmediate(resolve));
  const visible=()=>[...d.querySelectorAll('.service-card:not([hidden])')].map(card=>card.dataset.service);
  const more=d.querySelector('#services-more'),toggle=d.querySelector('#services-toggle');
  assert.deepEqual(visible(),['six','five','four','three']);
  assert.equal(more.hidden,false);assert.equal(toggle.textContent,'View all 6 services');
  toggle.click();
  assert.equal(toggle.getAttribute('aria-expanded'),'true');
  assert.deepEqual(visible(),['six','five','four','three','two','one']);
  assert.equal(toggle.textContent,'Show fewer services');
  assert.equal(d.querySelector('#filter-status').textContent,'6 services shown');
  d.querySelector('[data-lang="vi"]').click();
  assert.equal(toggle.textContent,'Thu gọn danh sách dịch vụ');
  assert.deepEqual(visible(),['six','five','four','three','two','one'],'a language change keeps the expanded list');
  d.querySelector('[data-filter="documents"]').click();
  assert.deepEqual(visible(),['six','five','four','two']);assert.equal(more.hidden,true);
  d.querySelector('[data-filter="all"]').click();toggle.click();
  assert.deepEqual(visible(),['six','five','four','three']);
  assert.equal(toggle.textContent,'Xem tất cả 6 dịch vụ');
 }finally{h.dom.window.close();assert.deepEqual(h.errors,[])}
});
test('hero service selection supports keyboard type-ahead and opens the selected service',async()=>{
 const h=await publicPage(),controls=initFormControls(h.d);
 try{
  const {d,w}=h,select=d.querySelector('#hero-service');select.focus();select.click();
  select.dispatchEvent(new w.KeyboardEvent('keydown',{key:'w',bubbles:true,cancelable:true}));
  select.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
  assert.equal(select.value,'work');assert.equal(d.querySelector('#hero-service-title').textContent,'Work permits');
  assert.equal(d.querySelector('#site-select-menu').hidden,true);
  d.querySelector('#hero-review-service').click();
  assert.equal(d.querySelector('#service-dialog-title').textContent,'Work permits');
  assert.equal(d.querySelector('#service-dialog').open,true);
 }finally{controls.close();h.dom.window.close();assert.deepEqual(h.errors,[])}
});

const rect = (left, top, width, height) => ({left, top, width, height, right:left+width, bottom:top+height});

test('lightbox geometry uses the visible thumbnail crop, then fits the whole photo at a uniform scale', () => {
  const photo = {width:1200, height:900, focal:[50,90]}, screen = rect(0,0,1000,800);
  const tile = rect(680,350,260,180);
  const first = photoPose(photo, tile, screen, {clip:rect(690,350,250,180),radius:'8px'});
  assert.equal(first.clipPath, 'inset(350px 60px 270px 690px round 8px)');
  assert.equal(first.transform, `translate(680px, ${350-15*.9}px) scale(${260/1200})`);
  assert.deepEqual(photoPose(photo, rect(100,100,800,600), screen), {
    clipPath: 'inset(100px 100px 100px 100px round 0px)', transform: `translate(100px, 100px) scale(${2/3})`,
    bounds: {left: 100, top: 100, width: 800, height: 600}
  });
});

test('hero gallery opens from its thumbnail, supports keyboard and filmstrip navigation, and restores focus', async () => {
  const h = await publicPage();
  try {
    const {d,w} = h;
    const hero = d.getElementById('visa-cinematic-hero'), gallery = hero.querySelector('[data-hero-gallery]');
    const dialog = d.getElementById('visa-photo-lightbox');
    const viewport = gallery.querySelector('.visa-gallery-viewport');
    const motion = [], transitions = [];
    w.HTMLElement.prototype.animate = function(frames, timing) {
      motion.push({node:this,frames,timing});
      return {finished:Promise.resolve(),cancel(){}};
    };
    Object.defineProperties(d.documentElement, {clientWidth:{value:1440},clientHeight:{value:900}});
    w.addEventListener('gary:gallery-lightbox', () => transitions.push(hero.hasAttribute('data-gallery-lightbox-open')));
    dialog.getBoundingClientRect = () => rect(0,0,1440,900);
    dialog.querySelector('.visa-lightbox-fit').getBoundingClientRect = () => rect(80,65,1280,740);
    viewport.getBoundingClientRect = () => rect(740,400,620,188);
    mountHeroGallery(gallery, dialog);
    const tiles = [...gallery.querySelector('[data-gallery-photos]').children];
    tiles.forEach((tile,index) => { tile.getBoundingClientRect = () => rect(744+274*index,404,260,180); tile.style.borderRadius = '8px'; });
    const close = dialog.querySelector('[data-gallery-close]');
    const film = [...dialog.querySelector('.visa-lightbox-filmstrip').children];
    tiles[0].click();
    assert.equal(dialog.open,true);
    assert.equal(d.activeElement,close);
    assert.deepEqual(transitions,[true]);
    assert.ok(tiles[0].hasAttribute('data-lifted'));
    const open = motion.find(entry => entry.node.className === 'visa-lightbox-frame');
    assert.equal(open.timing.duration,520);
    assert.equal(open.frames[0].clipPath,'inset(404px 436px 316px 744px round 8px)');
    assert.notEqual(open.frames[0].clipPath,open.frames[1].clipPath);
    await new Promise(setImmediate);
    close.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true,cancelable:true}));
    assert.equal(d.activeElement,film[2]);
    film[2].dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
    assert.equal(dialog.querySelector('output').textContent,'2 / 3');
    assert.equal(film[1].getAttribute('aria-current'),'true');
    await new Promise(setImmediate);
    film[1].click();
    close.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
    const returning = motion.find(entry => entry.timing.duration === 390 && entry.node.className === 'visa-lightbox-frame');
    assert.equal(returning.frames[1].clipPath,'inset(404px 162px 316px 1018px round 8px)');
    await new Promise(setImmediate);
    assert.equal(dialog.open,false);
    assert.equal(d.activeElement,tiles[0]);
    assert.deepEqual(transitions,[true,false]);
    assert.equal(gallery.querySelector('[data-lifted]'),null);
  } finally { h.dom.window.close(); assert.deepEqual(h.errors,[]); }
});

test('native gallery touch scroll hands its position back to the loop after the lightbox closes', async () => {
  const h = await publicPage();
  try {
    const {d,w} = h, gallery = d.querySelector('[data-hero-gallery]');
    const dialog = d.getElementById('visa-photo-lightbox'), viewport = gallery.querySelector('.visa-gallery-viewport');
    const track = gallery.querySelector('.visa-gallery-track'), primary = track.firstElementChild;
    const loop = {animationName:'visa-gallery-scroll',currentTime:2000};
    w.matchMedia = query => ({matches:query.includes('no-preference') || query.includes('max-width'),addEventListener(){}});
    track.getAnimations = () => [loop];
    primary.getBoundingClientRect = () => rect(0,0,650,180);
    Object.defineProperty(viewport,'clientWidth',{value:300});
    mountHeroGallery(gallery,dialog);
    assert.equal(gallery.hasAttribute('data-loop'),true);
    assert.equal(gallery.querySelector('.visa-gallery-pause'),null);
    assert.equal(gallery.querySelector('[data-gallery-copies]').hidden,false);
    viewport.dispatchEvent(new w.TouchEvent('touchstart',{bubbles:true}));
    assert.equal(gallery.hasAttribute('data-browsing'),true);
    assert.equal(viewport.scrollLeft,30);
    viewport.scrollLeft = 180;
    viewport.dispatchEvent(new w.TouchEvent('touchend',{bubbles:true}));
    primary.firstElementChild.click();
    assert.equal(dialog.open,true);
    assert.equal(viewport.scrollLeft,180);
    dialog.querySelector('[data-gallery-close]').click();
    await new Promise(setImmediate);
    assert.equal(dialog.open,false);
    assert.equal(gallery.hasAttribute('data-browsing'),false);
    assert.equal(viewport.scrollLeft,0);
    assert.equal(loop.currentTime,12000);
  } finally { h.dom.window.close(); assert.deepEqual(h.errors,[]); }
});
