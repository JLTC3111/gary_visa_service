import {workspaceUI} from './workspace-ui.js';
import {visitorName} from './visitor-name.js';
import {mergeMessages,chatErrorKey} from './chat-data.js';
import {createLiveRoom,createSupportWatch,liveTimeLeft,isChatSetupError} from './live-chat.js';
import {age,inboxRows,isUnread,joined,linkParts,mailLink,sameDay,searchFilter,teamWroteLast,wait,waitingSince} from './inbox-data.js';
import {inboxCopy,quickReplies} from './inbox-copy.js';

const pageSize=20,batch=100;
// What the list and the open conversation show. Nothing else is loaded, to keep database traffic low.
const columns='id,contact_id,customer_id,visitor_name,visitor_email,status,assigned_staff_id,created_at,last_message_at,last_message_preview,last_customer_message_at,last_staff_message_at,staff_last_read_at';

export function createInbox({db,doc,t,isStaff,canAssign=isStaff,canGoOnline=isStaff,getUser,getRoster,openContact,notify=()=>{}}){
 const {$,el,button,notice,date,run,staffOptions,take}=workspaceUI(doc,t),win=doc.defaultView;
 const s={all:[],total:0,partial:false,limit:batch,view:'',matches:0,page:0,current:null,lastId:null,messages:[],more:false,roster:[],active:false,generation:0,request:0,openRequest:0,threadRequest:0,channel:null,drafts:new Map(),pending:new Map(),sending:false,rendered:'',available:false,wantsOnline:false,availabilityBusy:false,globalConnected:false,connectionStatus:'CONNECTING',connectionError:null,live:null,visitorUntil:0,typingUntil:0};
 let pollTimer,searchTimer,refreshTimer,typingTimer,visitorTimer,room,watch,feedbackKey='',availabilityQueue=Promise.resolve();
 const feedback=(key,error=false)=>{feedbackKey=key;notice('#inbox-feedback',key,error)};
 function rememberDraft(){if(s.current)s.drafts.set(s.current.id,$('#inbox-reply').value)}
 const reload=()=>loadQueue().catch(()=>notice('#inbox-notice','chatLoadError',true));
 const language=()=>doc.documentElement.lang==='vi'?'vi':'en',copy=()=>inboxCopy[language()];
 // Changes a part of the page only when it is different, so a refresh does not take away focus or a click.
 const fill=(node,children)=>{const next=el('div',{},children);if(node.innerHTML!==next.innerHTML)node.replaceChildren(...next.childNodes)};
 const emailLink=email=>el('a',{href:mailLink(email)},email);
 function fillRow(row,chat){
  const c=copy(),selected=s.current?.id===chat.id,unread=isUnread(chat),waited=wait(chat),draft=selected?'':(s.drafts.get(chat.id)||'').trim().slice(0,140),owner=canAssign()&&chat.assigned_staff_id;
  const minutes=Math.max(0,Math.floor((Date.now()-new Date(chat.last_message_at))/60000));
  row.dataset.chatId=chat.id;row.className=`inbox-row${selected?' selected':''}${unread?' unread':''}`;row.setAttribute('aria-pressed',String(selected));
  fill(row,[
   el('span',{class:'inbox-row-heading'},[el('strong',{},visitorName(chat.visitor_name,t)),el('time',{datetime:chat.last_message_at,title:date(chat.last_message_at)},minutes<1?c.now:minutes<7*24*60?age(minutes,language()):date(chat.last_message_at,false))]),
   el('span',{class:'inbox-preview'},draft?[el('b',{class:'inbox-draft'},c.draft),draft]:[teamWroteLast(chat)?el('b',{},c.team):null,chat.last_message_preview]),
   el('span',{class:'inbox-row-meta'},[
    waited?el('span',{class:'inbox-wait','data-level':waited.level},`${c.waited} ${age(waited.minutes,language())}`):null,
    unread?el('span',{class:'unread-marker'},c.unread):null,
    el('span',{},t(chat.customer_id?'chatCustomer':'chatVisitor')),
    owner?el('span',{},c.owner+(owner===getUser()?.id?c.you:s.roster.find(person=>person.user_id===owner)?.display_name||t('chatTeam'))):null
   ])
  ]);
 }
 function renderQueue(){
  if(!isStaff())return;const c=copy(),list=$('#inbox-list'),search=$('#inbox-search').value.trim(),more=s.total>s.all.length;
  const rows=inboxRows(s.all,{view:s.view,search,me:getUser()?.id,keep:s.current?.id,name:chat=>visitorName(chat.visitor_name,t)});
  s.matches=rows.length;s.page=Math.min(s.page,Math.max(0,Math.ceil(rows.length/pageSize)-1));const start=s.page*pageSize,end=Math.min(rows.length,start+pageSize);
  const known=new Map([...list.children].map(node=>[node.dataset.chatId,node])),focused=list.contains(doc.activeElement)?doc.activeElement:null;
  const nodes=rows.slice(start,end).map(chat=>{const row=known.get(chat.id)||button('',()=>open(chat.id),'inbox-row');fillRow(row,chat);return row});
  if(!nodes.length){
   const empty=known.get('')||el('div',{class:'empty-state inbox-empty','data-chat-id':''});nodes.push(empty);
   fill(empty,s.all.length||search?[el('h3',{},c.noMatch),button(c.showAll,showAll,'pagination-button')]:[el('h3',{},t('chatEmpty')),el('p',{},t('chatEmptyIntro'))]);
  }
  if(nodes.length!==list.children.length||nodes.some((node,index)=>node!==list.children[index])){list.replaceChildren(...nodes);if(focused&&list.contains(focused))focused.focus({preventScroll:true})}
  $('#inbox-page-summary').textContent=`${rows.length?start+1:0}–${end} ${t('of')} ${!more?rows.length:s.view?`${rows.length}+`:s.total}`;$('#inbox-previous').disabled=!s.page;$('#inbox-next').disabled=end>=rows.length&&!more;
  const unread=s.all.filter(isUnread).length,waiting=s.all.filter(chat=>waitingSince(chat)).length;
  for(const node of $('#inbox-views').children){const view=node.dataset.view,count={unread,waiting}[view];node.hidden=view==='mine'&&!canAssign();node.setAttribute('aria-pressed',String(s.view===view));fill(node,[`${c[view||'all']} `,count?el('span',{},count+(more?'+':'')):null])}
  const counts=c.counts(unread,waiting);if($('#inbox-counts').textContent!==counts)$('#inbox-counts').textContent=counts;
 }
 function show(view){s.view=view;s.page=0;$('#inbox-list').scrollTop=0;renderQueue()}
 function showAll(){$('#inbox-search').value='';show('');$('#inbox-views button').focus();if(s.partial)reload()}
 async function turn(step){
  if(step>0&&(s.page+2)*pageSize>s.matches&&s.total>s.all.length){s.limit+=batch;await loadQueue()}
  s.page=Math.max(0,s.page+step);$('#inbox-list').scrollTop=0;renderQueue();
 }
 // The newest conversations are searched and filtered here. When there are more of them, the server searches them all.
 async function loadQueue(){
  if(!isStaff()||!s.active)return;const generation=s.generation,request=++s.request,status=$('#inbox-status').value,search=$('#inbox-search').value.trim(),remote=s.partial&&!!search;
  let query=db.from('gary_chat_conversations').select(columns,{count:'exact'}).order('last_message_at',{ascending:false}).order('id',{ascending:false});if(status)query=query.eq('status',status);if(remote)query=query.or(searchFilter(search));
  const result=await query.range(0,s.limit-1);take(result);if(generation!==s.generation||request!==s.request||!isStaff()||!s.active)return;
  s.all=result.data||[];s.total=result.count??s.all.length;if(!remote){s.partial=s.total>s.all.length;if(s.partial&&search)return loadQueue()}
  const current=s.all.find(row=>row.id===s.current?.id);notice('#inbox-notice','');renderQueue();if(current){s.current=current;renderThread()}
 }
 // A phone shows either the list or the conversation. A wider screen shows both.
 function showPane(){const open=!!s.current;$('#inbox-conversation').hidden=!open;$('#inbox-placeholder').hidden=open;$('.chat-inbox').dataset.pane=open?'conversation':'list'}
 const nearEnd=list=>list.scrollHeight-list.scrollTop-list.clientHeight<100;
 function messageNodes(){
  const c=copy(),today=new Date(),yesterday=new Date(today),clock=new Intl.DateTimeFormat(language()==='vi'?'vi-VN':'en-GB',{hour:'2-digit',minute:'2-digit'});yesterday.setDate(today.getDate()-1);
  return s.messages.flatMap((message,index)=>{
   const previous=s.messages[index-1],own=message.sender_type==='staff',at=message.created_at,nodes=[];
   if(!previous||!sameDay(previous.created_at,at))nodes.push(el('p',{class:'message-day'},sameDay(at,today)?c.today:sameDay(at,yesterday)?c.yesterday:date(at,false)));
   nodes.push(el('article',{class:`message${own?' own':''}`,'data-message-id':message.id,'data-joined':joined(previous,message)?'':null},[
    el('p',{},linkParts(message.body).map(part=>typeof part==='string'?part:el('a',{href:part.href,...(part.href.startsWith('http')?{target:'_blank',rel:'noopener noreferrer nofollow'}:{})},part.text))),
    joined(message,s.messages[index+1])?null:el('small',{title:date(at)},`${t(own?'chatTeam':message.sender_type==='customer'?'customer':'chatVisitor')} · ${clock.format(new Date(at))}${own?' · '+t(s.live?.visitor_read_at&&new Date(s.live.visitor_read_at)>=new Date(at)?'chatSeen':'chatSent'):''}`)
   ]));
   return nodes;
  });
 }
 function renderThread({scroll=false,prepend=false}={}){
  if(!isStaff()||!s.current)return;const chat=s.current,me=getUser()?.id,list=$('#inbox-messages'),height=list.scrollHeight,top=list.scrollTop,follow=scroll||nearEnd(list);
  showPane();$('#inbox-name').textContent=visitorName(chat.visitor_name,t);$('#inbox-identity').textContent=t(chat.customer_id?'chatCustomer':'chatGuest');fill($('#inbox-email'),[chat.visitor_email?emailLink(chat.visitor_email):t('emailNotProvided')]);$('#inbox-resolve').textContent=t(chat.status==='resolved'?'chatReopen':'chatResolve');$('#inbox-resolve').dataset.buttonVariant=chat.status==='resolved'?'restore':'confirm';staffOptions($('#inbox-assignee'),s.roster,chat.assigned_staff_id);$('#inbox-assignee').disabled=!canAssign();
  $('#inbox-claim').hidden=!canAssign()||chat.status!=='open'||chat.assigned_staff_id===me||!s.roster.some(person=>person.user_id===me&&person.assignable!==false);
  const fingerprint=doc.documentElement.lang+new Date().toDateString()+s.messages.map(message=>message.id).join(',')+(s.live?.visitor_read_at||'');
  if(s.rendered!==fingerprint){list.replaceChildren(...messageNodes());s.rendered=fingerprint}
  renderPeer();$('#inbox-older').hidden=!s.more;if(prepend)list.scrollTop=top+(list.scrollHeight-height);else list.scrollTop=follow?list.scrollHeight:top;
  const last=s.messages.at(-1)?.id;if(follow)$('#inbox-latest').hidden=true;else if(s.lastId&&last!==s.lastId)$('#inbox-latest').hidden=false;s.lastId=last;
 }
 async function read({older=false,scroll=false}={}){
  const id=s.current?.id,generation=s.generation;if(!id||!isStaff()||!s.active)return;const request=++s.threadRequest;
  const oldest=older?s.messages[0]:null;const args={p_conversation_id:id,p_mark_read:!doc.hidden};if(oldest){args.p_before_at=oldest.created_at;args.p_before_id=oldest.id;args.p_mark_read=false}
  const data=take(await db.rpc('gary_read_chat',args));
  if(generation!==s.generation||request!==s.threadRequest||s.current?.id!==id||!isStaff()||!s.active)return;
  const incoming=data.messages||[],previous=s.messages.length;
  if(!older&&s.messages.length&&incoming.length===50&&!incoming.some(message=>s.messages.some(old=>old.id===message.id))){s.messages=[];s.more=data.has_more}
  s.messages=mergeMessages(s.messages,incoming);if(older||!previous)s.more=!!data.has_more;
  s.current.status=data.conversation.status;applyLive(data.live);if(!feedbackKey||['chatRefreshError','chatOlderError'].includes(feedbackKey))feedback('');renderThread({scroll,prepend:older});
 }
 // On a phone the conversation takes the place of the list, or is below it, so the page has to move to its start.
 function showThread(){const thread=$('.chat-thread');$('#inbox-name').focus({preventScroll:true});if(thread.offsetTop>$('.chat-queue').offsetTop)thread.scrollIntoView({block:'start'})}
 async function open(id){
  if(!isStaff())return;rememberDraft();const generation=s.generation,request=++s.openRequest;s.threadRequest++;feedback('');
  try{const chat=s.all.find(row=>row.id===id)||take(await db.from('gary_chat_conversations').select(columns).eq('id',id).single());if(generation!==s.generation||request!==s.openRequest||!isStaff()||!s.active)return;
   room?.close();s.current=chat;s.messages=[];s.more=false;s.live=null;s.visitorUntil=0;s.typingUntil=0;room=createLiveRoom({client:db,doc,id,staff:true,onChange:()=>read()});$('#inbox-quick').open=false;$('#inbox-reply').value=s.drafts.get(id)||'';renderQueue();renderThread({scroll:true});showThread();await read({scroll:true});await loadQueue();
  }catch(error){const key=isChatSetupError(error)?'liveSetupRequired':'chatUnavailable';if(generation===s.generation)s.current?feedback(key,true):notice('#inbox-notice',key,true)}
 }
 function closeThread(){
  const id=s.current?.id;rememberDraft();s.openRequest++;s.threadRequest++;room?.close();room=null;s.current=null;s.messages=[];s.rendered='';s.live=null;showPane();renderQueue();
  ([...$('#inbox-list').children].find(row=>row.dataset.chatId===id)||$('#inbox-views [aria-pressed=true]')).focus();
 }
 async function refresh(){if(!isStaff()||!s.active||doc.hidden)return;await Promise.all([reload(),s.current?read().catch(()=>feedback('chatRefreshError',true)):Promise.resolve()])}
 function renderAvailability(){
  const connecting=!s.globalConnected&&s.connectionStatus==='CONNECTING',failed=!s.globalConnected&&!connecting;
  const queue=canGoOnline();$('#staff-live-toggle').hidden=!queue;$('#staff-live-hint').textContent=t(queue?'staffAvailabilityHint':'staffAssignedChatsHint');
  $('#staff-live-label').textContent=t(!s.globalConnected?s.wantsOnline?'liveReconnecting':connecting?'liveConnecting':'liveDisconnected':s.available?'staffOnline':queue?'staffAway':'staffAssignedOnly');$('#staff-live-dot').classList.toggle('online',s.available&&s.globalConnected);$('#staff-live-toggle').textContent=t(s.wantsOnline?'goAway':'goOnline');$('#staff-live-toggle').setAttribute('aria-pressed',String(s.wantsOnline));$('#staff-live-toggle').disabled=s.availabilityBusy;
  const reason=String(s.connectionError?.message||'');let key='liveConnectionError';if(/PrivateOnly|public.*(?:disabled|not allowed)/i.test(reason))key='livePublicAccessRequired';else if(/RealtimeDisabledForTenant|Realtime was disabled/i.test(reason))key='liveServiceDisabled';else if(/jwt|token.*(?:expired|invalid)/i.test(reason))key='liveSessionError';
  $('#staff-live-connection').hidden=s.globalConnected||!s.active;$('#staff-live-connection-message').textContent=t(connecting?s.wantsOnline?'liveWaiting':'liveConnecting':key);$('#staff-live-retry').hidden=!failed;
  const detail=[s.connectionStatus,reason].filter(Boolean).join(': ').replace(/sb_(?:publishable|secret)_[A-Za-z0-9_-]+/g,'[redacted]').replace(/\beyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,'[redacted]').slice(0,600);
  $('#staff-live-error').textContent=failed?detail:'';$('#staff-live-details').hidden=!failed;
 }
 function renderPeer(){
  $('#inbox-visitor-status').textContent=t(s.visitorUntil>Date.now()?'visitorOnline':'visitorAway');$('#inbox-typing').hidden=s.typingUntil<=Date.now();$('#inbox-typing').textContent=t('visitorTyping');
  const c=copy(),email=s.current?.visitor_email;$('#inbox-away').hidden=!s.live||s.visitorUntil>Date.now();fill($('#inbox-away'),email?[`${c.awayEmail} `,emailLink(email)]:[c.awayNoEmail]);
 }
 function applyLive(live){if(!live)return;s.live=live;s.visitorUntil=Date.now()+liveTimeLeft(live.visitor_seen_at?new Date(new Date(live.visitor_seen_at).getTime()+45000).toISOString():null,live.server_time);s.typingUntil=Date.now()+liveTimeLeft(live.visitor_typing_until,live.server_time);win.clearTimeout(typingTimer);win.clearTimeout(visitorTimer);typingTimer=win.setTimeout(renderPeer,Math.max(0,s.typingUntil-Date.now())+40);visitorTimer=win.setTimeout(renderPeer,Math.max(0,s.visitorUntil-Date.now())+40);renderPeer()}
 function pulse(available){
  const generation=s.generation;
  const pending=availabilityQueue.then(async()=>{
   if(generation!==s.generation||!isStaff())return;if(available&&(!canGoOnline()||!s.wantsOnline||!s.active||!s.globalConnected))return;
   try{take(await db.rpc('gary_set_chat_availability',{p_available:available}));if(generation!==s.generation)return;s.available=available&&s.wantsOnline&&s.active;renderAvailability()}
   catch(error){if(generation!==s.generation)return;s.available=false;s.wantsOnline=false;renderAvailability();notice('#inbox-notice',isChatSetupError(error)?'liveSetupRequired':'liveAvailabilityError',true)}
  });
  availabilityQueue=pending.catch(()=>{});return pending;
 }
 function subscribe(){
  const schedule=()=>{win.clearTimeout(refreshTimer);refreshTimer=win.setTimeout(reload,60)};
  s.connectionStatus='CONNECTING';s.connectionError=null;renderAvailability();
  watch=createSupportWatch({client:db,doc,onHealth:()=>{},onQueue:schedule,onConnection:(connected,{status,error}={})=>{s.globalConnected=connected;s.connectionStatus=status||'CHANNEL_ERROR';s.connectionError=error||null;renderAvailability();if(s.wantsOnline){if(connected)pulse(true);else if(s.available)pulse(false)}}});
  watch.refresh().catch(error=>notice('#inbox-notice',isChatSetupError(error)?'liveSetupRequired':'chatLoadError',true));
 }
 async function enter(id=null){
  if(!isStaff())return;labels();if(!s.active){s.active=true;subscribe();pollTimer=win.setInterval(()=>{if(!s.globalConnected)refresh();else if(s.all.length&&!doc.hidden)renderQueue();if(s.wantsOnline)pulse(true)},20000)}const generation=s.generation;
  try{s.roster=await getRoster();if(generation!==s.generation||!s.active)return;await loadQueue();if(id)await open(id);else if(s.current)await read();render()}catch{if(generation===s.generation)notice('#inbox-notice','chatLoadError',true)}
 }
 function leave(){rememberDraft();if(s.available)pulse(false);s.wantsOnline=false;s.available=false;s.globalConnected=false;s.active=false;s.request++;s.threadRequest++;s.openRequest++;win.clearInterval(pollTimer);win.clearTimeout(refreshTimer);win.clearTimeout(typingTimer);win.clearTimeout(visitorTimer);room?.close();room=null;watch?.close();watch=null;renderAvailability()}
 function render(){labels();renderAvailability();renderQueue();if(s.current)renderThread()}
 function labels(){
  const c=copy();$('#inbox-views').setAttribute('aria-label',c.views);for(const [id,text]of [['inbox-back',c.back],['inbox-claim',c.claim],['inbox-latest',c.latest]])$(`#${id}`).textContent=text;
  $('#inbox-quick').replaceChildren(el('summary',{},c.quick),el('div',{},quickReplies.map(reply=>el('div',{},[el('strong',{},reply.label[language()]),...['en','vi'].map(lang=>{const node=button(el('span',{},lang==='vi'?'Tiếng Việt':'English'),()=>insertReply(reply[lang]),'inbox-quick-reply');node.lang=lang;node.append(reply[lang]);return node})]))));
 }
 // Puts a ready-made reply in the reply box, after a draft if there is one. Staff check it and send it themselves.
 function insertReply(text){
  const field=$('#inbox-reply'),draft=field.value.trimEnd(),next=draft?`${draft}\n${text}`:text;if(next.length>field.maxLength)return;
  field.value=next;$('#inbox-quick').open=false;field.focus();field.setSelectionRange(next.length,next.length);field.dispatchEvent(new win.Event('input',{bubbles:true}));
 }
 $('#inbox-reply-form').addEventListener('submit',async event=>{
  event.preventDefault();const form=event.currentTarget,id=s.current?.id,body=$('#inbox-reply').value.trim(),generation=s.generation;if(!isStaff()||!id||!body||!form.reportValidity()||s.sending)return;
  let pending=s.pending.get(id);if(!pending||pending.body!==body){pending={body,id:win.crypto.randomUUID()};s.pending.set(id,pending)}s.sending=true;room?.stopTyping();feedback('');
  await run(form,async()=>{try{take(await db.rpc('gary_send_chat_message',{p_conversation_id:id,p_body:body,p_client_message_id:pending.id}));if(generation!==s.generation||!isStaff())return;s.pending.delete(id);if((s.drafts.get(id)||'').trim()===body)s.drafts.delete(id);if(s.current?.id===id){if($('#inbox-reply').value.trim()===body)$('#inbox-reply').value='';await read({scroll:true}).catch(()=>feedback('chatRefreshError',true))}await reload()}catch(error){if(generation===s.generation&&s.current?.id===id)feedback(chatErrorKey(error),true)}finally{s.sending=false}});
 });
 $('#inbox-reply').addEventListener('input',()=>{rememberDraft();room?.typing(!!$('#inbox-reply').value.trim())});$('#inbox-reply').addEventListener('blur',()=>room?.stopTyping());
 $('#inbox-reply').addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();if(!s.sending)$('#inbox-reply-form').requestSubmit()}});
 $('#staff-live-toggle').addEventListener('click',async()=>{if(!isStaff()||!canGoOnline()||!s.active||s.availabilityBusy)return;s.wantsOnline=!s.wantsOnline;s.availabilityBusy=true;renderAvailability();try{if(s.wantsOnline&&!s.globalConnected)watch?.retry();await pulse(s.wantsOnline)}finally{s.availabilityBusy=false;renderAvailability()}});
 $('#staff-live-retry').addEventListener('click',()=>watch?.retry());
 async function update(values){const id=s.current?.id,generation=s.generation;if(!isStaff()||!id)return;try{const chat=take(await db.from('gary_chat_conversations').update(values).eq('id',id).select(columns).single());if(generation!==s.generation||s.current?.id!==id||!isStaff())return;s.current=chat;renderThread();feedback('');notify('chatStatusSaved');await loadQueue()}catch{if(generation===s.generation)feedback('genericError',true)}}
 $('#inbox-resolve').addEventListener('click',()=>{if(s.current)update({status:s.current.status==='open'?'resolved':'open'})});
 $('#inbox-assignee').addEventListener('change',async()=>{const select=$('#inbox-assignee');if(!canAssign())return;select.disabled=true;try{await update({assigned_staff_id:select.value||null})}finally{select.disabled=!canAssign()}});
 $('#inbox-claim').addEventListener('click',async()=>{const button=$('#inbox-claim'),me=getUser()?.id;if(!canAssign()||!me)return;button.disabled=true;try{await update({assigned_staff_id:me})}finally{button.disabled=false;if(button.hidden)$('#inbox-assignee').focus()}});
 $('#inbox-contact').addEventListener('click',()=>{if(s.current)openContact(s.current.contact_id)});
 $('#inbox-older').addEventListener('click',async()=>{const button=$('#inbox-older');button.disabled=true;try{await read({older:true})}catch{feedback('chatOlderError',true)}finally{button.disabled=false}});
 $('#inbox-back').addEventListener('click',closeThread);
 $('#inbox-latest').addEventListener('click',()=>{const list=$('#inbox-messages');list.scrollTop=list.scrollHeight;$('#inbox-latest').hidden=true});
 $('#inbox-messages').addEventListener('scroll',()=>{if(nearEnd($('#inbox-messages')))$('#inbox-latest').hidden=true});
 $('#refresh-inbox').addEventListener('click',refresh);$('#inbox-status').addEventListener('change',()=>{s.page=0;s.limit=batch;s.partial=false;reload()});
 $('#inbox-search').addEventListener('input',()=>{win.clearTimeout(searchTimer);s.page=0;if(s.partial)searchTimer=win.setTimeout(reload,250);else renderQueue()});
 $('#inbox-previous').addEventListener('click',()=>turn(-1));$('#inbox-next').addEventListener('click',()=>turn(1).catch(()=>notice('#inbox-notice','chatLoadError',true)));
 $('#inbox-views').append(...['','unread','waiting','mine'].map(view=>{const node=button('',()=>show(view),'inbox-view');node.dataset.view=view;return node}));
 // These parts are hidden in the page itself, because an older copy of this script would not know what to do with them.
 for(const id of ['inbox-views','inbox-back','inbox-quick'])$(`#${id}`).hidden=false;labels();showPane();
 doc.addEventListener('visibilitychange',()=>{if(s.active&&!doc.hidden){refresh();if(s.wantsOnline)pulse(true)}});
 win.addEventListener('pagehide',leave);
 win.addEventListener('pageshow',event=>{if(event.persisted&&!$('#inbox-view').hidden&&isStaff())enter()});
 function reset(){leave();s.generation++;s.current=null;s.lastId=null;s.all=[];s.messages=[];s.rendered='';s.roster=[];s.view='';s.limit=batch;s.partial=false;s.page=0;s.total=0;s.more=false;s.sending=false;s.live=null;s.visitorUntil=0;s.typingUntil=0;s.drafts.clear();s.pending.clear();win.clearTimeout(searchTimer);for(const id of ['inbox-list','inbox-messages','inbox-away'])$(`#${id}`).replaceChildren();for(const id of ['inbox-name','inbox-identity','inbox-email','inbox-page-summary','inbox-counts'])$(`#${id}`).textContent='';$('#inbox-reply-form').reset();$('#inbox-search').value='';$('#inbox-status').value='open';$('#inbox-assignee').replaceChildren();showPane();for(const id of ['inbox-typing','inbox-away','inbox-latest','inbox-claim'])$(`#${id}`).hidden=true;$('#inbox-visitor-status').textContent='';feedback('');notice('#inbox-notice','')}
 return {enter,leave,render,reset,open,async goAway(){s.wantsOnline=false;await pulse(false)}};
}
