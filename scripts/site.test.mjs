import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import {bindFeedbackDom} from './feedback-test-dom.mjs';

import {portalCopy} from '../dist/portal-copy.js';
import {createCRM} from '../dist/crm.js';
import {mountPortalEditors} from '../dist/portal-editors.js';
import {mountStaffSidebar} from '../dist/staff-sidebar.js';
import {createInbox} from '../dist/inbox.js';
import {createAgencyCms} from '../dist/cms-workspace.js';
import {createTrash} from '../dist/trash.js';
import {createStaffAccess} from '../dist/staff-access.js';
import {createProfileAvatar} from '../dist/profile-avatar.js';
import {caseDocumentUrl,storeCaseDocument} from '../dist/private-files.js';
import {accountRoleLabel, mountAccountMenu} from '../dist/account-menu.js';
import {mountPublicAccountMenu} from '../dist/public-account-menu.js';
import {workspaceUI} from '../dist/workspace-ui.js';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function flush(){for(let i=0;i<8;i++)await tick()}
function environment(html,url='http://localhost:4173/'){
 const dom=new JSDOM(html,{url,runScripts:'outside-only',pretendToBeVisual:true});const {window}=dom;
 window.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});window.HTMLElement.prototype.scrollIntoView=function(){};
 window.HTMLDialogElement.prototype.showModal=function(){this.open=true};window.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new window.Event('close'))};return dom;
}
test('Every phone number on the home page calls that number, or opens it on WhatsApp',async()=>{
 const doc=new JSDOM(await readFile(new URL('../dist/index.html',import.meta.url),'utf8')).window.document,walker=doc.createTreeWalker(doc.body,4),found=new Set(),whatsapp='84363327342';
 while(walker.nextNode()){
  const digits=walker.currentNode.data.match(/\+84[\d ]{9,}/)?.[0].replace(/\D/g,'');if(!digits)continue;
  found.add(digits);assert.equal(walker.currentNode.parentElement.closest('a')?.getAttribute('href'),digits===whatsapp?'https://wa.me/'+digits:'tel:+'+digits);
 }
 assert.deepEqual([...found].sort(),['84356175046',whatsapp,'84977654134']);
 const mail=doc.querySelector('.contact-copy a[href^="mailto:"]');assert.equal(mail.getAttribute('href'),'mailto:info@garyagency.com');assert.equal(mail.querySelector('strong').textContent,'info@garyagency.com');assert.ok(doc.querySelector(mail.querySelector('.contact-icon use').getAttribute('href')),'the email icon exists');
 for(const link of doc.querySelectorAll('a[href*="wa.me"]'))assert.equal(link.getAttribute('href'),'https://wa.me/'+whatsapp);
});
test('Public site filters, translates, explains services and sends enquiries',async()=>{
 const html=await readFile(new URL('../dist/index.html',import.meta.url),'utf8');const dom=environment(html);const w=dom.window,doc=w.document;
 const bundle=await build({entryPoints:['dist/app.js'],bundle:true,write:false,format:'iife',platform:'browser'});w.eval(bundle.outputFiles[0].text);
 assert.equal(doc.querySelector('#services-more').hidden,true,'the four source services need no expand control');
 doc.querySelector('[data-filter=settle]').click();assert.equal(doc.querySelectorAll('.service-card:not([hidden])').length,2);assert.ok(doc.querySelector('.service-card[data-service=visa]').hidden);
 doc.querySelector('[data-lang=vi]').click();assert.equal(doc.documentElement.lang,'vi');assert.equal(doc.querySelector('#hero-title').textContent,'Hành trình mới bắt đầu từ đây.');assert.equal(doc.querySelector('#enquiry-name').placeholder,'Chúng tôi nên gọi bạn là gì?');
 assert.equal(doc.querySelectorAll('#hero-service,#finder-goal,.service-finder').length,1,'the page has one service picker');
 doc.querySelector('#hero-service').value='work';doc.querySelector('#hero-service').dispatchEvent(new w.Event('change',{bubbles:true}));doc.querySelector('#hero-review-service').click();assert.equal(doc.querySelector('#service-dialog-title').textContent,'Giấy phép lao động');assert.ok(doc.querySelector('#service-dialog').open);
 doc.querySelector('#service-enquire').click();assert.equal(doc.querySelector('#enquiry-service').value,'work');assert.equal(doc.querySelector('#service-dialog').open,false);
 const $=selector=>doc.querySelector(selector),submit=async()=>{$('#enquiry-form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await flush()};
 doc.querySelector('[data-lang=en]').click();$('#enquiry-name').value='Alex';$('#enquiry-message').value='<img src=x onerror=alert(1)> & a question';
 await submit();assert.equal($('#enquiry-dialog').open??false,false,'nothing is sent without a way to reply');
 // Every enquiry leaves an email address. A reply by WhatsApp, Zalo or phone needs a phone number as well.
 const email=$('#enquiry-contact'),phone=$('#enquiry-phone'),phoneField=$('#enquiry-phone-field'),choose=value=>{$('#enquiry-reply').value=value;$('#enquiry-reply').dispatchEvent(new w.Event('change',{bubbles:true}))};
 for(const [value,valid]of [['alex',false],['alex@example',false],['alex@example.test',true]]){email.value=value;assert.equal(email.checkValidity(),valid,value)}
 assert.equal(phoneField.hidden,true);assert.equal($('#enquiry-form').checkValidity(),true,'a reply by email needs no phone number');
 for(const way of ['phone','zalo','whatsapp']){choose(way);assert.equal(phoneField.hidden,false,way);assert.equal($('#enquiry-form').checkValidity(),false,way)}
 for(const [value,valid]of [['12345',false],['call me maybe',false],['+44 (0)20 7946-0958',true],['0356175046',true]]){phone.value=value;assert.equal(phone.checkValidity(),valid,value)}
 doc.querySelector('[data-lang=vi]').click();assert.equal($('[for=enquiry-phone]').textContent,'Số điện thoại của bạn *');assert.match(phone.title,/chữ số/);doc.querySelector('[data-lang=en]').click();assert.equal($('[for=enquiry-phone]').textContent,'Your phone number *');
 email.value='';await submit();assert.equal($('#enquiry-dialog').open??false,false,'a phone number alone is not enough');email.value='alex@example.test';
 // Without the chat, the visitor is told that nothing was sent and can still copy the message.
 await submit();assert.ok($('#enquiry-dialog').open);assert.match($('#enquiry-dialog-title').textContent,/hasn’t gone through/);assert.equal($('#enquiry-sent').hidden,true);
 assert.match($('#enquiry-preview').textContent,/My name is Alex\.\nPlease reply by WhatsApp: 0356175046\nEmail: alex@example\.test\n/);assert.equal($('#enquiry-preview img'),null,'enquiry content never becomes HTML');
 // WhatsApp opens with the message filled in, at the number shown on the page.
 const whatsapp=new URL($('#enquiry-whatsapp').href),row=$('.contact-copy a[href^="https://wa.me/"]');
 assert.equal(whatsapp.origin+whatsapp.pathname,'https://wa.me/84363327342');assert.equal(whatsapp.searchParams.get('text'),$('#enquiry-preview').textContent);
 assert.equal(row.href,'https://wa.me/84363327342');assert.equal(row.querySelector('strong').textContent.replace(/\D/g,''),'84363327342');assert.ok($(row.querySelector('.contact-icon use').getAttribute('href')),'the WhatsApp icon exists');
 let copied='';Object.defineProperty(w.navigator,'clipboard',{value:{writeText:async text=>{copied=text}}});$('#copy-enquiry').click();await flush();assert.match(copied,/Work permits/);assert.match($('#copy-status').textContent,/copied/);
 doc.querySelector('.edit-enquiry').click();assert.equal(doc.body.classList.contains('dialog-open'),false);assert.equal($('#enquiry-name').value,'Alex','the form keeps what was typed');
 // A number typed before choosing a reply by email is not sent, but it is still there after changing back.
 choose('email');assert.equal(phoneField.hidden,true);await submit();assert.match($('#enquiry-preview').textContent,/Please reply by Email: alex@example\.test\n(?!Email)/);assert.doesNotMatch($('#enquiry-preview').textContent,/0356175046/);
 doc.querySelector('.edit-enquiry').click();choose('whatsapp');assert.deepEqual([email.value,phone.value],['alex@example.test','0356175046']);
 // With it, the message goes out once and the form starts again.
 const sent=[];let answer=Promise.resolve('limited');doc.addEventListener('gary:enquiry',event=>{sent.push(event.detail);event.detail.answer=answer});
 await submit();assert.match($('#enquiry-dialog-intro').textContent,/a lot of messages in the past hour/);assert.equal($('#enquiry-name').value,'Alex');doc.querySelector('.edit-enquiry').click();
 let finish;answer=new Promise(resolve=>{finish=resolve});const button=$('#enquiry-form [type=submit]');await submit();assert.equal(button.disabled,true);assert.equal(button.textContent.trim(),'Sending…');await submit();assert.equal(sent.length,2,'a second press does not send twice');
 finish('sent');await flush();assert.equal(button.disabled,false);assert.equal(button.textContent.trim(),'Send my enquiry');
 assert.deepEqual([sent[1].name,sent[1].email,sent[1].service],['Alex','alex@example.test','work']);assert.match(sent[1].message,/WhatsApp: 0356175046[\s\S]*a question/);
 assert.match($('#enquiry-dialog-title').textContent,/We have your message/);assert.equal($('#enquiry-unsent').hidden,true);assert.deepEqual([$('#enquiry-name').value,email.value,phone.value,phoneField.hidden],['','','',true]);
 $('#enquiry-sent [data-close-dialog]').click();assert.equal($('#enquiry-dialog').open,false);
 doc.querySelector('#menu-toggle').click();assert.equal(doc.querySelector('#menu-toggle').getAttribute('aria-expanded'),'true');doc.querySelector('#mobile-nav a').click();assert.equal(doc.querySelector('#menu-toggle').getAttribute('aria-expanded'),'false');
 dom.window.close();
});

test('Visa public account menu keeps sign-in and verified routes distinct', async () => {
 const html = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');
 const dom = environment(html), w = dom.window, doc = w.document;
 try {
  let user, accessResult, subscription, signoutOptions, signoutError;
  const signed = [], version='82000000-0000-4000-8000-000000000001';
  let currentPath='customer-fixture/'+version+'.webp';
  const client = {
   auth: {
    onAuthStateChange: callback => { subscription = callback; },
    getUser: async () => ({data: {user}}),
    signOut: async options => { signoutOptions = options; return {error: signoutError}; }
   },
   rpc: name => {
    assert.equal(name, 'gary_my_access');
    return {abortSignal: () => accessResult};
   },
   from: table => ({select() { return this; }, eq() { return this; }, abortSignal() { return this; },
    maybeSingle: async () => ({data: {full_name: 'Alex Nguyễn'}}),
    in: async (_column,[id])=>{
     assert.equal(table,'visa_avatar_profiles');
     return {data:[{user_id:id,version,path:id==='customer-fixture'?currentPath:null}]};
    },
   }),
   storage: {from: bucket => ({createSignedUrl: async path => {
    signed.push({bucket,path});
    return {data: {signedUrl: path.endsWith(version+'.webp') ? 'https://example.test/avatar' : 'https://example.test/replacement'}};
   }})}
  };
  mountPublicAccountMenu(doc, client);
  const root = doc.querySelector('#public-account-menu'), trigger = root.querySelector('button');
  const panel = doc.getElementById(trigger.getAttribute('aria-controls'));
  const destination = key => panel.querySelector(`[data-account-destination=${key}]`);
  const destinations = () => [...panel.querySelectorAll('[data-account-destination]:not([hidden])')].map(node => node.dataset.accountDestination);
  const session = (event, nextUser) => { user = nextUser; subscription(event, user ? {user} : null); };

  trigger.click();
  assert.match(panel.querySelector('[role=status]').textContent, /Checking session/);
  session('INITIAL_SESSION', null);
  assert.deepEqual(destinations(), ['customerLogin', 'staffLogin']);
  assert.equal(destination('staffLogin').search, '?area=staff');
  doc.documentElement.lang = 'vi';
  doc.dispatchEvent(new w.Event('gary:language'));
  assert.equal(destination('customerLogin').textContent, 'Đăng nhập khách hàng');
  destination('customerLogin').focus();
  destination('customerLogin').dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
  assert.equal(panel.hidden, true);
  assert.equal(trigger.getAttribute('aria-expanded'), 'false');
  assert.equal(doc.activeElement, trigger);

  let finish;
  accessResult = new Promise(resolve => { finish = resolve; });
  session('SIGNED_IN', {id: 'staff-fixture', email: 'staff@example.test'});
  trigger.click();
  await flush();
  assert.deepEqual(destinations(), []);
  session('SIGNED_IN', {id: 'customer-fixture', email: 'customer@example.test', user_metadata: {role: 'staff'}});
  assert.equal(panel.hidden, true);
  accessResult = {data: {member: false}};
  await new Promise(resolve => w.setTimeout(resolve, 0));
  await flush();
  assert.equal(panel.hidden, true);
  assert.equal(trigger.querySelector('img').src, 'https://example.test/avatar', 'verified photo loads before opening');
  trigger.click();
  await flush();
  finish({data: {member: true, operations: 'admin'}});
  await flush();
  assert.deepEqual(destinations(), ['customerDashboard', 'profile']);
  assert.equal(destination('profile').search, '?view=profile');
  assert.equal(panel.querySelector('.visa-account-identity strong').textContent, 'Alex Nguyễn');
  assert.equal(panel.querySelector('.visa-account-identity small').textContent, 'customer@example.test');
  assert.deepEqual(signed,[{bucket:'gary-visa-profile-photos',path:currentPath}]);
  assert.equal(panel.querySelector('.visa-account-identity img').src,'https://example.test/avatar');
  currentPath='customer-fixture/82000000-0000-4000-8000-000000000002.webp';
  w.dispatchEvent(new w.Event('focus'));
  await flush();
  assert.equal(trigger.querySelector('img').src,'https://example.test/replacement');
  assert.equal(panel.querySelector('.visa-account-identity img').src,'https://example.test/replacement');

  session('SIGNED_IN', {id: 'cms-fixture', email: 'cms@example.test'});
  assert.equal(trigger.querySelector('img'),null);
  accessResult = {error: {status: 503}};
  trigger.click();
  await flush();
  assert.deepEqual(destinations(), []);
  const retry = panel.querySelector('.visa-account-retry');
  assert.equal(retry.hidden, false);
  accessResult = {data: {member: true, operations: null, cms: 'editor'}};
  retry.click();
  await flush();
  assert.deepEqual(destinations(), ['staffDashboard', 'staffProfile']);
  assert.equal(destination('staffProfile').search, '?area=staff&view=profile');
  assert.equal(destination('staffProfile').querySelector('.visa-account-item-label').textContent, 'Hồ sơ nhân viên của tôi');
  assert.match(panel.querySelector('.visa-account-badges').textContent, /Biên tập/);
  assert.equal(signed.length,2);
  assert.equal(panel.querySelector('.visa-account-identity img'),null);
  const signout = panel.querySelector('.visa-account-signout');
  const description = doc.getElementById(signout.getAttribute('aria-describedby'));
  assert.equal(signout.nextElementSibling, description);
  assert.equal(description.textContent, 'Kết thúc phiên đăng nhập trên trang web này.');
  doc.documentElement.lang = 'en';
  doc.dispatchEvent(new w.Event('gary:language'));
  assert.equal(description.textContent, 'End your session on this website.');
  description.click();
  assert.equal(signoutOptions, undefined);
  signoutError = {status: 503};
  signout.click();
  await flush();
  assert.equal(panel.querySelector('[role=alert]').hidden, false);
  assert.equal(panel.hidden, false);
  signoutError = null;
  signout.click();
  await flush();
  assert.deepEqual(signoutOptions, {scope: 'local'});
  assert.equal(panel.hidden, true);
  trigger.click();
  assert.deepEqual(destinations(), ['customerLogin', 'staffLogin']);
 } finally { dom.window.close(); }
});

async function portalEnvironment(role='customer',url='http://localhost:4173/portal.html',cmsFactory=createAgencyCms,access=role==='staff'?{member:true,operations:'admin',cms:'admin'}:{member:false,operations:null,cms:null},authOverrides={}){
 const html=await readFile(new URL('../dist/portal.html',import.meta.url),'utf8');const dom=environment(html,url);mountStaffSidebar(dom.window.document);const w=dom.window;const calls=[];const profile={id:'customer-id',full_name:'Alex Customer',contact_email:'alex@example.test',phone:'',nationality:'',preferred_language:'en'};
 bindFeedbackDom(w);
 w.createProfileAvatar=createProfileAvatar;
 w.storeCaseDocument=storeCaseDocument;w.caseDocumentUrl=caseDocumentUrl;
 w.accountRoleLabel=accountRoleLabel;w.mountAccountMenu=mountAccountMenu;
 const application={id:'12345678-0000-4000-8000-000000000001',customer_id:'customer-id',service:'visa',subject:'A real service request',details:'Customer plans',status:'submitted',created_at:'2026-10-20T10:00:00Z',updated_at:'2026-10-20T10:00:00Z',assigned_staff_id:null};
 class Query{
  constructor(table){this.table=table;this.operation='select';this.singleRow=false;this.options={}}
  select(columns,options){this.options=options??{};return this}eq(){return this}in(){return this}ilike(){return this}order(){return this}range(){return this}limit(){return this}single(){this.singleRow=true;return this}maybeSingle(){this.singleRow=true;return this}
  insert(values){this.operation='insert';this.values=values;calls.push({table:this.table,operation:'insert',values});return this}update(values){this.operation='update';this.values=values;calls.push({table:this.table,operation:'update',values});return this}
  then(resolve,reject){let data=[];if(this.table==='gary_applications')data=this.singleRow?{...application,...this.values}:application.deleted_at?[]:[application];if(this.table==='gary_profiles')data=this.singleRow?profile:[profile];if(this.table==='gary_application_events')data=[{id:'event-1',status:'submitted',created_at:application.created_at}];return Promise.resolve({data:this.options.head?null:data,error:null,count:this.table==='gary_applications'?(application.deleted_at?0:1):0}).then(resolve,reject)}
 }
 const auth={getSession:async()=>({data:{session:null},error:null}),onAuthStateChange:()=>{},getUser:async()=>({data:{user:{id:'customer-id',email:'alex@example.test',user_metadata:{full_name:'Alex Customer'}}},error:null}),signInWithPassword:async values=>{calls.push({operation:'signin',values});return {data:{session:{}},error:null}},signUp:async values=>{calls.push({operation:'signup',values});return {data:{session:null},error:null}},signOut:async()=>({error:null})};
 Object.assign(auth,authOverrides);
 w.__backend={db:{auth,storage:{from:()=>({})},rpc:async(name,args)=>{if(['gary_trash_record','gary_restore_record','gary_trash_directory'].includes(name)){calls.push({operation:'rpc',name,args});if(name==='gary_trash_record'&&args.p_kind==='case')application.deleted_at='2026-11-16T06:00:00Z';return {data:name==='gary_trash_directory'?{records:[],total:0}:{id:args.p_id,kind:args.p_kind,deleted_at:name==='gary_trash_record'?application.deleted_at:null},error:null}}if(name==='gary_my_access'||name==='gary_staff_access_list'){calls.push({operation:'rpc',name,args});return {data:name==='gary_my_access'?access:{members:[]},error:null}}return {data:name==='gary_staff_directory'?[]:role,error:null}},from:table=>new Query(table)},unwrap:result=>{if(result.error)throw result.error;return result.data},ensureProfile:async()=>profile,EDITABLE_STATUSES:['submitted','documents_needed'],validateDocument:()=>{},documentPath:()=>'',authRedirect:()=>url,config:{supabaseUrl:'https://example.supabase.co'},portalCopy,createCRM,createInbox,createAgencyCms:cmsFactory,createTrash,createStaffAccess,workspaceUI,mountPortalEditors};
 let source=await readFile(new URL('../dist/portal.js',import.meta.url),'utf8');source=source.replace(/^import .*;\n/gm,'');await w.eval(`(async()=>{const {db,unwrap,ensureProfile,EDITABLE_STATUSES,validateDocument,documentPath,authRedirect,config,portalCopy,createCRM,createInbox,createAgencyCms,createTrash,createStaffAccess,workspaceUI,mountPortalEditors}=globalThis.__backend;${source}\n})()`);
 return {dom,w,doc:w.document,calls,application};
}
test('Visa mounts the dashboard Squish Switch and keeps the signed-in view on language changes', async () => {
 for(const role of ['staff','customer']){
  const {dom,w,doc}=await portalEnvironment(role,`http://localhost:4173/portal.html?area=${role}&view=profile`);
  try{
   doc.querySelector('#auth-email').value='alex@example.test';
   doc.querySelector('#auth-password').value='Asecurepassword123';
   doc.querySelector('#auth-form').dispatchEvent(new w.Event('submit',{cancelable:true}));
   await flush();
   assert.equal(doc.body.dataset.role,role);
   assert.equal(doc.querySelector('#profile-view').hidden,false);
   const button=doc.querySelector('.portal-header #portal-language[role=switch]');
   const url=w.location.href;
   assert.equal(button.disabled,false);
   assert.equal(button.getAttribute('aria-checked'),'false');
   button.focus();
   button.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
   assert.equal(doc.documentElement.lang,'vi');
   assert.equal(w.localStorage.getItem('gary-language'),'vi');
   assert.equal(button.getAttribute('aria-checked'),'true');
   assert.equal(button.getAttribute('aria-label'),'Dùng tiếng Việt');
   assert.equal(doc.activeElement,button);
   assert.equal(doc.querySelector('#profile-view').hidden,false);
   assert.equal(w.location.href,url);
  }finally{dom.window.close();}
 }
});
test('Visa staff account menu opens the permitted dashboard and profile from the mobile header', async () => {
 const env = await portalEnvironment('staff', 'http://localhost:4173/portal.html?area=staff&view=profile',
  undefined, {member: true, operations: null, cms: 'editor'});
 const {dom, w, doc} = env;
 try {
  Object.defineProperty(w, 'innerWidth', {value: 440});
  w.dispatchEvent(new w.Event('resize'));
  doc.querySelector('#auth-email').value = 'staff@example.test';
  doc.querySelector('#auth-password').value = 'Asecurepassword123';
  doc.querySelector('#auth-form').dispatchEvent(new w.Event('submit', {cancelable: true}));
  await flush();
  const root = doc.querySelector('#staff-account-menu'), trigger = root.querySelector('.visa-account-trigger');
  const dashboard = root.querySelector('[data-account-destination=staffDashboard]');
  const profile = root.querySelector('[data-account-destination=staffProfile]');
  assert.equal(root.hidden, false);
  assert.equal(root.parentElement,doc.querySelector('.portal-header-right'));
  assert.ok(trigger.querySelector('.visa-account-avatar'));
  assert.equal(trigger.querySelector('.visa-account-label').textContent,'Alex Customer');
  assert.ok(trigger.querySelector('svg'));
  assert.equal(doc.querySelector('#customer-sidebar-user').hidden,true);
  const administration=doc.querySelector('[data-visa-nav-group=administration]');
  assert.equal(administration.hidden,false);
  assert.equal(administration.querySelector('[data-view=staff-access]').hidden,false);
  assert.equal(administration.querySelector('[data-view=profile]').getAttribute('aria-current'),'page');
  trigger.click();
  assert.equal(profile.getAttribute('aria-current'), 'page');
  dashboard.click();
  await flush();
  assert.equal(doc.querySelector('#news-guides-view').hidden, false);
  assert.equal(doc.querySelector('#news-guides-nav').classList.contains('active'), true);
  assert.equal(doc.querySelector('#visa-mobile-nav').open, false);
  assert.equal(dashboard.getAttribute('aria-current'), 'page');
  trigger.click();
  profile.click();
  await flush();
  assert.equal(doc.querySelector('#profile-view').hidden, false);
  assert.equal(doc.activeElement, doc.querySelector('#profile-title'));
  trigger.click();
  root.querySelector('.visa-account-signout').click();
  await flush();
  assert.equal(doc.querySelector('#auth-screen').hidden, false);
  assert.equal(root.hidden, true);
  assert.equal(root.querySelector('.visa-account-identity strong').textContent, '');
 } finally { dom.window.close(); }
});

test('Customer signup never accepts a staff role and explains email confirmation',async()=>{
 const {dom,w,doc,calls}=await portalEnvironment();doc.querySelector('#signup-toggle').click();doc.querySelector('#auth-name').value='Alex Customer';doc.querySelector('#auth-email').value='alex@example.test';doc.querySelector('#auth-password').value='Asecurepassword123';doc.querySelector('#auth-form').dispatchEvent(new w.Event('submit',{cancelable:true}));await flush();const call=calls.find(call=>call.operation==='signup');assert.ok(call);assert.deepEqual(Object.keys(call.values.options.data),['full_name']);assert.match(doc.querySelector('#auth-notice').textContent,/confirm your account/);assert.equal(doc.querySelector('#auth-password').value,'');dom.window.close();
});
test('Customer portal shows only customer controls and submits a minimal application payload',async()=>{
 const {dom,w,doc,calls}=await portalEnvironment();doc.querySelector('#auth-email').value='alex@example.test';doc.querySelector('#auth-password').value='Asecurepassword123';doc.querySelector('#auth-form').dispatchEvent(new w.Event('submit',{cancelable:true}));await flush();assert.equal(doc.querySelector('#workspace').hidden,false);assert.equal(doc.querySelector('#customers-nav').hidden,true);assert.equal(doc.querySelector('#new-application').hidden,false);assert.equal(doc.querySelector('#user-display-name').textContent,'Alex Customer');doc.querySelector('#new-application').click();doc.querySelector('#request-service').value='work';doc.querySelector('#request-subject').value='My work permit';doc.querySelector('#request-details').value='A new teaching position';doc.querySelector('#request-form').dispatchEvent(new w.Event('submit',{cancelable:true}));await flush();
 const insertion=()=>calls.find(call=>call.table==='gary_applications'&&call.operation==='insert');
 assert.equal(insertion(),undefined,'a new application requires explicit confirmation');
 doc.querySelector('#request-intent').checked=true;
 doc.querySelector('#request-form').dispatchEvent(new w.Event('submit',{cancelable:true}));await flush();
 const call=insertion();assert.ok(call);
 assert.deepEqual(Object.keys(call.values).sort(),['details','request_confirmed','service','subject']);
 assert.equal(call.values.request_confirmed,true);
 assert.equal(doc.querySelector('#tab-notes').hidden,true);assert.equal(doc.querySelector('#staff-status-form').hidden,true);doc.querySelector('#portal-language').click();assert.equal(doc.documentElement.lang,'vi');assert.equal(doc.querySelector('#dashboard-title').textContent,'Hồ sơ của bạn');doc.querySelector('#signout').click();await flush();assert.equal(doc.querySelector('#workspace').hidden,true);assert.equal(doc.querySelector('#applications-list').children.length,0);assert.equal(doc.querySelector('#case-title').textContent,'');dom.window.close();
});
test('Gary Apps header menu links the three sites in both languages',async()=>{
 const html=await readFile(new URL('../dist/index.html',import.meta.url),'utf8');const dom=environment(html);const w=dom.window,doc=w.document;
 const app=await build({entryPoints:['dist/app.js'],bundle:true,write:false,format:'iife',platform:'browser'});
 const apps=await build({entryPoints:['dist/gary-apps.js'],bundle:true,write:false,format:'iife',platform:'browser'});
 w.eval(app.outputFiles[0].text);w.eval(apps.outputFiles[0].text);
 const menu=doc.querySelector('.header .gary-apps-menu--header');const summary=menu.querySelector('summary');
 assert.equal(summary.querySelector('[data-gary=label]').textContent,'Other Services');
 assert.equal(menu.querySelector('.gary-app-home').getAttribute('href'),'https://garyhome.vn/');
 assert.equal(menu.querySelector('.gary-app-jobs').getAttribute('href'),'https://jobs.garyhome.vn/');
 assert.equal(menu.querySelector('.gary-app-visa').getAttribute('href'),'./index.html');
 assert.equal(menu.querySelector('.gary-app-visa').hasAttribute('target'),false);
 assert.equal(menu.querySelector('.gary-app-home').target,'_blank');assert.match(menu.querySelector('.gary-app-home').rel,/noopener/);
 assert.equal(menu.querySelector('.gary-apps-menu-travel a').getAttribute('href'),'https://jobs.garyhome.vn/#life');
 assert.equal(menu.querySelector('.gary-apps-menu-all').getAttribute('href'),'https://garyhome.vn/services#gary-services');
 assert.equal(menu.querySelector('.gary-app-home [data-gary=homeName]').textContent,'Gary Home');
 assert.equal(menu.querySelector('.gary-app-jobs [data-gary=jobsName]').textContent,'Gary Jobs');
 assert.equal(menu.querySelector('.gary-app-visa [data-gary=visaName]').textContent,'Gary Visa Service');
 assert.equal(menu.querySelector('.gary-app-visa small').textContent,'This site');
 assert.ok(summary.querySelector('svg').childElementCount>0);
 assert.equal(doc.querySelector('#mobile-nav [data-gary-apps]'),null);
 assert.deepEqual([...doc.querySelectorAll('#mobile-nav a')].map(link=>link.getAttribute('href')),['#services','#process','#about','#cms-articles','#faq','#contact']);
 summary.click();await flush();assert.equal(menu.open,true);assert.equal(summary.getAttribute('aria-expanded'),'true');
 menu.dispatchEvent(new w.FocusEvent('focusout',{bubbles:true,relatedTarget:null}));
 assert.equal(menu.open,true,'touch blur without a focus destination must not hide links before their click');
 let followed=false;const touchedLink=menu.querySelector('.gary-app-jobs');
 touchedLink.addEventListener('click',event=>{event.preventDefault();followed=true},{once:true});touchedLink.click();
 assert.equal(followed,true);assert.equal(menu.open,false,'following the touched link closes the menu normally');
 summary.click();await flush();menu.dispatchEvent(new w.FocusEvent('focusout',{bubbles:true,relatedTarget:doc.body}));
 assert.equal(menu.open,false,'moving keyboard focus to a known outside element closes the menu');
 summary.click();await flush();
 doc.querySelector('[data-lang=vi]').click();
 assert.equal(menu.open,true,'language changes keep the menu open');
 assert.equal(summary.querySelector('[data-gary=label]').textContent,'Dịch Vụ Khác');
 assert.equal(summary.getAttribute('aria-label'),'Khám phá các trang và dịch vụ Gary');
 assert.equal(menu.querySelector('.gary-app-home [data-gary=homeName]').textContent,'Tìm Nhà');
 assert.equal(menu.querySelector('.gary-app-jobs [data-gary=jobsName]').textContent,'Tìm Việc');
 assert.equal(menu.querySelector('.gary-app-visa [data-gary=visaName]').textContent,'Dịch Vụ Visa');
 assert.equal(menu.querySelector('.gary-app-visa small').textContent,'Trang hiện tại');
 summary.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));await flush();
 assert.equal(doc.activeElement,menu.querySelector('.gary-app-home'));
 menu.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
 assert.equal(menu.open,false);assert.equal(doc.activeElement,summary);
 summary.click();await flush();doc.body.dispatchEvent(new w.Event('pointerdown',{bubbles:true}));
 assert.equal(menu.open,false);
 const portalHtml=await readFile(new URL('../dist/portal.html',import.meta.url),'utf8');const portalDom=environment(portalHtml);const portalWindow=portalDom.window,portalDoc=portalWindow.document;const portalApps=await build({entryPoints:['dist/gary-apps.js'],bundle:true,write:false,format:'iife',platform:'browser'});
 portalWindow.eval(portalApps.outputFiles[0].text);portalDoc.documentElement.lang='vi';portalDoc.dispatchEvent(new portalWindow.CustomEvent('gary:language'));
 assert.equal(portalDoc.querySelector('.portal-header [data-gary=label]').textContent,'Dịch Vụ Khác');
 assert.equal(portalDoc.querySelector('.gary-app-home [data-gary=homeName]').textContent,'Tìm Nhà');
 assert.equal(portalDoc.querySelector('.gary-app-jobs [data-gary=jobsName]').textContent,'Tìm Việc');
 assert.equal(portalDoc.querySelector('.gary-app-visa [data-gary=visaName]').textContent,'Dịch Vụ Visa');
 assert.equal(portalDoc.querySelector('.gary-app-visa').getAttribute('href'),'./index.html');
 dom.window.close();portalWindow.close();
});
test('The locally shipped Gary menu renders on each page, opens and follows language without remote code',async()=>{
 const apps=await build({entryPoints:['dist/gary-apps.js'],bundle:true,write:false,format:'iife',platform:'browser'});
 for(const page of ['index.html','portal.html']){
  const html=await readFile(new URL(`../dist/${page}`,import.meta.url),'utf8');const dom=environment(html);const w=dom.window,doc=w.document;
  const scripts=doc.scripts.length;
  w.fetch=()=>assert.fail('the menu must not contact another site');
  w.eval(apps.outputFiles[0].text);
  const slots=[...doc.querySelectorAll('[data-gary-apps]')];assert.ok(slots.length>0,page);
  for(const slot of slots){
   const menu=slot.querySelector('.gary-apps-menu'),summary=menu.querySelector('summary');
   assert.equal(menu.open,false);assert.equal(summary.getAttribute('aria-expanded'),'false');
   assert.deepEqual([...menu.querySelectorAll('.gary-app-menu-item')].map(link=>link.getAttribute('href')),['https://garyhome.vn/','https://jobs.garyhome.vn/','./index.html']);
   for(const link of menu.querySelectorAll('a[target=_blank]'))assert.ok(link.rel.includes('noopener'));
   summary.click();await flush();
   assert.equal(menu.open,true);assert.equal(summary.getAttribute('aria-expanded'),'true');
   menu.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.equal(menu.open,false);
  }
  doc.documentElement.lang='vi';doc.dispatchEvent(new w.CustomEvent('gary:language'));
  for(const slot of slots){
   assert.equal(slot.querySelector('[data-gary=label]').textContent,'Dịch Vụ Khác');
   assert.equal(slot.querySelector('summary').getAttribute('aria-label'),'Khám phá các trang và dịch vụ Gary');
  }
  assert.equal(doc.scripts.length,scripts,'no script is injected');
  const policy=doc.querySelector('meta[http-equiv=Content-Security-Policy]').content;
  assert.equal(policy.split(';').find(value=>value.trim().startsWith('script-src')).trim(),"script-src 'self'");
  assert.ok(!policy.includes('unsafe-inline'));assert.ok(!policy.includes('unsafe-eval'));
  dom.window.close();
 }
});
test('Staff portal requires a server-confirmed staff role',async()=>{
 const customer=await portalEnvironment('customer','http://localhost:4173/portal.html?area=staff');customer.doc.querySelector('#auth-email').value='alex@example.test';customer.doc.querySelector('#auth-password').value='Asecurepassword123';customer.doc.querySelector('#auth-form').dispatchEvent(new customer.w.Event('submit',{cancelable:true}));await flush();assert.equal(customer.doc.querySelector('#workspace').hidden,true);assert.match(customer.doc.querySelector('#auth-notice').textContent,/Team Access/);customer.dom.window.close();
 const staff=await portalEnvironment('staff','http://localhost:4173/portal.html?area=staff');staff.doc.querySelector('#auth-email').value='staff@example.test';staff.doc.querySelector('#auth-password').value='Asecurepassword123';staff.doc.querySelector('#auth-form').dispatchEvent(new staff.w.Event('submit',{cancelable:true}));await flush();assert.equal(staff.doc.querySelector('#workspace').hidden,false);assert.equal(staff.doc.querySelector('#news-guides-view').hidden,false);assert.equal(staff.doc.querySelector('#news-guides-nav').classList.contains('active'),true);assert.equal(staff.doc.querySelector('#customers-nav').hidden,false);assert.equal(staff.doc.querySelector('#new-application').hidden,true);staff.doc.querySelector('[data-view=applications]').click();await flush();staff.doc.querySelector('[data-case]').click();await flush();assert.equal(staff.doc.querySelector('#tab-notes').hidden,false);assert.equal(staff.doc.querySelector('#staff-status-form').hidden,false);staff.dom.window.close();
});


