// What the staff inbox works out from the loaded conversations. The same ideas are used in Gary Home's staff inbox.
const minute=60000,dayMinutes=24*60;
const newer=(a,b)=>!!a&&(!b||new Date(a)>new Date(b));

export const isUnread=chat=>newer(chat.last_customer_message_at,chat.staff_last_read_at);
export const teamWroteLast=chat=>!!chat.last_staff_message_at&&!newer(chat.last_customer_message_at,chat.last_staff_message_at);

/** Since when an open conversation has waited for the team, or null when nobody is waiting. */
export function waitingSince(chat){
 if(chat.status!=='open'||!newer(chat.last_customer_message_at,chat.last_staff_message_at))return null;
 // Without any reply yet, the wait started with the first message.
 return chat.last_staff_message_at?chat.last_customer_message_at:chat.created_at;
}
export function wait(chat,now=Date.now()){
 const since=waitingSince(chat);if(!since)return null;
 const minutes=Math.max(0,Math.floor((now-new Date(since))/minute));
 return {minutes,level:minutes>=dayMinutes?'late':minutes>=60?'slow':'ok'};
}

/** A short age, such as "5 min" or "3 days". */
export function age(minutes,language){
 const vi=language==='vi';
 if(minutes<1)return vi?'dưới 1 phút':'under 1 min';
 if(minutes<60)return `${minutes} ${vi?'phút':'min'}`;
 if(minutes<dayMinutes)return `${Math.floor(minutes/60)} ${vi?'giờ':'hr'}`;
 const days=Math.floor(minutes/dayMinutes);return `${days} ${vi?'ngày':days===1?'day':'days'}`;
}

// Finds "Nguyễn" when staff type "nguyen".
const plain=value=>String(value||'').normalize('NFD').replace(/\p{M}/gu,'').replace(/đ/gi,'d').toLowerCase();
const views={unread:isUnread,waiting:chat=>!!waitingSince(chat),mine:(chat,me)=>chat.assigned_staff_id===me};

/** The conversations to list, latest activity first. The waiting view starts with the longest wait. */
export function inboxRows(chats,{view='',search='',me,keep,name=chat=>chat.visitor_name}={}){
 const words=plain(search).split(/\s+/).filter(Boolean);
 return chats.filter(chat=>{
  // Opening an unread conversation marks it as read. It stays in the list while it is open.
  if(view&&chat.id!==keep&&!views[view](chat,me))return false;
  const text=plain([name(chat),chat.visitor_name,chat.visitor_email,chat.last_message_preview].join(' '));
  return words.every(word=>text.includes(word));
 }).sort((a,b)=>view==='waiting'?new Date(waitingSince(a)||a.last_message_at)-new Date(waitingSince(b)||b.last_message_at):new Date(b.last_message_at)-new Date(a.last_message_at));
}

/** The same search on the server, for lists that are too long to load at once. It does not ignore accents. */
export function searchFilter(search){
 const pattern=`%${search.replace(/[\\%_]/g,'\\$&')}%`.replace(/[\\"]/g,'\\$&');
 return ['visitor_name','visitor_email','last_message_preview'].map(column=>`${column}.ilike."${pattern}"`).join(',');
}

export const sameDay=(a,b)=>new Date(a).toDateString()===new Date(b).toDateString();
/** Messages from one side that follow each other within five minutes read as one group. */
export const joined=(a,b)=>!!a&&!!b&&(a.sender_type==='staff')===(b.sender_type==='staff')&&sameDay(a.created_at,b.created_at)&&new Date(b.created_at)-new Date(a.created_at)<5*minute;

// Visitors type their own address, so nothing in it may add a subject, a copy or a text to the email.
export const mailLink=email=>'mailto:'+email.split('@').map(encodeURIComponent).join('@');

const web=String.raw`(?:https?:\/\/|www\.)[^\s<>"]+`,mail=String.raw`[\w.+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+`;
// International numbers, or Vietnamese ones that start with 0. A date such as 03-05-2026 is not a phone number.
const phone=String.raw`(?!\d{1,2}[-./ ]\d{1,2}[-./ ]\d{4})(?:\+[1-9](?:[ .-]?\d){8,13}|0[2-9](?:[ .-]?\d){8,9})(?!\d)`;
const links=new RegExp(`(${web})|(${mail})|(${phone})`,'gi');
function webAddress(text){
 try{const url=new URL(/^www\./i.test(text)?'https://'+text:text);return url.hostname.includes('.')?url.href:null}catch{return null}
}
/** Splits a message into plain text and web, email or phone links. The visible text never changes. */
export function linkParts(message){
 const parts=[];let end=0;
 for(const match of message.matchAll(links)){
  let text=match[0],href;
  // Digits in the middle of a code are not a phone number.
  if(match[3]&&/[\w.+-]/.test(message[match.index-1]||''))continue;
  if(match[1]){
   // Punctuation that ends the sentence is not part of the address.
   text=text.replace(/[.,!?;:'"…]+$/,'');if(text.endsWith(')')&&!text.includes('('))text=text.slice(0,-1);
   href=webAddress(text);
  }else href=match[2]?mailLink(text):'tel:'+text.replace(/[^+\d]/g,'');
  if(!href)continue;
  if(match.index>end)parts.push(message.slice(end,match.index));
  parts.push({text,href});end=match.index+text.length;
 }
 if(end<message.length)parts.push(message.slice(end));
 return parts;
}
