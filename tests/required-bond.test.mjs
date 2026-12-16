import test from "node:test";
import assert from "node:assert/strict";
import {openWorker,privateOrigin} from "./support/worker.mjs";
import {printQuoteDocument} from "../customer-documents.js";

test("agreed bonds are separate in print and a stale ledger cannot replace a waiver",async t=>{
 const items=[{description:"Dry hire",amount:300,bondDueCents:0}];
 const app=await openWorker({seed(db){
  db.prepare(`INSERT INTO quotes(id,quote_number,token,status,customer,hire_type,items_json,subtotal,total,created_at)
   VALUES('waived','TEST-1','synthetic-token','accepted','Example','dry',?,300,300,'2026-01-01')`).run(JSON.stringify(items));
 }});
 t.after(app.close);
 const html=await (await app.request(privateOrigin+"/api/quotes/waived/print")).text();
 assert.match(html,/TOTAL \$300\.00/);
 assert.match(html,/Refundable security bond required:<\/strong> \$0\.00/);
 const post=(route,body)=>app.request(privateOrigin+route,{method:"POST",headers:{Origin:privateOrigin},body:JSON.stringify(body)});
 const job={id:"waived",quoteId:"waived",customer:"Example",type:"dry",paid:false,total:300};
 const save=(revision,extra)=>post("/api/ledger",{revision,record:{jobs:[{...job,...extra}],expenses:[],deletedJobQuoteIds:[]}});
 assert.equal((await save(0,{})).status,409);
 assert.equal((await save(0,{bondDueCents:0})).status,200);
 assert.equal((await save(1,{bondDueCents:50000})).status,409);
 const {record}=await (await app.request(privateOrigin+"/api/ledger")).json();
 assert.equal(record.jobs[0].bondDueCents,0);
 assert.deepEqual(app.outbox,[]);
});

test("older and wet quotes do not acquire a new bond line",()=>{
 const q={hireType:"dry",items:[{amount:300,description:"Hire"}],total:300};
 assert.doesNotMatch(printQuoteDocument(q),/Refundable security bond required/);
 assert.doesNotMatch(printQuoteDocument({...q,hireType:"wet",items:[{...q.items[0],bondDueCents:50000}]}),/Refundable security bond required/);
});