test('leaving CMS keeps a rejected dirty draft, but confirmed discard resets it before switching views',async()=>{
 let consent=false,resets=0,enters=0,checks=0;
 const cmsFactory=({doc})=>({
  enter(){enters++;doc.querySelector('#cms-root').textContent='Private unsaved draft'},
  canLeave(){checks++;return false},
  async confirmLeave(){return consent},
  reset(){resets++;doc.querySelector('#cms-root').replaceChildren()},translate(){}
 });
 const env=await portalEnvironment('staff','http://localhost:4173/portal.html?area=staff',cmsFactory),{doc,w}=env;
 try{
  doc.querySelector('#auth-email').value='staff@example.test';doc.querySelector('#auth-password').value='Asecurepassword123';
  doc.querySelector('#auth-form').dispatchEvent(new w.Event('submit',{cancelable:true}));await flush();
  const before=resets;
  assert.equal(enters,1);assert.equal(doc.querySelector('#news-guides-view').hidden,false);
  doc.querySelector('[data-view=profile]').click();await flush();assert.equal(doc.querySelector('#news-guides-view').hidden,false);assert.equal(resets,before);assert.match(doc.querySelector('#cms-root').textContent,/Private unsaved/);
  consent=true;doc.querySelector('[data-view=profile]').click();await flush();assert.equal(doc.querySelector('#cms-view').hidden,true);assert.equal(doc.querySelector('#profile-view').hidden,false);assert.equal(resets,before+1);assert.equal(doc.querySelector('#cms-root').children.length,0);
  doc.querySelector('[data-view=cms]').click();await flush();assert.equal(enters,2,'a later visit initializes clean CMS state');
  consent=false;const previousChecks=checks;doc.querySelector('#signout').click();await flush();assert.equal(doc.querySelector('#cms-root').textContent,'');assert.equal(checks,previousChecks,'signout clears private drafts without a dirty-leave veto');assert.equal(resets,before+2);
 }finally{env.dom.window.close()}
});

