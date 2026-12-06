import assert from "node:assert/strict";
import test from "node:test";
import { decodePDFRawStream, PDFDocument, PDFRawStream } from "pdf-lib";
import { printQuoteDocument } from "../customer-documents.js";
import { openWorker, privateOrigin, quoteOrigin } from "./support/worker.mjs";

const email = "synthetic@example.invalid";
const privateCosting = /812(?:\.00)?\s*\/\s*hr|7\.5\s*hours?|37\s*%|internal margin|hourly rate/i;

async function pdfText(base64) {
 const doc = await PDFDocument.load(Buffer.from(base64, "base64"));
 const strings = [];
 for (const page of doc.getPages()) {
  const contents = page.node.Contents();
  for (let i = 0; i < contents.size(); i++) {
   const stream = doc.context.lookup(contents.get(i), PDFRawStream);
   const operators = Buffer.from(decodePDFRawStream(stream).decode()).toString("ascii");
   for (const match of operators.matchAll(/<([0-9A-F]+)> Tj/g)) strings.push(Buffer.from(match[1], "hex").toString("latin1"));
  }
 }
 return strings.join("\n");
}

function staff(app, path, data) {
 return app.request(privateOrigin + path, {method:data ? "POST" : "GET", headers:{Origin:privateOrigin}, body:data && JSON.stringify(data)});
}

test("a legacy wet quote exposes the agreed total and delivery only on customer surfaces", async t => {
 const quote = {
  quoteNumber:"KML-TEST", customer:"Synthetic hirer", email, hireType:"wet", hours:7.5,
  description:"Grade the site\nEstimated labour: 7.5 hours",
  location:"Synthetic site", notes:"Use the rear gate\nHourly rate: $812/hr", terms:"Confirm access before arrival.\nInternal margin: 37%",
  items:[{description:"Wet hire – 7.5 hours", quantity:7.5, amount:950}, {description:"Internal margin 37%", amount:200},
   {description:"Travel / delivery", amount:60}, {description:"Discount", amount:-10}], total:1200
 };
 const originalItems = JSON.stringify(quote.items);
 const app = await openWorker({seed(db) {
  db.prepare(`INSERT INTO quotes (id,quote_number,token,status,customer,email,hire_type,description,location,hours,items_json,subtotal,total,notes,terms,created_at)
   VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run("legacy",quote.quoteNumber,"synthetic-quote-token","draft",quote.customer,email,"wet",
   quote.description,quote.location,quote.hours,originalItems,quote.total,quote.total,quote.notes,quote.terms,"2026-12-06");
 }});
 t.after(app.close);
 const sent = await staff(app, "/api/quotes/legacy/send", {});
 assert.equal(sent.status, 200);
 const {acceptUrl} = await sent.json();
 const [mail] = app.outbox;
 assert.doesNotMatch(mail.text + mail.html, privateCosting);
 assert.match(mail.text, /\$1,140\.00/);
 assert.match(mail.text, /\$60\.00/);
 assert.match(mail.text, /\$1,200\.00/);

 const publicPage = await app.request(acceptUrl, {session:"none"});
 const privatePrint = await staff(app, "/api/quote-print", quote);
 for (const document of [await publicPage.text(), (await privatePrint.json()).html, printQuoteDocument(quote)]) {
  assert.doesNotMatch(document, privateCosting);
  assert.match(document, /Grade the site/);
  assert.match(document, /Use the rear gate/);
  assert.match(document, /Confirm access before arrival/);
  assert.match(document, /\$1,200\.00/);
  assert.match(document, /\$60\.00/);
 }
 const accepted = await app.request(quoteOrigin + "/api/accept/synthetic-quote-token", {
  method:"POST",body:JSON.stringify({name:"Synthetic hirer",agree:true})
 });
 assert.equal(accepted.status,200);
 assert.doesNotMatch(await (await app.request(acceptUrl)).text(), privateCosting);
 for (const message of app.outbox) assert.doesNotMatch(message.text + message.html, privateCosting);
 const {quotes:[saved]} = await (await staff(app, "/api/quotes")).json();
 assert.equal(saved.items_json,originalItems);
 assert.equal(saved.hours,7.5);
 assert.equal(saved.terms,quote.terms);
 assert.equal(saved.total,1200);
});

test("an older wet invoice can retry with a fixed description and its receipt omits internal details", async t => {
 const invoice = {
  jobId:"wet-job",customer:"Synthetic hirer",email,abn:"00000000000",date:"2026-12-05",due:"2026-12-12",jobDate:"2026-12-05",
  description:"Wet hire - 7.5 hours at $812/hr, internal margin 37%",accountName:"Synthetic account",bsb:"000000",account:"00000000",total:1200,gst:false
 };
 const app = await openWorker({seed(db) {
  db.prepare("INSERT INTO kml_ledger VALUES(1,?,1,'')").run(JSON.stringify({jobs:[{id:invoice.jobId,type:"wet",total:1200,paid:true}]}));
  db.prepare("INSERT INTO invoices(number,job_id,payload,created_at) VALUES(8,?,?,?)").run(invoice.jobId,JSON.stringify(invoice),"2026-12-05");
 }});
 t.after(app.close);
 const retry = await staff(app, "/api/invoices", {...invoice,description:"Wet hire - agreed scope of works (fixed price)"});
 assert.equal(retry.status,200);
 assert.equal((await retry.json()).number,"INV-0008");
 assert.equal((await staff(app,"/api/receipts/8",{date:"2026-12-05",method:"Cash"})).status,200);
 assert.equal((await staff(app,"/api/receipts/8/send",{})).status,200);
 const {pdf} = await (await staff(app,"/api/receipts/8/pdf")).json();
 const [invoiceEmail,receiptEmail] = app.outbox;
 for (const message of app.outbox) assert.doesNotMatch(message.text + message.html, privateCosting);
 for (const document of [pdf, invoiceEmail.attachments[0].content, receiptEmail.attachments[0].content]) {
  const description = await pdfText(document);
  assert.doesNotMatch(description,privateCosting);
  assert.match(description,/Wet hire - agreed scope of works \(fixed price\)/);
  assert.match(description,/\$1,200\.00/);
 }
 const {invoices:[saved]} = await (await staff(app,"/api/invoices")).json();
 assert.deepEqual(saved.payload,invoice);
 assert.equal(saved.number,8);
});
