import assert from "node:assert/strict";
import test from "node:test";
import { openWorker, privateOrigin } from "./support/worker.mjs";

const roleEnv={KML_STAFF_PERMISSIONS_ENABLED:"true",KML_STAFF_ROLES:JSON.stringify({
 "operator@example.invalid":"booking", "other@example.invalid":"finance", "owner@example.invalid":"owner",
})};
const ownerJob={id:"unpaid",customer:"Dummy customer",type:"dry",email:"dummy@example.invalid",total:300,paid:false,
 date:"2026-12-07",days:1,notes:"Private booking notes",location:"Private work site",staffOnlyLegacyField:17};
const invoiced={...ownerJob,id:"invoiced"},expense={id:"fuel",amount:25,description:"Dummy bank expense"};
const start={jobs:[ownerJob,invoiced],expenses:[expense],deletedJobQuoteIds:["previous-quote"]};

async function isolated(t){
 const app=await openWorker({staffEnv:roleEnv,signedPilot:false,seed(db){
  db.prepare("INSERT INTO kml_ledger VALUES(1,?,7,'2026-12-07')").run(JSON.stringify(start));
  db.prepare("INSERT INTO invoices(job_id,payload,created_at) VALUES('invoiced','{}','2026-12-07')").run();
  db.prepare("INSERT INTO handover_drafts(job_id,payload,updated_at) VALUES('collection:unpaid',?,'2026-12-07')")
   .run(JSON.stringify({record:{out:"2026-12-07T09:00",due:"2026-12-08T09:00",notesOut:"Condition evidence"}}));
 }});
 t.after(app.close);
 const request=(session,path,body)=>app.request(privateOrigin+path,{session,method:body?"POST":"GET",
  headers:{Origin:privateOrigin},body:body&&JSON.stringify(body)});
 const ledger=async session=>(await request(session,"/api/ledger")).json();
 return {request,ledger};
}

test("booking scopes see no expenses or financial documents and cannot change paid state or invoice-linked bookings",async t=>{
 const {request,ledger}=await isolated(t);
 const {record,revision}=await ledger("valid");
 const write=data=>request("valid","/api/ledger",{revision,record:data});
 assert.equal(revision,7);
 assert.deepEqual(record.expenses,[]);
 assert.equal(record.jobs[0].notes,ownerJob.notes);
 assert.equal(record.jobs[0].staffOnlyLegacyField,undefined);
 for(const path of ["/api/invoices","/api/invoices/1/pdf","/api/receipts","/api/invoice-booking/unpaid","/api/cleanup-archive"]){
  assert.equal((await request("valid",path)).status,403);
 }
 assert.equal((await write({...record,expenses:[expense]})).status,403);
 assert.equal((await write({...record,jobs:record.jobs.slice(1)})).status,403);
 assert.equal((await write({...record,jobs:[{...record.jobs[0],paid:true},record.jobs[1]]})).status,403);
 assert.equal((await write({...record,jobs:[record.jobs[0],{...record.jobs[1],total:1}]})).status,409);
 assert.deepEqual((await ledger("owner")).record,start);
 const newJob={...record.jobs[0],id:"new-job"};
 assert.equal((await write({...record,jobs:[{...record.jobs[0],notes:"Updated notes"},record.jobs[1],newJob]})).status,200);
 const saved=(await ledger("owner")).record;
 assert.deepEqual(saved.expenses,[expense]);
 assert.equal(saved.jobs[0].staffOnlyLegacyField,17);
 assert.equal(saved.jobs[0].notes,"Updated notes");
 assert.equal(saved.jobs[2].id,newJob.id);
});

test("finance scope can mark paid and handle expenses without changing bookings or reading inspection records",async t=>{
 const {request,ledger}=await isolated(t);
 const {record,revision}=await ledger("other");
 const write=(data,rev=revision)=>request("other","/api/ledger",{revision:rev,record:data});
 assert.deepEqual(record.expenses,[expense]);
 assert.equal(record.jobs[0].notes,undefined);
 assert.equal(record.jobs[0].location,undefined);
 for(const path of ["/api/customers","/api/quotes","/api/hire-drafts/unpaid","/api/signed-handovers/unpaid","/api/photos"]){
  assert.equal((await request("other",path)).status,403);
 }
 const dates=await (await request("other","/api/invoice-booking/unpaid")).json();
 assert.deepEqual(dates,{pickup:"2026-12-07T09:00",returnDue:"2026-12-08T09:00"});
 assert.equal((await write({...record,jobs:[{...record.jobs[0],total:1},record.jobs[1]]})).status,403);
 const paid={...record,jobs:[{...record.jobs[0],paid:true},record.jobs[1]],expenses:[]};
 assert.equal((await write(paid)).status,200);
 assert.equal((await write(record,revision+1)).status,403);
 const saved=(await ledger("owner")).record;
 assert.deepEqual(saved,{...start,jobs:[{...ownerJob,paid:true},invoiced],expenses:[]});
});

test("named Booking payment permission records one matching dry receipt without extra finance access",async t=>{
 const staffEnv={...roleEnv,KML_DRY_PAYMENT_STAFF:'["operator@example.invalid"]'};
 const app=await openWorker({staffEnv,signedPilot:false,seed(db){
  db.prepare("INSERT INTO kml_ledger VALUES(1,?,7,'2026-12-07')").run(JSON.stringify({...start,jobs:[...start.jobs,{...ownerJob,id:"wet",type:"wet"}]}));
  db.prepare("INSERT INTO invoices(job_id,payload,created_at) VALUES('invoiced',?,'2026-12-07')").run(JSON.stringify({total:300}));
 }});
 t.after(app.close);
 const pay=(id,extra={},session="valid")=>app.request(privateOrigin+"/api/dry-payment/"+id,{
  method:"POST",session,headers:{Origin:privateOrigin},body:JSON.stringify({revision:7,total:300,method:"Cash",date:"2025-01-01",...extra})});
 assert.equal((await pay("wet")).status,409);
 assert.equal((await pay("invoiced",{total:301})).status,409);
 assert.equal((await pay("invoiced",{revision:6})).status,409);
 assert.equal((await pay("invoiced",{},"other")).status,403);
 assert.equal((await pay("invoiced")).status,200);
 assert.equal((await pay("invoiced",{revision:8})).status,409);
 for(const resource of ["invoices","receipts"])assert.equal((await app.request(privateOrigin+"/api/"+resource)).status,403);
 const read=async path=>(await app.request(privateOrigin+"/api/"+path,{session:"owner"})).json();
 const {record}=await read("ledger");
 assert.deepEqual(record.expenses,start.expenses);
 assert.deepEqual(record.jobs[0],ownerJob);
 assert.equal(record.jobs[1].paid,true);
 assert.equal(record.jobs[1].hirePayment.amount,300);
 const {receipts}=await read("receipts");
 assert.equal(receipts.length,1);
 assert.equal(receipts[0].payload.method,"Cash");
 assert.equal(app.outbox.length,0);
});

test("no dry payment grant by default, with malformed settings or with roles off",async t=>{
 for(const staffEnv of [roleEnv,{...roleEnv,KML_DRY_PAYMENT_STAFF:"bad"},{KML_DRY_PAYMENT_STAFF:'["operator@example.invalid"]'}]){
  const app=await openWorker({staffEnv,signedPilot:false});
  try{
   assert.equal((await app.request(privateOrigin+"/api/dry-payment/unpaid",{method:"POST",headers:{Origin:privateOrigin},body:"{}"})).status,403);
  }finally{app.close()}
 }
});