test('staff Trash actions confirm case deletion, remove active rows and open the recovery view',async()=>{
 const {dom,w,doc,calls}=await portalEnvironment('staff','http://localhost:4173/portal.html?area=staff');
 try{
  doc.querySelector('#auth-email').value='staff@example.test';doc.querySelector('#auth-password').value='Password12345';doc.querySelector('#auth-form').dispatchEvent(new w.Event('submit',{cancelable:true}));await flush();
  assert.equal(doc.querySelector('#trash-nav').hidden,false);
  doc.querySelector('[data-view=applications]').click();await flush();
  doc.querySelector('.application-row').click();await flush();assert.equal(doc.querySelector('#trash-case').hidden,false);assert.equal(doc.querySelector('#case-trash-hint').hidden,false);
  w.confirm=()=>false;doc.querySelector('#trash-case').click();await flush();assert.equal(calls.filter(call=>call.name==='gary_trash_record').length,0);
  w.confirm=()=>true;doc.querySelector('#trash-case').click();await flush();
  const request=calls.find(call=>call.name==='gary_trash_record');assert.equal(request.args.p_kind,'case');assert.equal(request.args.p_expected_version,null);assert.equal(doc.querySelector('#case-dialog').open,false);assert.equal(doc.querySelectorAll('.application-row').length,0);
  doc.querySelector('#trash-nav').click();await flush();assert.equal(doc.querySelector('#trash-view').hidden,false);assert.match(doc.title,/Trash/);assert.ok(calls.some(call=>call.name==='gary_trash_directory'));
 }finally{dom.window.close()}
});

