import assert from "node:assert/strict";
import test from "node:test";
import { openWorker, privateOrigin } from "./support/worker.mjs";

const criteria={keepCustomers:["Demo Alpha","Demo Beta"],expenseAmount:10,includeRecorded:true};
const businessJob=(id,customer,total,paid)=>({id,customer,total,paid,date:"2026-12-05",type:"dry",days:1});
const kept=[businessJob("alpha","Demo Alpha",500,false),businessJob("beta","Demo Beta",300,false)];
const testJobs=[
 {...businessJob("signed-one","Synthetic hire one",1210,true),quoteId:"accepted-test"},
 businessJob("signed-two","Synthetic hire two",300,true)
];
const expense={id:"expense-test",description:"Synthetic sync test",amount:10,businessUse:100,date:"2026-12-05"};
const ledger={jobs:[...kept,...testJobs],expenses:[expense],deletedJobQuoteIds:[]};

async function fixture(t,{beforeBatch}={}){
 let db;
 const worker=await openWorker({beforeBatch,seed:database=>{
  db=database;
  db.exec("CREATE TABLE kml_ledger (id INTEGER PRIMARY KEY, payload TEXT, revision INTEGER, updated_at TEXT)");
  db.prepare("INSERT INTO kml_ledger VALUES(1,?,18,'test')").run(JSON.stringify(ledger));
  const handover=db.prepare("INSERT INTO signed_handovers VALUES(?,?,'test')");
  for(const job of testJobs)handover.run(job.id,JSON.stringify({customer:job.customer,signature:"synthetic-signed-record"}));
  db.prepare("INSERT INTO hire_returns VALUES('signed-two','{}','test')").run();
  const invoices=[
   ["invoice-test-one","Synthetic Invoice One"],["invoice-test-two","Synthetic Invoice Two"],
   ["invoice-test-three","Synthetic Invoice Three"],["invoice-test-four","Synthetic Invoice Four"],
   ["invoice-test-five","Synthetic Invoice Five"],["alpha",kept[0].customer],
   ["invoice-receipt","Synthetic pricing test"],["beta",kept[1].customer]
  ];
  const addInvoice=db.prepare("INSERT INTO invoices(job_id,payload,created_at) VALUES(?,?,'test')");
  for(const [id,customer] of invoices)addInvoice.run(id,JSON.stringify({jobId:id,customer,total:200,date:"2026-12-05"}));
  db.prepare("INSERT INTO receipts VALUES (7,'{}','test','test')").run();
  db.prepare(`INSERT INTO quotes(id,quote_number,token,status,customer,hire_type,items_json,subtotal,total,created_at)
   VALUES('accepted-test','TEST-001','synthetic-token','accepted',?,'dry','[]',1210,1210,'test')`).run(testJobs[0].customer);
 }});
 t.after(()=>worker.close());
 async function request(path,{body,session}={}){
  const response=await worker.request(privateOrigin+path,{
   method:body?"POST":"GET",headers:{Origin:privateOrigin},body:body&&JSON.stringify(body),session
  });
  return {status:response.status,data:await response.json()};
 }
 return {request,db,worker};
}

