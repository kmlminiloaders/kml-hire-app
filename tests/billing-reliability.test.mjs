import assert from "node:assert/strict";
import test from "node:test";
import { pdfText } from "./support/pdf.mjs";
import { openWorker, privateOrigin, quoteOrigin } from "./support/worker.mjs";

const email="hirer@example.invalid";

test("retrying an issued dry hire invoice preserves the next invoice number and document details",async t=>{
 const invoice={
  jobId:"dummy-hire",customer:"Synthetic Hirer",email,abn:"00000000000",accountName:"Synthetic account",
  bsb:"000000",account:"00000000",total:380,gst:false,date:"2026-12-06",due:"2026-12-13",jobDate:"2026-12-06",
  description:"Dry hire - 1 day",pickup:"2026-12-06T09:15",returnDue:"2026-12-07T09:15",
 };
 let db;
 const app=await openWorker({signedPilot:false,seed(database){
  db=database;
  const jobs=[invoice.jobId,"other-hire"].map(id=>({id,type:"dry",paid:false,total:invoice.total}));
  db.prepare("INSERT INTO kml_ledger VALUES(1,?,1,'2026-12-06')").run(JSON.stringify({jobs,expenses:[],deletedJobQuoteIds:[]}));
 }});
 t.after(app.close);
 const send=value=>app.request(privateOrigin+"/api/invoices",{
  method:"POST",headers:{Origin:privateOrigin},body:JSON.stringify(value),
 });
 app.setEmailStatus(502);
 assert.equal((await send(invoice)).status,502);
 app.setEmailStatus(200);
 assert.equal((await (await send(invoice)).json()).number,"INV-0001");
 assert.equal((await (await send(invoice)).json()).number,"INV-0001");
 assert.equal((await send({...invoice,total:381})).status,409);
 const [failed,delivered]=app.outbox;
 assert.equal(app.outbox.length,2);
 assert.deepEqual([failed.providerStatus,delivered.providerStatus],[502,200]);
 assert.deepEqual(delivered.to,[email]);
 assert.match(delivered.text,/\$380\.00/);
 assert.match(delivered.text,/Pickup: .*0?9:15.*\nReturn due: .*0?9:15/);
 const [attachment]=delivered.attachments;
 assert.equal(attachment.filename,"INV-0001.pdf");
 const text=await pdfText(attachment.content);
 for(const pattern of [/INV-0001/,/Synthetic Hirer/,/Issued: 06\/12\/2026/,/Due: 13\/12\/2026/,/Pickup: .*0?9:15/,/Return due: .*0?9:15/,/\$380\.00/])assert.match(text,pattern);

 const original=db.prepare("SELECT payload,sent_at FROM invoices WHERE number=1").get();
 assert.deepEqual(JSON.parse(original.payload),invoice);
 assert.equal((await (await send({...invoice,jobId:"other-hire"})).json()).number,"INV-0002");
 assert.deepEqual(db.prepare("SELECT payload,sent_at FROM invoices WHERE number=1").get(),original);
});

test("accepting the same wet quote from two devices sends one confirmation to each recipient",async t=>{
 const app=await openWorker({signedPilot:false,seed(db){
  db.prepare(`INSERT INTO quotes(id,quote_number,token,status,customer,email,hire_type,items_json,subtotal,total,created_at)
   VALUES('synthetic-quote','KML-001','dummy-quote-token','sent','Synthetic Hirer',?,'wet','[]',450,450,'2026-12-06')`).run(email);
 }});
 t.after(app.close);
 const accept=()=>app.request(quoteOrigin+"/api/accept/dummy-quote-token",{
  method:"POST",body:JSON.stringify({name:"Synthetic Hirer",agree:true}),session:"none",
 });
 const accepted=await Promise.all([accept(),accept()]);
 for(const result of accepted)assert.deepEqual(await result.json(),{ok:true,status:"accepted"});
 assert.deepEqual(app.outbox.map(mail=>mail.to),[["owner@example.invalid"],[email]]);
 assert.equal(app.outbox[0].subject,"KML quote accepted: KML-001");
 for(const mail of app.outbox)assert.match(mail.text,/450/);
});