test('portal areas and case controls follow each Operations and CMS role',async()=>{
 const stubCms=({doc})=>({enter(){doc.querySelector('#cms-root').textContent='CMS ready'},canLeave:()=>true,reset(){doc.querySelector('#cms-root').replaceChildren()},translate(){}});
 const visible=doc=>['[data-view=applications]','#customers-nav','#inbox-nav','#cms-nav','#trash-nav','#staff-access-nav'].filter(selector=>!doc.querySelector(selector).hidden);
 const signIn=async({doc,w})=>{doc.querySelector('#auth-email').value='team@example.test';doc.querySelector('#auth-password').value='Password12345';doc.querySelector('#auth-form').dispatchEvent(new w.Event('submit',{cancelable:true}));await flush()};
 const url='http://localhost:4173/portal.html?area=staff&view=staff-access';
 let env=await portalEnvironment('staff',url,stubCms,{member:true,operations:'staff',cms:null});
 try{
  await signIn(env);const {doc,w,calls}=env;
  assert.deepEqual(visible(doc),['[data-view=applications]','#customers-nav','#inbox-nav','#staff-access-nav']);
  assert.equal(doc.querySelector('#staff-access-view').hidden,false,'staff can open the directory from its URL');
  assert.equal(doc.querySelector('#staff-access-open-add').hidden,true);
  doc.querySelector('[data-view=applications]').click();await flush();assert.equal(doc.querySelector('#applications-view').hidden,false);
  assert.equal(doc.querySelector('#dashboard-title').textContent,'Your assigned cases');
  doc.querySelector('.application-row').click();await flush();
  assert.deepEqual(['#staff-status-form','#tab-notes','#trash-case','#assign-to-me','#case-assignee-field'].map(selector=>doc.querySelector(selector).hidden),[false,false,true,true,true]);
  w.confirm=()=>true;doc.querySelector('#trash-case').click();doc.querySelector('#assign-to-me').click();await flush();
  assert.equal(calls.some(call=>call.name==='gary_trash_record'||call.table==='gary_applications'&&call.operation==='update'),false,'hidden controls cannot trash or reassign');
 }finally{env.dom.window.close()}
 env=await portalEnvironment('staff',url,stubCms,{member:true,operations:'manager',cms:'publisher'});
 try{
  await signIn(env);const {doc,w,calls,application}=env;
  assert.deepEqual(visible(doc),['[data-view=applications]','#customers-nav','#inbox-nav','#cms-nav','#staff-access-nav']);assert.equal(doc.querySelector('#dashboard-title').textContent,'All applications');
  assert.equal(doc.querySelector('#staff-access-view').hidden,false);
  doc.querySelector('#news-guides-nav').click();await flush();
  assert.equal(doc.querySelector('#news-guides-view').hidden,false);
  doc.querySelector('[data-view=applications]').click();await flush();
  doc.querySelector('.application-row').click();await flush();
  assert.deepEqual(['#trash-case','#assign-to-me','#case-assignee-field'].map(selector=>doc.querySelector(selector).hidden),[true,false,false]);
  assert.equal(doc.querySelector('#case-assignee').options[0].value,'');
  const editControls=['#edit-application','#staff-status-form','#case-intake-form'];
  assert.ok(editControls.every(selector=>doc.querySelector(selector).hidden),'unassigned case content is view only');
  doc.querySelector('#edit-application').click();
  doc.querySelector('#staff-status-form').dispatchEvent(new w.Event('submit',{cancelable:true}));
  assert.equal(doc.querySelector('#request-dialog').open,false);
  assert.equal(calls.some(call=>call.operation==='update'&&call.table==='gary_applications'),false);
  application.assigned_staff_id='customer-id';
  doc.querySelector('#refresh-messages').click();await flush();
  assert.ok(editControls.every(selector=>!doc.querySelector(selector).hidden),'assigned case content can be edited');
 }finally{env.dom.window.close()}
 env=await portalEnvironment('staff',url,stubCms,{member:true,operations:null,cms:'admin'});
 try{
  await signIn(env);const {doc,calls}=env;
  assert.deepEqual(visible(doc),['#cms-nav','#trash-nav','#staff-access-nav']);assert.equal(doc.querySelector('#staff-access-view').hidden,false);assert.ok(calls.some(call=>call.name==='gary_staff_access_list'));
  assert.equal(calls.some(call=>call.table==='gary_applications'),false,'CMS-only members never query cases');
  doc.querySelector('#trash-nav').click();await flush();assert.deepEqual([...doc.querySelectorAll('#trash-tabs [role=tab]')].filter(tab=>!tab.hidden).map(tab=>tab.dataset.trashCategory),['','article','cms']);
 }finally{env.dom.window.close()}
 env=await portalEnvironment('staff','http://localhost:4173/portal.html?area=staff',stubCms,{member:true,operations:null,cms:null});
 try{
  await signIn(env);const {doc}=env;
  assert.deepEqual(visible(doc),['#staff-access-nav']);assert.equal(doc.querySelector('#profile-view').hidden,false);assert.equal(doc.querySelector('#staff-no-access').hidden,false);
 }finally{env.dom.window.close()}
});