test("archives nine reviewed records, preserves documents, and restores alongside new work",async t=>{
 const {request,db,worker}=await fixture(t);
 const first=await request("/api/cleanup-preview",{body:{...criteria,includeRecorded:false}});
 assert.equal(first.data.totalCount,6);
 assert.equal(first.data.jobs.filter(row=>row.disposition==="review").length,2);
 assert.equal(first.data.invoices.filter(row=>row.disposition==="review").length,1);
 const plan=(await request("/api/cleanup-preview",{body:criteria})).data;
 assert.equal(plan.totalCount,9);
 assert.deepEqual(plan.jobs.filter(row=>row.disposition==="keep").map(row=>row.customer),kept.map(row=>row.customer));
 const body={...criteria,planToken:plan.planToken,confirmation:"ARCHIVE 9"};
 assert.equal((await request("/api/cleanup-archive",{body,session:"expired"})).status,401);
 assert.equal((await request("/api/cleanup-archive",{body:{...body,confirmation:"ARCHIVE 8"}})).status,400);
 const result=await request("/api/cleanup-archive",{body});
 assert.equal(result.status,200);
 const {id,jobs,expenses,invoices}=result.data.archive;
 assert.deepEqual([jobs,invoices,expenses],[2,6,1]);
 assert.equal(result.data.revision,19);
 assert.equal((await request("/api/cleanup-archive",{body})).status,409);

 const remaining=(await request("/api/ledger")).data;
 assert.deepEqual(remaining.record,{jobs:kept,expenses:[],deletedJobQuoteIds:["accepted-test"]});
 assert.deepEqual(remaining.archivedJobIds,testJobs.map(job=>job.id));
 assert.deepEqual((await request("/api/invoices")).data.invoices.map(row=>row.number),[8,6]);
 assert.deepEqual((await request("/api/receipts")).data.receipts,[]);
 for(const [table,count] of [["signed_handovers",2],["hire_returns",1],["receipts",1],["invoices",8],["quotes",1]]){
  assert.equal(db.prepare(`SELECT count(*) AS count FROM ${table}`).get().count,count);
 }
 assert.equal((await request("/api/ledger",{body:{...remaining,record:ledger}})).status,409);
 assert.equal((await request("/api/ledger",{body:{...remaining,record:{...remaining.record,deletedJobQuoteIds:[]}}})).status,409);

 const newJob=businessJob("added","Synthetic later booking",150,false);
 assert.equal((await request("/api/ledger",{body:{revision:19,record:{...remaining.record,jobs:[...kept,newJob]}}})).status,200);
 const restore=await request("/api/cleanup-archive/restore",{body:{id,confirmation:"RESTORE"}});
 assert.equal(restore.status,200);
 assert.equal(restore.data.revision,21);
 assert.deepEqual((await request("/api/ledger")).data.record,{...ledger,jobs:[...kept,newJob,...testJobs]});
 assert.deepEqual((await request("/api/ledger")).data.archivedJobIds,[]);
 assert.equal((await request("/api/invoices")).data.invoices.length,8);
 assert.equal((await request("/api/receipts")).data.receipts[0].invoice_number,7);
 assert.equal((await request("/api/cleanup-archive")).data.archive,null);
 assert.equal((await request("/api/cleanup-archive/restore",{body:{id,confirmation:"RESTORE"}})).status,409);
 assert.deepEqual(worker.outbox,[]);
});

test("refuses a stale preview and detects a related record saved just before the archive",async t=>{
 let raced=false;
 const {request,db}=await fixture(t,{beforeBatch:database=>{
  if(!raced){
   raced=true;
   database.prepare("INSERT INTO receipts VALUES(1,'{}','test','test')").run();
  }
 }});
 const plan=(await request("/api/cleanup-preview",{body:criteria})).data;
 assert.equal(plan.totalCount,9);
 const body={...criteria,planToken:plan.planToken,confirmation:"ARCHIVE 9"};
 const result=await request("/api/cleanup-archive",{body});
 assert.equal(result.status,409);
 assert.equal((await request("/api/cleanup-archive",{body})).status,409);
 assert.equal(db.prepare("SELECT count(*) AS count FROM kml_cleanup_archives").get().count,0);
 assert.equal((await request("/api/ledger")).data.revision,18);
 assert.equal((await request("/api/invoices")).data.invoices.length,8);
});

test("rolls back the backup and invoice exclusions when the ledger write fails",async t=>{
 const {request,db}=await fixture(t);
 const plan=(await request("/api/cleanup-preview",{body:criteria})).data;
 db.exec(`CREATE TRIGGER test_fail_ledger BEFORE UPDATE ON kml_ledger
  BEGIN SELECT RAISE(ABORT, 'synthetic ledger write failure'); END`);
 await assert.rejects(request("/api/cleanup-archive",{
  body:{...criteria,planToken:plan.planToken,confirmation:"ARCHIVE 9"}
 }),/synthetic ledger write failure/);
 assert.equal(db.prepare("SELECT count(*) AS count FROM kml_cleanup_archives").get().count,0);
 assert.equal((await request("/api/ledger")).data.revision,18);
 assert.equal((await request("/api/invoices")).data.invoices.length,8);
});
