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
test('Public site filters, translates, recommends services and safely prepares enquiries',async()=>{
 const html=await readFile(new URL('../dist/index.html',import.meta.url),'utf8');const dom=environment(html);const w=dom.window,doc=w.document;
 const bundle=await build({entryPoints:['dist/app.js'],bundle:true,write:false,format:'iife',platform:'browser'});w.eval(bundle.outputFiles[0].text);
 doc.querySelector('[data-filter=settle]').click();assert.equal(doc.querySelectorAll('.service-card:not([hidden])').length,2);assert.ok(doc.querySelector('.service-card[data-service=visa]').hidden);
 doc.querySelector('[data-lang=vi]').click();assert.equal(doc.documentElement.lang,'vi');assert.equal(doc.querySelector('#hero-title').textContent,'Hành trình mới bắt đầu từ đây.');assert.equal(doc.querySelector('#enquiry-name').placeholder,'Chúng tôi nên gọi bạn là gì?');
 doc.querySelector('#finder-goal').value='work';doc.querySelector('#finder-form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));assert.ok(!doc.querySelector('#finder-result').hidden);doc.querySelector('#finder-result button').click();assert.equal(doc.querySelector('#service-dialog-title').textContent,'Giấy phép lao động');assert.ok(doc.querySelector('#service-dialog').open);
 doc.querySelector('#service-enquire').click();assert.equal(doc.querySelector('#enquiry-service').value,'work');assert.equal(doc.querySelector('#service-dialog').open,false);
 doc.querySelector('[data-lang=en]').click();doc.querySelector('#enquiry-name').value='Alex';doc.querySelector('#enquiry-message').value='<img src=x onerror=alert(1)> & a question';doc.querySelector('#enquiry-form').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));assert.ok(doc.querySelector('#enquiry-dialog').open);assert.match(doc.querySelector('#enquiry-preview').textContent,/My name is Alex/);assert.equal(doc.querySelector('#enquiry-preview img'),null,'enquiry content never becomes HTML');
 let copied='';Object.defineProperty(w.navigator,'clipboard',{value:{writeText:async text=>{copied=text}}});doc.querySelector('#copy-enquiry').click();await flush();assert.match(copied,/Work permits/);assert.match(doc.querySelector('#copy-status').textContent,/copied/);
 doc.querySelector('[data-close-dialog=enquiry-dialog]').click();assert.equal(doc.body.classList.contains('dialog-open'),false);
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

async function portalEnvironment(role='customer',url='http://localhost:4173/portal.html',cmsFactory=createAgencyCms,access=role==='staff'?{member:true,operations:'admin',cms:'admin'}:{member:false,operations:null,cms:null}){
 const html=await readFile(new URL('../dist/portal.html',import.meta.url),'utf8');const dom=environment(html,url);mountStaffSidebar(dom.window.document);const w=dom.window;const calls=[];const profile={id:'customer-id',full_name:'Alex Customer',contact_email:'alex@example.test',phone:'',nationality:'',preferred_language:'en'};
 bindFeedbackDom(w);
 w.createProfileAvatar=createProfileAvatar;
 w.accountRoleLabel=accountRoleLabel;w.mountAccountMenu=mountAccountMenu;
 const application={id:'12345678-0000-4000-8000-000000000001',customer_id:'customer-id',service:'visa',subject:'A real service request',details:'Customer plans',status:'submitted',created_at:'2026-10-20T10:00:00Z',updated_at:'2026-10-20T10:00:00Z',assigned_staff_id:null};
 class Query{
  constructor(table){this.table=table;this.operation='select';this.singleRow=false;this.options={}}
  select(columns,options){this.options=options??{};return this}eq(){return this}in(){return this}ilike(){return this}order(){return this}range(){return this}limit(){return this}single(){this.singleRow=true;return this}maybeSingle(){this.singleRow=true;return this}
  insert(values){this.operation='insert';this.values=values;calls.push({table:this.table,operation:'insert',values});return this}update(values){this.operation='update';this.values=values;calls.push({table:this.table,operation:'update',values});return this}
  then(resolve,reject){let data=[];if(this.table==='gary_applications')data=this.singleRow?{...application,...this.values}:application.deleted_at?[]:[application];if(this.table==='gary_profiles')data=this.singleRow?profile:[profile];if(this.table==='gary_application_events')data=[{id:'event-1',status:'submitted',created_at:application.created_at}];return Promise.resolve({data:this.options.head?null:data,error:null,count:this.table==='gary_applications'?(application.deleted_at?0:1):0}).then(resolve,reject)}
 }
 const auth={getSession:async()=>({data:{session:null},error:null}),onAuthStateChange:()=>{},getUser:async()=>({data:{user:{id:'customer-id',email:'alex@example.test',user_metadata:{full_name:'Alex Customer'}}},error:null}),signInWithPassword:async values=>{calls.push({operation:'signin',values});return {data:{session:{}},error:null}},signUp:async values=>{calls.push({operation:'signup',values});return {data:{session:null},error:null}},signOut:async()=>({error:null})};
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
test('Visa staff account menu opens the permitted dashboard and profile from the mobile drawer', async () => {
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
  assert.equal(root.parentElement,doc.querySelector('.visa-staff-sidebar'));
  assert.ok(trigger.querySelector('.visa-account-avatar'));
  assert.equal(trigger.querySelector('.visa-account-label').textContent,'Alex Customer');
  assert.ok(trigger.querySelector('svg'));
  assert.equal(doc.querySelector('#customer-sidebar-user').hidden,true);
  const administration=doc.querySelector('[data-visa-nav-group=administration]');
  assert.equal(administration.hidden,false);
  assert.equal(administration.querySelector('[data-view=staff-access]').hidden,true);
  assert.equal(administration.querySelector('[data-view=profile]').getAttribute('aria-current'),'page');
  doc.querySelector('#visa-mobile-nav-trigger').click();
  trigger.click();
  assert.equal(profile.getAttribute('aria-current'), 'page');
  dashboard.click();
  await flush();
  assert.equal(doc.querySelector('#news-guides-view').hidden, false);
  assert.equal(doc.querySelector('#news-guides-nav').classList.contains('active'), true);
  assert.equal(doc.querySelector('#visa-mobile-nav').open, false);
  assert.equal(dashboard.getAttribute('aria-current'), 'page');
  doc.querySelector('#visa-mobile-nav-trigger').click();
  trigger.click();
  profile.click();
  await flush();
  assert.equal(doc.querySelector('#profile-view').hidden, false);
  assert.equal(doc.activeElement, doc.querySelector('#profile-title'));
  doc.querySelector('#visa-mobile-nav-trigger').click();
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
 const {dom,w,doc,calls}=await portalEnvironment();doc.querySelector('#auth-email').value='alex@example.test';doc.querySelector('#auth-password').value='Asecurepassword123';doc.querySelector('#auth-form').dispatchEvent(new w.Event('submit',{cancelable:true}));await flush();assert.equal(doc.querySelector('#workspace').hidden,false);assert.equal(doc.querySelector('#customers-nav').hidden,true);assert.equal(doc.querySelector('#new-application').hidden,false);assert.equal(doc.querySelector('#user-display-name').textContent,'Alex Customer');doc.querySelector('#new-application').click();doc.querySelector('#request-service').value='work';doc.querySelector('#request-subject').value='My work permit';doc.querySelector('#request-details').value='A new teaching position';doc.querySelector('#request-form').dispatchEvent(new w.Event('submit',{cancelable:true}));await flush();const call=calls.find(call=>call.table==='gary_applications'&&call.operation==='insert');assert.ok(call);assert.deepEqual(Object.keys(call.values).sort(),['details','service','subject']);assert.equal(doc.querySelector('#tab-notes').hidden,true);assert.equal(doc.querySelector('#staff-status-form').hidden,true);doc.querySelector('[data-language=vi]').click();assert.equal(doc.documentElement.lang,'vi');assert.equal(doc.querySelector('#dashboard-title').textContent,'Hồ sơ của bạn');doc.querySelector('#signout').click();await flush();assert.equal(doc.querySelector('#workspace').hidden,true);assert.equal(doc.querySelector('#applications-list').children.length,0);assert.equal(doc.querySelector('#case-title').textContent,'');dom.window.close();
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
 assert.ok(summary.querySelector('svg').childElementCount>0);assert.notEqual(menu.querySelector('nav').id,doc.querySelector('.mobile-app-services nav').id);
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
 assert.equal(doc.querySelector('.mobile-app-services [data-gary=label]').textContent,'Dịch Vụ Khác');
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
test('Shared menu activates only when ready, follows language and keeps a usable menu after network failure',async()=>{
 const apps=await build({entryPoints:['dist/gary-apps.js'],bundle:true,write:false,format:'iife',platform:'browser',plugins:[{
  name:'shared-menu-contract',setup(builder){
   builder.onResolve({filter:/gary-apps-client\.js$/},()=>({path:'test-shared-client',namespace:'test'}));
   builder.onLoad({filter:/.*/,namespace:'test'},()=>({contents:'export const connectGaryApps = (...args) => globalThis.__connectGaryApps(...args);',loader:'js'}));
  }
 }]});
 for(const page of ['index.html','portal.html']){
  const html=await readFile(new URL(`../dist/${page}`,import.meta.url),'utf8');const dom=environment(html);const w=dom.window,doc=w.document,connections=[];
  w.__connectGaryApps=(target,props,options)=>{const updates=[];connections.push({target,props,options,updates});return {update(next){updates.push(next)},unmount(){}}};
  w.eval(apps.outputFiles[0].text);
  assert.equal(connections.length,page==='index.html'?2:1);
  for(const entry of connections){
   const fallback=entry.target.previousElementSibling;
   assert.equal(entry.props.kind,'menu');assert.equal(entry.props.currentApp,'visa');assert.equal(entry.props.language,'en');
   assert.equal(fallback.hidden,false,'local menu remains usable before remote success');assert.equal(entry.target.hidden,true);
   assert.ok(fallback.closest('[data-gary-apps]'),'stable integration wrapper remains');
   entry.options.onError(new Error('shared host unavailable'));
   assert.equal(fallback.hidden,false);assert.equal(entry.target.hidden,true);
   fallback.open=true;assert.equal(entry.options.isBusy(),true);fallback.open=false;
   entry.options.onReady();assert.equal(fallback.hidden,true);assert.equal(entry.target.hidden,false);
  }
  doc.documentElement.lang='vi';doc.dispatchEvent(new w.CustomEvent('gary:language'));
  for(const entry of connections){
   assert.equal(entry.updates.at(-1).language,'vi');
   entry.options.onError(new Error('shared host unavailable'));
   assert.equal(entry.target.hidden,false,'failed refresh retains the shared menu');assert.equal(entry.target.previousElementSibling.hidden,true);
   assert.equal(entry.target.previousElementSibling.querySelector('[data-gary=label]').textContent,'Dịch Vụ Khác');
  }
  const policy=doc.querySelector('meta[http-equiv=Content-Security-Policy]').content;
  for(const directive of ['script-src','style-src','connect-src'])assert.ok(policy.split(';').find(value=>value.trim().startsWith(directive)).includes('https://garyhome.vn'));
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
  assert.deepEqual(visible(doc),['[data-view=applications]','#customers-nav','#inbox-nav']);assert.equal(doc.querySelector('#applications-view').hidden,false,'Staff cannot open Staff Management from the URL');
  assert.equal(doc.querySelector('#dashboard-title').textContent,'Your assigned cases');
  doc.querySelector('.application-row').click();await flush();
  assert.deepEqual(['#staff-status-form','#tab-notes','#trash-case','#assign-to-me','#case-assignee-field'].map(selector=>doc.querySelector(selector).hidden),[false,false,true,true,true]);
  w.confirm=()=>true;doc.querySelector('#trash-case').click();doc.querySelector('#assign-to-me').click();await flush();
  assert.equal(calls.some(call=>call.name==='gary_trash_record'||call.table==='gary_applications'&&call.operation==='update'),false,'hidden controls cannot trash or reassign');
 }finally{env.dom.window.close()}
 env=await portalEnvironment('staff',url,stubCms,{member:true,operations:'manager',cms:'publisher'});
 try{
  await signIn(env);const {doc,w,calls,application}=env;
  assert.deepEqual(visible(doc),['[data-view=applications]','#customers-nav','#inbox-nav','#cms-nav']);assert.equal(doc.querySelector('#dashboard-title').textContent,'All applications');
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
  assert.deepEqual(visible(doc),[]);assert.equal(doc.querySelector('#profile-view').hidden,false);assert.equal(doc.querySelector('#staff-no-access').hidden,false);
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