test('Visa staff branches follow browser history and reveal the active route', {timeout:5000}, async()=>{
 let canLeave=true,consent=false,confirmations=0;
 const cms=()=>({enter(){},canLeave:()=>canLeave,async confirmLeave(){confirmations++;return consent},reset(){},translate(){}});
 const {w,doc,dom}=await portalEnvironment('staff','http://localhost:4173/portal.html?area=staff&view=applications',cms);
 Object.defineProperty(w,'innerWidth',{value:1440,configurable:true});
 const $=selector=>doc.querySelector(selector);
 async function history(direction){
  const changed=new Promise(resolve=>w.addEventListener('popstate',resolve,{once:true}));
  w.history[direction]();await changed;await flush();
 }
 try{
  $('#auth-email').value='team@example.test';$('#auth-password').value='Password12345';
  $('#auth-form').dispatchEvent(new w.Event('submit',{cancelable:true}));await flush();
  const operations=$('[data-visa-group-toggle=operations]'),inbox=$('[data-view=inbox]');
  const marker=$('.workspace-nav .branched-menu__marker');
  inbox.click();await flush();
  assert.equal(new URL(w.location.href).searchParams.get('view'),'inbox');
  $('[data-view=cms]').click();await flush();
  assert.equal(new URL(w.location.href).searchParams.get('view'),'cms');
  operations.click();assert.equal(operations.getAttribute('aria-expanded'),'false');
  canLeave=false;
  await history('back');
  assert.equal(new URL(w.location.href).searchParams.get('view'),'cms');
  assert.equal($('[data-view=cms]').getAttribute('aria-current'),'page');
  consent=true;await history('back');
  assert.equal(confirmations,2);
  canLeave=true;
  assert.equal($('#inbox-view').hidden,false);
  assert.equal(operations.getAttribute('aria-expanded'),'true');
  assert.equal(inbox.getAttribute('aria-current'),'page');
  assert.equal($('.workspace-nav .branched-menu__marker'),marker);
  await history('forward');
  assert.equal($('#cms-view').hidden,false);
  assert.equal($('[data-view=cms]').getAttribute('aria-current'),'page');
  const administration=$('[data-visa-nav-group=administration]');
  const profile=administration.querySelector('[data-view=profile]');
  profile.click();await flush();
  assert.equal(new URL(w.location.href).searchParams.get('view'),'profile');
  assert.equal(profile.getAttribute('aria-current'),'page');
  assert.equal($('.workspace-nav [aria-current=page]'),profile);
  assert.equal(administration.dataset.active,'true');
  await history('back');
  assert.equal(profile.hasAttribute('aria-current'),false);
  assert.equal($('[data-view=cms]').getAttribute('aria-current'),'page');
 }finally{dom.window.close();}
});

