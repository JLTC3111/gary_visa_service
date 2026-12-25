import test from 'node:test';
import assert from 'node:assert/strict';
import intakeEmail,{deliverIntakeEmails} from '../netlify/functions/intake-email.mjs';

const job=(id,kind='application',recipient='staff@example.test')=>({id,kind,recipient,lease:'lease-'+id});

test('intake notifications settle each lease with its own delivery result and carry no customer details',async()=>{
 const finished=[],messages=[];
 const jobs=[job('1'),job('2','chat'),job('3'),job('4','unknown'),job('5','chat','a@example.test,b@example.test')];
 const rpc=async(name,args)=>{
  if(name==='visa_claim_intake_emails')return jobs;
  assert.equal(name,'visa_finish_intake_email');finished.push([args.p_id,args.p_lease,args.p_sent]);return true;
 };
 const send=async message=>{messages.push(message);if(message.messageId.startsWith('<3@'))throw new Error('refused');return {accepted:[message.to.address]};};
 assert.deepEqual(await deliverIntakeEmails({rpc,send,from:'notify@example.test'}),{sent:2,pending:3});
 assert.deepEqual(finished.sort(),[['1','lease-1',true],['2','lease-2',true],['3','lease-3',false],['4','lease-4',false],['5','lease-5',false]]);
 assert.equal(messages.length,3,'unknown kinds and malformed recipients are never sent');
 assert.match(messages[0].text,/view=applications$/);assert.match(messages[1].text,/view=inbox$/);
});

test('an unacknowledged delivery stays pending and an invalid queue response fails',async()=>{
 const send=async()=>({accepted:['staff@example.test']});
 const rpc=async name=>name==='visa_claim_intake_emails'?[job('1')]:false;
 assert.deepEqual(await deliverIntakeEmails({rpc,send,from:'notify@example.test'}),{sent:0,pending:1});
 await assert.rejects(deliverIntakeEmails({rpc:async()=>null,send,from:'notify@example.test'}),/Invalid queue response/);
});

test('the scheduled sender is off unless enabled and refuses incomplete configuration',async()=>{
 const saved={...process.env};
 try{
  for(const key of Object.keys(process.env))if(key.startsWith('INTAKE_'))delete process.env[key];
  assert.equal((await intakeEmail()).status,204);
  process.env.INTAKE_EMAIL_ENABLED='true';
  assert.equal((await intakeEmail()).status,503);
 }finally{
  for(const key of Object.keys(process.env))if(key.startsWith('INTAKE_'))delete process.env[key];
  Object.assign(process.env,saved);
 }
});
