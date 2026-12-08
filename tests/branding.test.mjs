import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PDFDocument, PDFName, PDFRawStream } from "pdf-lib";
import { brandPath, brandVersion, brandArtworkBytes } from "../branding.js";
import { collectionReportPDF, returnReportPDF } from "../src/hire-reports.js";
import { openWorker, privateOrigin, quoteOrigin } from "./support/worker.mjs";

const asset = name => readFile(new URL(".."+brandPath+name,import.meta.url));
const invoice = {customer:"Synthetic hirer",total:300,description:"Dry hire - 1 day"};
const signature = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAIAAAUAAen63NgAAAAASUVORK5CYII=";

test("App icons and installed manifests point to matching versioned artwork without requiring customer data",async t=>{
 const app=await openWorker();
 t.after(app.close);
 const legacy=JSON.parse(await readFile(new URL("../manifest.webmanifest",import.meta.url),"utf8"));
 const manifestResponse=await app.request(privateOrigin+"/manifest.webmanifest?v="+brandVersion,{session:"none"});
 assert.equal(manifestResponse.headers.get("Cache-Control"),"no-cache");
 const manifest=await manifestResponse.json();
 assert.deepEqual([manifest.id,manifest.start_url,manifest.scope,manifest.display],["/","/","/","standalone"]);
 assert.deepEqual(manifest.icons.map(({src,...item})=>item),legacy.icons.map(({src,...item})=>item));
 const icons={"icon-32.png":32,"icon-180.png":180,"icon-192.png":192,"icon-512.png":512,"icon-maskable-512.png":512};
 for(const [name,size] of Object.entries(icons)){
  const response=await app.request(quoteOrigin+brandPath+name,{session:"none"});
  assert.equal(response.status,200);
  assert.equal(response.headers.get("Content-Type"),"image/png");
  assert.equal(response.headers.get("Cache-Control"),"public, max-age=31536000, immutable");
  const bytes=Buffer.from(await response.arrayBuffer());
  assert.deepEqual(bytes,await asset(name));
  assert.deepEqual([bytes.readUInt32BE(16),bytes.readUInt32BE(20)],[size,size]);
 }
 const old=await app.request(privateOrigin+"/kml-icon.svg",{session:"none"});
 assert.equal(old.status,302);
 assert.equal(old.headers.get("Location"),quoteOrigin+brandPath+"icon-192.png");
 assert.equal(old.headers.get("Cache-Control"),"no-store");
 assert.equal((await app.request(privateOrigin+"/api/ledger",{session:"none"})).status,401);
 const appHtml=await (await app.request(privateOrigin+"/")).text();
 assert.ok(appHtml.includes("manifest.webmanifest?v="+brandVersion));
 assert.ok(appHtml.includes(brandPath+"kml-artwork.jpg"));
 assert.ok(appHtml.includes(brandPath+"icon-180.png"));
 assert.doesNotMatch(appHtml,/kml-icon\.svg/);
 const favicon=await app.request(quoteOrigin+brandPath+"favicon.ico");
 assert.equal(favicon.headers.get("Content-Type"),"image/x-icon");
 assert.deepEqual(Buffer.from(await favicon.arrayBuffer()),await asset("favicon.ico"));
});

test("Invoices, receipts and inspection reports embed the actual supplied image",async t=>{
 const app=await openWorker({seed(db){
  db.prepare("INSERT INTO invoices(job_id,payload,created_at) VALUES('dummy',?,'2026-12-08')").run(JSON.stringify(invoice));
  db.prepare("INSERT INTO receipts VALUES(1,?,'2026-12-08',NULL)").run(JSON.stringify({date:"2026-12-08",method:"Cash",invoice:"INV-0001"}));
 }});
 t.after(app.close);
 const {pdf} = await (await app.request(privateOrigin+"/api/invoices/1/pdf")).json();
 const {pdf:receipt} = await (await app.request(privateOrigin+"/api/receipts/1/pdf")).json();
 const collection=await collectionReportPDF({customer:invoice.customer,signature});
 const returned=await returnReportPDF({customer:invoice.customer});
 const original=Buffer.from(brandArtworkBytes());
 assert.deepEqual(original,await asset("kml-artwork.jpg"));
 for(const file of [pdf,receipt,collection,returned]){
  const document=await PDFDocument.load(Buffer.from(file,"base64"));
  const images=document.context.enumerateIndirectObjects().map(([,object])=>object).filter(object=>
   object instanceof PDFRawStream && object.dict.get(PDFName.of("Filter"))?.toString()==="/DCTDecode");
  assert.ok(images.some(image=>Buffer.from(image.getContents()).equals(original)));
 }
});