test('customer sessions cannot open Trash or delete a visa case through hidden controls',async()=>{
 const {dom,w,doc,calls}=await portalEnvironment('customer');
 try{
  doc.querySelector('#auth-email').value='customer@example.test';doc.querySelector('#auth-password').value='Password12345';doc.querySelector('#auth-form').dispatchEvent(new w.Event('submit',{cancelable:true}));await flush();
  assert.equal(doc.querySelector('#trash-nav').hidden,true);doc.querySelector('#trash-nav').click();assert.equal(doc.querySelector('#trash-view').hidden,true);
  doc.querySelector('.application-row').click();await flush();assert.equal(doc.querySelector('#trash-case').hidden,true);doc.querySelector('#trash-case').click();await flush();
  assert.equal(calls.some(call=>['gary_trash_record','gary_trash_directory'].includes(call.name)),false);
 }finally{dom.window.close()}
});

async function casePortal(t){
 const env=await portalEnvironment('staff','http://localhost:4173/portal.html?area=staff&view=applications',undefined,{member:true,operations:'staff',cms:null});
 const {doc,w,application}=env;
 t.after(()=>env.dom.window.close());
 const q=selector=>doc.querySelector(selector);
 const submit=selector=>q(selector).dispatchEvent(new w.Event('submit',{cancelable:true,bubbles:true}));
 q('#auth-email').value='staff@example.test';q('#auth-password').value='TestPassword123';submit('#auth-form');await flush();
 async function open(number){
  if(q('#case-dialog').open)q('[data-close="case-dialog"]').click();
  application.id='12345678-0000-4000-8000-'+String(number).padStart(12,'0');
  application.subject='Case '+number;
  const row=q('.application-row');row.dataset.case=application.id;row.click();await flush();
  assert.equal(q('#case-title').textContent,application.subject);
 }
 return {...env,q,submit,open,db:w.__backend.db};
}

