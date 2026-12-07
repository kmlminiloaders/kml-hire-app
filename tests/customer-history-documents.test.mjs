import assert from "node:assert/strict";
import test from "node:test";
import { openWorker, privateOrigin, quoteOrigin } from "./support/worker.mjs";
import { pdfText } from "./support/pdf.mjs";

const customerId = "45c0d347-6da3-452d-a8d1-40d6fb3db633";
const customerName = "Synthetic document customer";
const stamp = "2026-12-07";
const invoice = {
 jobId:"linked",customer:customerName,email:"documents@example.invalid",abn:"00000000000",date:stamp,
 due:"2026-12-14",jobDate:stamp,description:"Wet hire - 7.5 hours at $812/hr, internal margin 37%",
 accountName:"Synthetic account",bsb:"000000",account:"00000000",total:1200,gst:false,
};
const archiveInvoice = {...invoice, jobId:"archive-invoice"};
const report = {customer:customerName,status:"returned",out:"2026-12-07T09:00",due:"2026-12-08T09:00",
 back:"2026-12-08T08:00",returnedAt:"2026-12-08T00:01:00.000Z",start:"250",end:"256",used:6,allowance:6,
 excess:0,excessCharge:0,held:500,refund:500,retained:0,notesBack:"Synthetic returned condition"};

async function historyApp(t) {
 const app = await openWorker({seed(db) {
  db.prepare("INSERT INTO customers(id,name,notes,updated_at) VALUES (?,?,?,?)").run(customerId,customerName,"Staff-only contact note",stamp);
  const newQuote = db.prepare(`INSERT INTO quotes(id,quote_number,token,status,customer,hire_type,description,items_json,subtotal,total,terms,created_at)
   VALUES(?,?,?,?,?,'wet','Grading the driveway',?,1200,1200,'Original synthetic quote terms',?)`);
  newQuote.run("older-quote","KML-0001","synthetic-acceptance-token","accepted",customerName,JSON.stringify([{description:invoice.description,amount:1200}]),stamp);
  newQuote.run("deleted-quote","KML-0002","synthetic-deleted-token","deleted",customerName,"[]",stamp);
  const link = db.prepare("INSERT INTO quote_customer_details VALUES (?,?,?)");
  link.run("older-quote",customerId,"Private customer address");
  link.run("deleted-quote",customerId,"Private customer address");
  const jobs = [
   {id:"linked",customer:customerName,customerId,date:stamp,type:"dry",paid:true,total:1200},
   {id:"archive-invoice",customer:customerName,customerId,date:stamp,type:"wet",paid:false,total:1200},
   {id:"old-unlinked",customer:customerName,date:stamp,type:"wet",paid:false,total:900}
  ];
  db.prepare("INSERT INTO kml_ledger VALUES (1,?,1,?)").run(JSON.stringify({jobs,expenses:[],deletedJobQuoteIds:[]}),stamp);
  const addInvoice = db.prepare("INSERT INTO invoices VALUES (?,?,?,?,NULL)");
  addInvoice.run(12,invoice.jobId,JSON.stringify(invoice),stamp);
  addInvoice.run(13,archiveInvoice.jobId,JSON.stringify(archiveInvoice),stamp);
  db.prepare("INSERT INTO kml_cleanup_archives VALUES ('archive',?,NULL,'{}','[13]')").run(stamp);
  db.prepare("INSERT INTO receipts VALUES (12,?,?,NULL)").run(JSON.stringify({date:stamp,method:"Cash",invoice:"INV-0012"}),stamp);
  db.prepare("INSERT INTO signed_handovers VALUES ('linked','{}',?)").run(stamp);
  db.prepare("INSERT INTO hire_returns VALUES ('linked',?,?)").run(JSON.stringify(report),stamp);
 }});
 t.after(app.close);
 return app;
}

test("private customer history advertises only available linked documents", async t => {
 const app = await historyApp(t);
 const result = await app.request(privateOrigin+"/api/customers/"+customerId);
 assert.equal(result.status,200);
 const {jobs,quotes} = await result.json();
 assert.deepEqual(quotes.map(q=>q.id),["older-quote"]);
 assert.deepEqual(jobs.map(j=>[j.id,j.invoice_number,j.receipt_number,Boolean(j.has_collection),Boolean(j.has_return)]),[
  ["archive-invoice",null,null,false,false],["linked",12,12,true,true],
 ]);
});

test("historical documents use saved terms and amounts, stay private and cannot send email", async t => {
 const app = await historyApp(t);
 const staff = path => app.request(privateOrigin+path);
 const quotePath = "/api/quotes/older-quote/print", invoicePath = "/api/invoices/12/pdf";
 for (const path of [quotePath,invoicePath,"/api/receipts/12/pdf","/api/hire-returns/linked/pdf"]) {
  assert.equal((await app.request(privateOrigin+path,{session:"none"})).status,401);
  assert.equal((await app.request(quoteOrigin+path)).status,404);
 }
 assert.equal((await staff("/api/quotes/deleted-quote/print")).status,404);
 assert.equal((await staff("/api/invoices/13/pdf")).status,404);
 const printed = await staff(quotePath);
 assert.equal(printed.headers.get("Cache-Control"),"no-store");
 const quoteHtml = await printed.text();
 assert.match(quoteHtml,/Original synthetic quote terms/);
 assert.match(quoteHtml,/\$1,200\.00/);
 assert.doesNotMatch(quoteHtml,/synthetic-acceptance-token|Private customer address|7\.5 hours|812\/hr|internal margin|37%/i);
 const invoiceResult = await staff(invoicePath);
 assert.equal(invoiceResult.status,200);
 assert.equal(invoiceResult.headers.get("Cache-Control"),"no-store");
 const download = await invoiceResult.json();
 assert.equal(download.filename,"INV-0012.pdf");
 const receiptResult = await staff("/api/receipts/12/pdf");
 assert.equal(receiptResult.headers.get("Cache-Control"),"no-store");
 for(const document of [download,await receiptResult.json()]){
  const description=await pdfText(document.pdf);
  assert.match(description,/INV-0012/);
  assert.match(description,/\$1,200\.00/);
  assert.doesNotMatch(description,/7\.5 hours|812\/hr|margin/i);
 }
 const returned = await (await staff("/api/hire-returns/linked/pdf")).json();
 assert.match(await pdfText(returned.pdf),/Synthetic returned condition/);
 const {invoices:[stored]} = await (await staff("/api/invoices")).json();
 assert.deepEqual(stored.payload,invoice);
 assert.equal(stored.sent_at,null);
 assert.deepEqual(app.outbox,[]);
});
