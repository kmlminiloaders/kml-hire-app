import assert from 'node:assert/strict';
import test from 'node:test';
import {rehearsal} from '../prototypes/amendments.mjs';
import {acceptanceAlerts,attachAcceptanceHandler} from '../prototypes/acceptance-alerts.mjs';

const owner={sub:'owner',assignedRole:'owner'}, proposal={date:'2031-05-05',location:'Test location',reason:'Requested change'};
const yes={accept:true,name:'Synthetic',experience:'no'};
function fixture(t){
 const service=rehearsal(), {db}=service;
 t.after(()=>db.close());
 db.exec(`INSERT INTO quotes(id,quote_number,token,status,customer,hire_type,items_json,subtotal,total,created_at,accepted_at,accepted_by)
 VALUES ('q','Q1','test-link','accepted','Synthetic','dry','[]',300,300,'2031-01-01','2031-01-02','Test');
 INSERT INTO kml_ledger VALUES(1,'{"jobs":[{"id":"a","quoteId":"q","type":"dry","date":"2031-05-01","paid":false,"total":300,"bondDueCents":50000}]}',1,'2031-01-02');`);
 const jobs=()=>JSON.parse(db.prepare('SELECT payload FROM kml_ledger').get().payload).jobs;
 return {...service,jobs};
}
test('owner proposal and fresh customer decision keep historical acceptance and one linked job',t=>{
 const {db,propose,decide,jobs}=fixture(t);
 const read=()=>db.prepare('SELECT * FROM quotes').get();
 const original=read(), [job]=jobs();
 const {token}=propose(owner,'q',proposal);
 assert.deepEqual(jobs(),[job]);
 assert.throws(()=>propose(owner,'q',proposal));
 assert.throws(()=>decide(token,{...yes,experience:null}));
 assert.throws(()=>decide('test-link',yes));
 decide(token,yes);
 assert.throws(()=>decide(token,yes));
 assert.deepEqual(read(),original);
 assert.deepEqual(jobs(),[{...job,date:proposal.date,location:proposal.location}]);
 const row=db.prepare('SELECT * FROM amendments').get();
 assert.equal(JSON.parse(row.decision).experience,'no');
 assert.equal(JSON.parse(row.original).job.date,job.date);
 assert.ok(!JSON.stringify(row).includes(token));
});
test('refuses staff, pricing edits, expired or declined amendments',t=>{
 const {db,propose,decide,jobs}=fixture(t);
 assert.throws(()=>propose({...owner,assignedRole:'booking'},'q',proposal));
 for(const k of ['paid','total','bondDueCents','attachment','terms','operatorExperience'])
  assert.throws(()=>propose(owner,'q',{...proposal,[k]:0}));
 const initial=jobs(), a=propose(owner,'q',proposal);
 decide(a.token,{...yes,accept:false});
 assert.throws(()=>decide(a.token,yes));
 const b=propose(owner,'q',proposal);
 db.exec("UPDATE amendments SET expires='2000-01-01'");
 assert.throws(()=>decide(b.token,yes));
 assert.deepEqual(jobs(),initial);
});
test('rechecks financial and handover evidence inside acceptance transaction',t=>{
 for(const sql of [
  "INSERT INTO invoices(job_id,payload,created_at) VALUES('a','{}','now')",
  "INSERT INTO handover_drafts VALUES('collection:a','{}',1,'now')",
  "INSERT INTO signed_handovers VALUES('a','{}','now')",
  "INSERT INTO hire_returns VALUES('a','{}','now')",
  "UPDATE kml_ledger SET payload=json_set(payload,'$.jobs[0].paid',1)",
  "UPDATE kml_ledger SET revision=revision+1",
  "UPDATE quotes SET total=301"
 ]){
  const {db,propose,decide,jobs}=fixture(t);
  const {token}=propose(owner,'q',proposal);
  db.exec(sql);
  const unchanged=jobs();
  assert.throws(()=>decide(token,yes));
  assert.deepEqual(jobs(),unchanged);
  assert.equal(db.prepare('SELECT state FROM amendments').get().state,'pending');
 }
});
const device={...owner,id:'device',optedIn:true};
const before={status:'sent',id:'private-id'}, after={...before,status:'accepted',accepted_at:'2030-10-01',name:'Private customer'};
test('only a new acceptance alerts an opted-in owner, once, with revocation checks',async()=>{
 const {observe,flush}=acceptanceAlerts();
 const devices=[device,{...device,id:'staff',assignedRole:'booking'},{...device,id:'off',optedIn:false}];
 observe(after,after,devices);
 const sent=[],send=(id,message)=>{sent.push({id,message});return 201};
 await flush(()=>device,send);
 assert.equal(sent.length,0);
 for(let i=0;i<2;i++)observe(before,after,devices);
 await Promise.all([flush(()=>device,send),flush(()=>device,send)]);
 observe(before,after,devices);
 await flush(()=>device,send);
 assert.equal(sent.length,1);
 assert.deepEqual(Object.keys(sent[0].message),['type','tag']);
 for(const patch of [{assignedRole:'booking'},{optedIn:false},{sub:'other'}]){
  observe(before,{...after,accepted_at:JSON.stringify(patch)},devices);
  await flush(()=>({...device,...patch}),send);
  await flush(()=>device,send);
 }
 assert.equal(sent.length,1);
});
test('bounded retries reuse a tag, expired subscriptions stop and click opens only app root',async()=>{
 for(const [status,count] of [[410,1],[503,3]]){
  const {observe,flush}=acceptanceAlerts(),messages=[];
  observe(before,after,[device]);
  for(let i=0;i<5;i++)await flush(()=>device,(_,msg)=>{messages.push(msg);return status});
  assert.equal(messages.length,count);
  assert.equal(new Set(messages.map(m=>m.tag)).size,1);
  const listeners={},shown=[],links=[];
  attachAcceptanceHandler({addEventListener:(k,f)=>listeners[k]=f,
   registration:{showNotification:(...args)=>shown.push(args)},clients:{openWindow:url=>links.push(url)}});
  listeners.push({data:{json:()=>({...messages[0],body:after.name})},waitUntil(){}});
  assert.equal(shown.length,1);
  assert.doesNotMatch(JSON.stringify(shown),/Private customer|private-id/);
  listeners.notificationclick({notification:{close(){}},waitUntil(){}});
  assert.deepEqual(links,['/']);
 }
});