test('case drafts and file controls stay isolated across switches and a delayed send',async t=>{
 const {q,open,submit,db,calls,application}=await casePortal(t);
 await open(1);const firstId=application.id;
 q('#message-body').value='First message';q('#note-body').value='First note';
 let resets=0;q('#document-form').addEventListener('reset',()=>resets++);
 await open(2);
 assert.equal(resets,1);assert.equal(q('#message-body').value,'');assert.equal(q('#note-body').value,'');
 q('#message-body').value='Second message';q('#note-body').value='Second note';
 await open(1);
 assert.equal(q('#message-body').value,'First message');assert.equal(q('#note-body').value,'First note');
 const from=db.from;let release;
 db.from=table=>{
  const query=from(table);
  if(table==='gary_messages')query.single=()=>new Promise(resolve=>{release=()=>resolve({data:{id:'saved'}})});
  return query;
 };
 submit('#message-form');await open(2);release();await flush();
 assert.equal(q('#message-body').value,'Second message');assert.equal(q('#note-body').value,'Second note');
 assert.equal(calls.find(call=>call.table==='gary_messages').values.application_id,firstId);
 await open(1);
 assert.equal(q('#message-body').value,'');assert.equal(q('#note-body').value,'First note');
 q('#message-body').value='Sending';submit('#message-form');q('#message-body').value='Newer edits';release();await flush();
 assert.equal(q('#message-body').value,'Newer edits');
});

test('case writes survive a failed refresh and the retry only reads',async t=>{
 const {q,open,submit,db,calls,w}=await casePortal(t);
 await open(1);
 const from=db.from;let fail=false;
 db.from=table=>fail&&table==='gary_application_events'?{
  select(){return this},eq(){return this},order(){return this},error:new Error('read failed')
 }:from(table);
 // Null means the database keeps new documents in Supabase.
 const rpc=db.rpc;db.rpc=async(name,args)=>name==='gary_reserve_document'?{data:null}:rpc(name,args);
 db.storage.from=()=>({upload:async()=>({data:{}})});
 for(const kind of ['message','note','document']){
  if(kind==='document'){
   const field=q('#document-file');field.required=false;
   Object.defineProperty(field,'files',{value:[new w.File(['test'],'stub.pdf',{type:'application/pdf'})]});
  }else q('#'+kind+'-body').value='Test '+kind;
  const count=()=>calls.filter(call=>call.operation==='insert').length;
  const before=count();fail=true;submit('#'+kind+'-form');await flush();
  assert.equal(count(),before+1);
  assert.equal(q('#case-feedback').textContent,portalCopy.en.caseSavedRefreshFailed);
  assert.equal(q('#retry-case-refresh').hidden,false);
  fail=false;q('#retry-case-refresh').click();await flush();
  assert.equal(count(),before+1);assert.equal(q('#retry-case-refresh').hidden,true);
  assert.equal(q('#case-feedback').textContent,'');
 }
});

test('case history pages older documents and private notes with equal timestamps and opens the oldest file',async t=>{
 const {q,open,db,w,doc}=await casePortal(t),from=db.from;
 const rows=Array.from({length:101},(_,i)=>({id:String(101-i).padStart(3,'0'),object_path:'item-'+i,file_name:'File '+i,body:'Note '+i,created_at:'2026-10-01T00:00:00Z',size_bytes:1234}));
 const requests=[];
 db.from=table=>{
  if(!['gary_documents','gary_staff_notes'].includes(table))return from(table);
  const item={order:[],table};requests.push(item);
  return {select(){return this},eq(){return this},order(key,options){item.order.push([key,options.ascending]);return this},
   or(cursor){item.cursor=cursor;return this},
   limit(n){const page=item.cursor?rows.slice(100):rows;return {data:page.slice(0,n),count:page.length}}};
 };
 await open(1);
 for(const kind of ['documents','notes']){
  const more=q('#case-more-'+kind);assert.equal(more.hidden,false);more.click();await flush();assert.equal(more.hidden,true);
 }
 assert.equal(requests.length,4);
 for(const request of requests)assert.deepEqual(request.order,[['created_at',false],['id',false]]);
 for(const request of requests.slice(2))assert.equal(request.cursor,'created_at.lt.2026-10-01T00:00:00Z,and(created_at.eq.2026-10-01T00:00:00Z,id.lt.002)');
 assert.deepEqual([...doc.querySelectorAll('#case-document-list [data-document]')].map(b=>b.dataset.document),rows.map(r=>r.id));
 assert.deepEqual([...doc.querySelectorAll('#case-note-list article p')].map(p=>p.textContent),rows.map(r=>r.body));
 let opened;
 w.open=()=>null;db.storage.from=()=>({createSignedUrl:async path=>{opened=path;return {data:{signedUrl:'https://example.supabase.co/fixture'}}}});
 q('[data-document="001"]').click();await flush();assert.equal(opened,'item-100');
});