test("dry deposit reduces only hire due and is protected across invoice and receipt", async t=>{
 const app=await openWorker({signedPilot:false});
 t.after(app.close);
 const post=(path,body)=>app.request(privateOrigin+"/api/"+path,{
  method:"POST",headers:{Origin:privateOrigin},body:JSON.stringify(body),
 });
 const job={id:"test-deposit",customer:"Synthetic Hirer",type:"dry",days:1,total:300,paid:false,depositCents:10025,bondDueCents:50000};
 const save=(revision,jobs)=>post("ledger",{revision,record:{jobs,expenses:[],deletedJobQuoteIds:[]}});
 for(const bad of [{depositCents:-1},{depositCents:100.5},{depositCents:30001},{type:"wet"},{bondDueCents:-1}]){
  assert.equal((await save(0,[{...job,...bad}])).status,409);
 }
 assert.equal((await save(0,[job])).status,200);
 assert.equal((await save(1,[])).status,409);
 assert.equal((await save(1,[{...job,depositCents:0}])).status,409);
 const invoice={jobId:job.id,customer:job.customer,email,abn:"00000000000",accountName:"Synthetic account",
  bsb:"000000",account:"00000000",total:300,gst:false,date:"2026-01-06",due:"2026-01-13",jobDate:"2026-01-06",
  description:"Dry hire - 1 day"};
 assert.equal((await post("invoices",invoice)).status,409);
 assert.equal((await post("invoices",{...invoice,depositCents:10025})).status,200);
 const mail=app.outbox[0];
 assert.match(mail.text,/199\.75/);
 const pdf=await pdfText(mail.attachments[0].content);
 for(const amount of ["100.25","199.75","300.00"])assert.ok(pdf.includes(amount));
 assert.ok(!pdf.includes("500.00"));
 const payment={date:"2026-01-07",method:"Cash"};
 assert.equal((await post("receipts/1",payment)).status,409);
 assert.equal((await save(1,[{...job,paid:true}])).status,200);
 assert.equal((await post("receipts/1",payment)).status,200);
 assert.equal((await post("receipts/1/send",{})).status,200);
 const receipt=await pdfText(app.outbox[1].attachments[0].content);
 assert.match(receipt,/PAID IN FULL/);
 assert.match(receipt,/300\.00/);
 assert.match(receipt,/100\.25/);
 assert.match(receipt,/199\.75/);
});

test("staff cannot introduce or change deposits, finance can settle the balance",async ()=>{
 const {ledgerForStaff,mergeStaffLedger}=await import("../src/staff-scope.js");
 const record={jobs:[{id:"example",type:"dry",paid:false,total:300,depositCents:10000,bondDueCents:50000}],expenses:[],deletedJobQuoteIds:[]};
 for(const role of ["booking","finance"]){
  for(const field of ["depositCents","bondDueCents"]){
   const input=ledgerForStaff(record,role);
   input.jobs[0][field]=10;
   assert.equal(mergeStaffLedger(role,input,record),null);
  }
 }
 const finance=ledgerForStaff(record,"finance");
 finance.jobs[0].paid=true;
 const saved=mergeStaffLedger("finance",finance,record).record.jobs[0];
 assert.deepEqual(saved,{...record.jobs[0],paid:true});
});

test("adding a dry hire preserves earlier paid jobs, issued invoices and receipts", async t=>{
 const prior=[{id:"paid",type:"dry",paid:true,total:300,notes:"Synthetic historical job"},
              {id:"issued",type:"dry",paid:false,total:450}];
 const record={jobs:prior,expenses:[],deletedJobQuoteIds:[]};
 let db;
 const app=await openWorker({seed(database){
  db=database;
  db.prepare("INSERT INTO kml_ledger VALUES(1,?,1,'2026-01-01')").run(JSON.stringify(record));
  for(const job of prior)db.prepare("INSERT INTO invoices(job_id,payload,created_at,sent_at) VALUES(?,?,'2026-01-01','2026-01-02')")
    .run(job.id,JSON.stringify({jobId:job.id,total:job.total}));
  db.prepare("INSERT INTO receipts VALUES(1,?,'2026-01-02','2026-01-02')")
    .run(JSON.stringify({method:"Cash",invoice:"INV-0001",date:"2026-01-02"}));
 }});
 t.after(app.close);
 const history=()=>["invoices","receipts","sqlite_sequence"].map(table=>db.prepare("SELECT * FROM "+table).all());
 const before=history();
 const save=jobs=>app.request(privateOrigin+"/api/ledger",{method:"POST",headers:{Origin:privateOrigin},
   body:JSON.stringify({revision:1,record:{...record,jobs}})});
 const url=privateOrigin+"/api/deposit-check?job=issued";
 assert.equal((await app.request(url,{session:"none"})).status,401);
 assert.deepEqual(await (await app.request(url)).json(),{issued:true});
 for(const previous of prior){
  assert.equal((await save(prior.map(job=>job===previous?{...job,depositCents:5000}:job))).status,409);
 }
 assert.equal((await save([...prior,{id:"new",paid:false,type:"dry",total:300,depositCents:5000}])).status,200);
 const stored=JSON.parse(db.prepare("SELECT payload FROM kml_ledger").get().payload);
 assert.deepEqual(stored.jobs.slice(0,2),prior);
 assert.deepEqual(history(),before);
 assert.equal(app.outbox.length,0);
});
