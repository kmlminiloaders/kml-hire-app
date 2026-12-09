import assert from "node:assert/strict";
import test from "node:test";
import { pdfText } from "./support/pdf.mjs";
import { openWorker, privateOrigin, quoteOrigin } from "./support/worker.mjs";

const email = "test-hire@example.invalid";
const returned = {
 customer:"Synthetic customer",status:"returned",out:"2026-12-04T09:00",due:"2026-12-05T09:00",back:"2026-12-05T08:00",
 returnedAt:"2026-12-05T00:01:00.000Z",start:"250",end:"258",used:8,allowance:6,excess:2,excessCharge:100,
 held:500,refund:450,retained:50,checksBack:[0,1,2,3,4,5],notesBack:"Synthetic cleaning note",
 inspections:{back:[{item:"Body, panels and guards",condition:"OK",notes:"Synthetic condition note"}]},
 signer:"Stored collection signer",agreementText:"Stored collection agreement"
};
const path = "/api/hire-returns/test-job";

test("saved return PDFs stay private, use the saved facts, and email only to the booked recipient", async t => {
 const ledger = {jobs:[{id:"test-job",type:"dry",customer:returned.customer,email,paid:true,total:300}]};
 const app = await openWorker({seed(db) {
  db.prepare("INSERT INTO kml_ledger VALUES (1,?,2,'')").run(JSON.stringify(ledger));
  db.prepare("INSERT INTO hire_returns VALUES ('test-job',?,?)").run(JSON.stringify(returned),returned.returnedAt);
 }});
 t.after(app.close);
 const request = (route,options) => app.request(privateOrigin + route,options);
 assert.equal((await request(path+"/pdf",{session:"none"})).status,401);
 assert.equal((await app.request(quoteOrigin+path+"/pdf")).status,404);
 assert.equal((await request("/api/hire-returns/unfinished-test/pdf")).status,404);
 const download = await request(path+"/pdf");
 assert.equal(download.status,200);
 assert.equal(download.headers.get("Cache-Control"),"no-store");
 const {pdf,filename} = await download.json();
 assert.equal(filename,"KML-return-test-job.pdf");
 const text = await pdfText(pdf);
 for (const line of ["DRY HIRE RETURN INSPECTION","Actual return: 2026-12-05T08:00 (WA)","Return meter: 258",
  "Proposed excess charge: $100.00","Bond refunded: $450.00","Bond retained: $50.00","Completed - Trailer inspected",
  "Body, panels and guards: OK - Synthetic condition note","Synthetic cleaning note"]) assert.ok(text.includes(line),line);
 assert.doesNotMatch(text,/Stored collection signer|Stored collection agreement/);
 const send = address => request(path+"/send",{method:"POST",headers:{Origin:privateOrigin},body:JSON.stringify({email:address})});
 assert.equal((await send("another-test@example.invalid")).status,409);
 assert.equal(app.outbox.length,0);
 assert.equal((await send(email)).status,200);
 const [mail] = app.outbox;
 assert.deepEqual(mail.to,[email]);
 const [attachment] = mail.attachments;
 assert.equal(attachment.filename,filename);
 assert.equal(await pdfText(attachment.content),text);
 assert.deepEqual((await (await request(path)).json()).record,returned);
 assert.deepEqual((await (await request("/api/ledger")).json()).record,ledger);
});

test("invalid return dates, decreasing meters and excessive bond deductions leave the collection unchanged", async t=>{
 const collection={customer:"Synthetic hire",status:"out",allowance:6,held:500,hireDays:1,
  start:"250",out:"2026-12-04T09:00",due:"2026-12-05T09:00",excessRate:50};
 const app=await openWorker({signedPilot:false,seed(db){
  const ledger={jobs:[{id:"test-job",type:"dry",customer:collection.customer,paid:true,total:300}]};
  db.prepare("INSERT INTO kml_ledger VALUES (1,?,2,'')").run(JSON.stringify(ledger));
  db.prepare("INSERT INTO signed_handovers VALUES ('test-job',?,'2026-12-04')").run(JSON.stringify(collection));
 }});
 t.after(app.close);
 const submit=fields=>app.request(privateOrigin+path,{method:"POST",headers:{Origin:privateOrigin},
  body:JSON.stringify({draftRevision:0,record:{back:"2026-12-05T09:00",end:"258",refund:450,retained:50,
   checksBack:[0,1,2,3,4,5],...fields}})});
 for(const invalid of [{back:"2026-12-03T09:00"},{end:"249"},{refund:-1},{retained:51},{checksBack:[0,1,2,3,4]}]){
  assert.equal((await submit(invalid)).status,400);
 }
 assert.deepEqual(await (await app.request(privateOrigin+path)).json(),{record:null});
 const handover=await (await app.request(privateOrigin+"/api/signed-handovers/test-job")).json();
 assert.deepEqual(handover.record,collection);
 const confirmed=await submit({});
 assert.equal(confirmed.status,200);
 const {record}=await confirmed.json();
 assert.deepEqual([record.refund,record.retained,record.excess,record.excessCharge],[450,50,2,100]);
 assert.deepEqual(app.outbox,[]);
});
