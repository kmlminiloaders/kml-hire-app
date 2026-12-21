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
 for(const body of [delivered.text,delivered.html])assert.match(body,/clean and refuel as agreed at collection/);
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
 for(const mail of app.outbox)assert.match(mail.text,/450/);
});
