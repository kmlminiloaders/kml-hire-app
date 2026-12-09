import assert from "node:assert/strict";
import test from "node:test";
import { openWorker, privateOrigin, quoteOrigin } from "./support/worker.mjs";

const roles=JSON.stringify({"operator@example.invalid":"booking","owner@example.invalid":"owner","other@example.invalid":"finance"});
const invoice="/api/invoices/1/correction",receipt="/api/receipts/1/correction";
const issued={total:300,date:"2026-12-08",description:"Synthetic hire"};
const paid={date:"2026-12-08",method:"Cash",invoice:"INV-0001"};
const emailTime="2026-12-08T04:00:00.000Z";

async function setup(t,{enabled=true,assignments=roles}={}){
 let db;
 const app=await openWorker({signedPilot:false,staffEnv:{KML_STAFF_ROLES:assignments,
  ...(enabled?{KML_CORRECTION_REQUESTS_ENABLED:"true"}:{})},seed(database){
  db=database;
  db.prepare("INSERT INTO kml_ledger VALUES (1,?,3,?)").run(JSON.stringify({
   jobs:[{id:"paid",paid:true},{id:"unpaid",paid:false}],expenses:[],deletedJobQuoteIds:[],
  }),emailTime);
  const bill=db.prepare("INSERT INTO invoices VALUES (?,?,?,?,?)");
  bill.run(1,"paid",JSON.stringify(issued),emailTime,emailTime);
  bill.run(2,"unpaid",JSON.stringify(issued),emailTime,null);
  bill.run(3,"archived",JSON.stringify(issued),emailTime,null);
  db.prepare("INSERT INTO receipts VALUES (1,?,?,?)").run(JSON.stringify(paid),emailTime,emailTime);
  db.prepare("INSERT INTO kml_cleanup_archives VALUES ('test',?,NULL,'{}','[3]')").run(emailTime);
 }});
 t.after(app.close);
 const read=(path,session="other")=>app.request(privateOrigin+path,{session});
 const submit=(path,version,reason,session="other")=>app.request(privateOrigin+path,{
  method:"POST",session,headers:{Origin:privateOrigin},body:JSON.stringify({version,reason,requestedBy:"forged"}),
 });
 return {app,db,read,submit};
}

test("correction requests default to unavailable and require assigned roles even with staff enforcement off",async t=>{
 await t.test("flag off",async t=>{
  const {read,submit}=await setup(t,{enabled:false});
  assert.equal((await read(invoice,"owner")).status,403);
  assert.equal((await submit(receipt,"unused","Synthetic reason","owner")).status,403);
  assert.equal((await (await read("/api/invoices","owner")).json()).invoices[0].correction_pending,undefined);
 });
 await t.test("no staff assignment",async t=>{
  const {read}=await setup(t,{assignments:"{}"});
  assert.equal((await read(invoice,"owner")).status,403);
 });
});

test("correction requests are private and exclude archived documents and missing receipts",async t=>{
 const {app,read,submit}=await setup(t);
 assert.equal((await app.request(quoteOrigin+invoice)).status,404);
 assert.equal((await read(invoice,"none")).status,401);
 assert.equal((await read(invoice,"expired")).status,401);
 assert.equal((await read(invoice,"valid")).status,403);
 assert.equal((await submit(invoice,"unused","Synthetic reason","valid")).status,403);
 assert.equal((await read("/api/invoices/3/correction")).status,404);
 assert.equal((await read("/api/receipts/2/correction")).status,404);
 assert.equal((await read("/api/invoices/9/correction")).status,404);
 const pending=await (await read("/api/invoices/2/correction","owner")).json();
 assert.equal(pending.document.payment,"unpaid");
 assert.equal(pending.document.sentAt,null);
 assert.equal((await submit(invoice,"unused"," ".repeat(3))).status,400);
 assert.equal((await submit(invoice,"unused","A".repeat(401))).status,400);
});

test("pending requests freeze evidence, survive retries and do not alter billing records",async t=>{
 const {app,db,read,submit}=await setup(t);
 const issuedTables=["invoices","receipts","kml_ledger","sqlite_sequence"];
 const billingRows=()=>issuedTables.map(table=>db.prepare(`SELECT * FROM ${table}`).all());
 const original=billingRows();
 const invoiceReview=await (await read(invoice)).json();
 assert.deepEqual(invoiceReview.document,{
  number:"INV-0001",invoiceNumber:"INV-0001",total:300,date:paid.date,sentAt:emailTime,
  payment:"recorded",paymentDate:paid.date,paymentMethod:"Cash",
 });
 const note="Correct a synthetic invoice detail.";
 const [first,second]=await Promise.all([submit(invoice,invoiceReview.version,note),
  submit(invoice,invoiceReview.version,"A competing request.","owner")]);
 assert.deepEqual([first.status,second.status].sort(),[201,409]);
 const [winner,actor,reason]=first.status===201?[first,"other",note]:[second,"owner","A competing request."];
 const saved=await winner.json();
 assert.deepEqual(saved.document,invoiceReview.document);
 assert.equal(saved.request.reason,reason);
 assert.equal(saved.request.requestedBy,actor+"@example.invalid");
 assert.ok(Number.isFinite(Date.parse(saved.request.requestedAt)));
 const retry=await submit(invoice,invoiceReview.version,reason,actor);
 assert.equal(retry.status,200);
 assert.deepEqual(await retry.json(),saved);
 assert.deepEqual(await (await read(invoice,"owner")).json(),saved);
 assert.equal(winner.headers.get("Cache-Control"),"no-store");

 const receiptReview=await (await read(receipt)).json();
 assert.equal(receiptReview.document.number,"RCT-0001");
 assert.equal(receiptReview.document.invoiceNumber,"INV-0001");
 assert.equal((await submit(receipt,receiptReview.version,"Check synthetic receipt.", "owner")).status,201);
 assert.equal((await (await read("/api/invoices")).json()).invoices.find(row=>row.number===1).correction_pending,1);
 assert.equal((await (await read("/api/receipts")).json()).receipts[0].correction_pending,1);
 assert.deepEqual(billingRows(),original);
 assert.deepEqual(app.outbox,[]);

 const unpaid="/api/invoices/2/correction";
 const before=await (await read(unpaid)).json();
 db.prepare("UPDATE invoices SET sent_at=? WHERE number=2").run(emailTime);
 const stale=await submit(unpaid,before.version,"Check synthetic unpaid invoice.");
 assert.equal(stale.status,409);
 assert.equal((await (await read(unpaid)).json()).request,null);
});