test('Visa token-hash password recovery requires confirmation and a verified recovery session',async()=>{
 const operations=[];
 const env=await portalEnvironment('customer','https://visa.garyagency.com/portal.html?flow=recovery#token_hash=fixture&type=recovery',undefined,undefined,{
  verifyOtp:async input=>{operations.push(['verify',input]);return {data:{session:{user:{id:'candidate-id'}}},error:null};},
  updateUser:async input=>{operations.push(['update',input]);return {error:null};},
  signOut:async input=>{operations.push(['signout',input]);return {error:null};}
 });
 try{
  const {w,doc}=env;
  const submit=async()=>{doc.querySelector('#auth-form').dispatchEvent(new w.Event('submit',{cancelable:true}));await flush();};
  assert.match(doc.querySelector('#auth-submit-label').textContent,/Continue password reset/);
  assert.equal(doc.querySelector('#password-field').hidden,true);
  assert.equal(w.location.hash,'');
  assert.deepEqual(operations,[]);
  await submit();
  assert.equal(operations[0][0],'verify');
  assert.equal(operations[0][1].token_hash,'fixture');
  assert.equal(operations[0][1].type,'recovery');
  assert.equal(doc.querySelector('#password-field').hidden,false);
  const password=doc.querySelector('#auth-password'),confirmation=doc.querySelector('#auth-confirm-password');
  const reveal=doc.querySelector('#toggle-password'),revealConfirmation=doc.querySelector('#toggle-confirm-password');
  assert.equal(doc.querySelector('#confirm-password-field').hidden,false);
  assert.equal(confirmation.required,true);
  assert.equal(confirmation.disabled,false);
  assert.equal(password.autocomplete,'new-password');
  assert.equal(confirmation.autocomplete,'new-password');
  assert.equal(doc.querySelector('#signout').hidden,true);
  password.value='NewFixturePassword123';
  await submit();
  assert.deepEqual(operations.map(row=>row[0]),['verify'],'confirmation is required');
  confirmation.value='DifferentFixturePassword123';
  reveal.click();
  assert.equal(password.type,'text');
  assert.equal(confirmation.type,'password');
  assert.equal(reveal.getAttribute('aria-pressed'),'true');
  assert.equal(reveal.getAttribute('aria-label'),'Hide password');
  revealConfirmation.click();
  assert.equal(confirmation.type,'text');
  assert.equal(revealConfirmation.getAttribute('aria-pressed'),'true');
  assert.equal(revealConfirmation.getAttribute('aria-label'),'Hide confirmation password');
  assert.equal(password.value,'NewFixturePassword123');
  assert.equal(confirmation.value,'DifferentFixturePassword123');
  reveal.click();revealConfirmation.click();
  assert.equal(password.type,'password');
  assert.equal(confirmation.type,'password');
  assert.deepEqual(operations.map(row=>row[0]),['verify'],'visibility controls do not submit the form');
  await submit();
  assert.deepEqual(operations.map(row=>row[0]),['verify'],'mismatched passwords must not call updateUser');
  assert.equal(doc.querySelector('#confirm-password-error').hidden,false);
  assert.equal(confirmation.getAttribute('aria-invalid'),'true');
  assert.equal(doc.activeElement,confirmation);
  confirmation.value=password.value;
  confirmation.dispatchEvent(new w.Event('input',{bubbles:true}));
  assert.equal(doc.querySelector('#confirm-password-error').hidden,true);
  await submit();
  assert.deepEqual(operations.map(row=>row[0]),['verify','update','signout']);
  assert.equal(doc.querySelector('#auth-submit-label').textContent,'Sign in');
  assert.equal(doc.querySelector('#confirm-password-field').hidden,true);
  assert.equal(confirmation.disabled,true);
  assert.equal(confirmation.value,'');
  assert.equal(password.value,'');
  assert.equal(password.type,'password');
  assert.equal(confirmation.type,'password');
 }finally{env.dom.window.close();}
});

test('Visa expired recovery link displays reset guidance even with a persisted session',async()=>{
 const env=await portalEnvironment('customer','https://visa.garyagency.com/portal.html?flow=recovery#error=access_denied&error_code=otp_expired',undefined,undefined,{
  getSession:async()=>({data:{session:{user:{id:'existing-user'}}},error:null})
 });
 try{
  assert.match(env.doc.querySelector('#auth-notice').textContent,/expired|invalid/i);
  assert.equal(env.doc.querySelector('#password-field').hidden,true);
  assert.equal(env.doc.body.dataset.role,undefined);
  assert.equal(env.w.location.hash,'');
 }finally{env.dom.window.close();}
});

test('Visa staff password reset preserves staff portal through the email link and return to sign-in',async()=>{
 const requests=[];
 const env=await portalEnvironment('staff','https://visa.garyagency.com/portal.html',undefined,undefined,{
  resetPasswordForEmail:async (email,options)=>{requests.push({email,...options});return {data:{},error:null};}
 });
 try{
  const {w,doc}=env;
  doc.querySelector('[data-area=staff]').click();
  assert.equal(new URL(w.location.href).searchParams.get('area'),'staff');
  doc.querySelector('#forgot-password').click();
  doc.querySelector('#auth-email').value='staff@example.test';
  doc.querySelector('#auth-form').dispatchEvent(new w.Event('submit',{cancelable:true}));
  await flush();
  assert.equal(requests[0].redirectTo,'https://visa.garyagency.com/portal.html?flow=recovery&area=staff');
 }finally{env.dom.window.close();}
 const recovery=await portalEnvironment('staff',requests[0].redirectTo+'#token_hash=fixture&type=recovery',undefined,undefined,{
  verifyOtp:async()=>({data:{session:{user:{id:'staff-id'}}},error:null}),
  updateUser:async()=>({error:null}),
  signOut:async()=>({error:null})
 });
 try{
  const {w,doc}=recovery;
  const submit=async()=>{doc.querySelector('#auth-form').dispatchEvent(new w.Event('submit',{cancelable:true}));await flush();};
  assert.equal(doc.querySelector('.portal-area-switch').hidden,true);
  assert.match(doc.querySelector('#auth-eyebrow').textContent,/STAFF ACCOUNT SECURITY/);
  assert.equal(doc.querySelector('#auth-submit').hasAttribute('data-button-variant'),false);
  assert.equal(doc.querySelector('#back-signin').textContent,'Back to staff sign in');
  assert.match(doc.title,/Reset Password/);
  await submit();
  assert.equal(doc.querySelector('#signout').hidden,true);
  doc.querySelector('#auth-password').value='NewFixturePassword123';
  doc.querySelector('#auth-confirm-password').value='NewFixturePassword123';
  await submit();
  assert.equal(doc.querySelector('[data-area=staff]').getAttribute('aria-pressed'),'true');
  assert.equal(doc.querySelector('.portal-area-switch').hidden,false);
  assert.equal(new URL(w.location.href).searchParams.get('area'),'staff');
  assert.match(doc.title,/Staff Sign In/);
 }finally{recovery.dom.window.close();}
});

test('Visa reset rate-limit message includes the server retry interval',async()=>{
 const env=await portalEnvironment('staff','https://visa.garyagency.com/portal.html?area=staff',undefined,undefined,{
  resetPasswordForEmail:async()=>({data:null,error:{status:429,code:'over_email_send_rate_limit',message:'For security purposes, you can only request this after 47 seconds.'}})
 });
 try{
  const {w,doc}=env;
  doc.querySelector('#forgot-password').click();
  doc.querySelector('#auth-email').value='staff@example.test';
  doc.querySelector('#auth-form').dispatchEvent(new w.Event('submit',{cancelable:true}));
  await flush();
  assert.match(doc.querySelector('#auth-notice').textContent,/47 seconds/);
  assert.equal(doc.querySelector('#auth-notice').classList.contains('error'),true);
 }finally{env.dom.window.close();}
});
