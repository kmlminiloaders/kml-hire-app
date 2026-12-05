import assert from "node:assert/strict";
import test from "node:test";
import { openWorker, privateOrigin, quoteOrigin } from "./support/worker.mjs";

const keepCustomers = ["  Demo   Alpha ", "demo Beta"];
const criteria = {keepCustomers,expenseAmount:10};
const job = (id, customer) => ({id,customer,total:100,paid:false,date:"2026-12-05"});
const ledger = {
 jobs:[
  job("alpha","Demo Alpha"), job("beta","Demo Beta"),
  {...job("remove","Synthetic booking"),quoteId:"accepted-linked"},
  job("collection","Synthetic collection"), job("receipt","Synthetic receipt"),
  job("mismatch","Synthetic mismatch"), job("draft","Synthetic draft")
 ],
 expenses:[
  {id:"expense-one",description:"First fuel entry",amount:10,businessUse:100},
  {id:"expense-two",description:"Second fuel entry",amount:10,businessUse:50},
  {id:"kept-expense",description:"Other expense",amount:20,businessUse:100},
 ],
 deletedJobQuoteIds:["dismissed"]
};

const preview = (worker, body=criteria, options={})=>worker.request(privateOrigin+"/api/cleanup-preview",{
 method:"POST",headers:{Origin:privateOrigin},body:JSON.stringify(body),...options
});

test("preview keeps named customers and flags dependencies without writing", async t=>{
 let db;
 const worker=await openWorker({seed:database=>{
  db=database;
  db.exec(`
   CREATE TABLE kml_ledger (id INTEGER PRIMARY KEY, payload TEXT, revision INTEGER, updated_at TEXT);
   CREATE TABLE signed_handovers (job_id TEXT PRIMARY KEY, payload TEXT, signed_at TEXT);
   CREATE TABLE receipts (invoice_number INTEGER PRIMARY KEY, payload TEXT, created_at TEXT, sent_at TEXT);
  `);
  db.prepare("INSERT INTO kml_ledger VALUES (1,?,7,'test')").run(JSON.stringify(ledger));
  db.prepare("INSERT INTO signed_handovers VALUES ('collection',?, 'test')").run(JSON.stringify({signature:"synthetic-private"}));
  db.prepare("INSERT INTO handover_drafts(job_id,payload,updated_at) VALUES ('draft','{}','test')").run();
  const invoice=db.prepare("INSERT INTO invoices(job_id,payload,created_at) VALUES (?,?,'test')");
  for(const [id,name] of [
   ["alpha","Demo Alpha"],["beta","Demo Beta"],["remove","Synthetic booking"],
   ["collection","Synthetic collection"],["receipt","Synthetic receipt"],["mismatch","Demo Alpha"]
  ])invoice.run(id,JSON.stringify({customer:name,total:100,date:"2026-12-05",email:"person@example.invalid"}));
  db.prepare("INSERT INTO receipts VALUES (5,'{}','test','test')").run();
  const quote=db.prepare(`INSERT INTO quotes
   (id,quote_number,token,status,customer,hire_type,items_json,subtotal,total,created_at)
   VALUES (?,?,?,'accepted','Synthetic booking','dry','[]',100,100,'test')`);
  for(const id of ["accepted-linked","unmatched","dismissed"])quote.run(id,id,id);
 }});
 t.after(()=>worker.close());
 const before=db.prepare("SELECT total_changes() AS changes").get().changes;
 const response=await preview(worker);
 assert.equal(response.status,200);
 assert.equal(response.headers.get("cache-control"),"no-store");
 const plan=await response.json();
 assert.equal(plan.revision,7);
 assert.deepEqual(plan.jobs.map(row=>row.disposition),["keep","keep","remove","review","review","review","review"]);
 assert.deepEqual(plan.invoices.map(row=>row.disposition),["keep","keep","remove","review","review","keep"]);
 assert.deepEqual(plan.expenses.map(row=>row.disposition),["review","review","keep"]);
 assert.equal(plan.expenseCount,2);
 assert.equal(plan.quotesToSuppress,1);
 assert.equal(plan.unmatchedAcceptedQuotes,1);
 assert.doesNotMatch(JSON.stringify(plan),/synthetic-private|@example\.invalid/);
 assert.equal(db.prepare("SELECT total_changes() AS changes").get().changes,before);
 assert.equal(db.prepare("SELECT revision FROM kml_ledger").get().revision,7);
 assert.deepEqual(worker.outbox,[]);
});

test("preview requires matching names and private sign-in", async t=>{
 const worker=await openWorker();
 t.after(()=>worker.close());
 assert.equal((await preview(worker,criteria,{session:"expired"})).status,401);
 assert.equal((await preview(worker,criteria,{headers:{Origin:quoteOrigin}})).status,401);
 assert.equal((await worker.request(quoteOrigin+"/api/cleanup-preview")).status,404);
 assert.equal((await worker.request(privateOrigin+"/api/cleanup-preview")).status,405);
 assert.equal((await preview(worker,{keepCustomers:["Film"," film "],expenseAmount:10})).status,400);
 assert.equal((await preview(worker,{...criteria,expenseAmount:10.001})).status,400);
 assert.equal((await preview(worker)).status,409);
 const setup=await worker.request(privateOrigin+"/api/ledger",{
  method:"POST",headers:{Origin:privateOrigin},body:JSON.stringify({revision:0,record:ledger})
 });
 assert.equal(setup.status,200);
 const missing=await preview(worker,{keepCustomers:["Demo Alpha","No such customer"],expenseAmount:10});
 assert.equal(missing.status,409);
 assert.match((await missing.json()).error,/No saved job or invoice matches No such customer/);
 const noExpense=await preview(worker,{...criteria,expenseAmount:99});
 assert.equal(noExpense.status,200);
 const plan=await noExpense.json();
 assert.equal(plan.expenseCount,0);
 assert.ok(plan.expenses.every(row=>row.disposition==="keep"));
});
