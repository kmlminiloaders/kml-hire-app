import assert from "node:assert/strict";
import test from "node:test";
import { openWorker, privateOrigin, quoteOrigin } from "./support/worker.mjs";

const roles=JSON.stringify({"operator@example.invalid":"booking","owner@example.invalid":"owner","other@example.invalid":"finance"});
const returned={status:"returned",start:"120",end:"128",allowance:6,excess:2,excessRate:50,excessCharge:100,
 customer:"Dummy hire customer",notesBack:"Private inspection note"};
const job={id:"finished",type:"dry",paid:true,total:300};
const invoice={total:300,description:"Original synthetic invoice"};
const route="/api/hire-returns/finished/excess-review";

async function setup(t,enabled=true){
 const app=await openWorker({signedPilot:false,staffEnv:{KML_STAFF_PERMISSIONS_ENABLED:"true",KML_STAFF_ROLES:roles,
  KML_EXCESS_REVIEW_ENABLED:String(enabled)},seed(db){
  db.prepare("INSERT INTO kml_ledger VALUES(1,?,7,'2026-12-08')")
   .run(JSON.stringify({jobs:[job,{...job,id:"no-rate"}],expenses:[],deletedJobQuoteIds:[]}));
  const write=db.prepare("INSERT INTO hire_returns VALUES(?,?,'2026-12-08T00:00:00.000Z')");
  write.run(job.id,JSON.stringify(returned));
  write.run("no-rate",JSON.stringify({...returned,excessRate:null,excessCharge:null}));
  write.run("archived",JSON.stringify(returned));
  db.prepare("INSERT INTO invoices(job_id,payload,created_at) VALUES(?,?,'2026-12-08')").run(job.id,JSON.stringify(invoice));
 }});
 t.after(app.close);
 const read=(session,path=route)=>app.request(privateOrigin+path,{session});
 const submit=(session,body,path=route)=>app.request(privateOrigin+path,{session,method:"POST",headers:{Origin:privateOrigin},body:JSON.stringify(body)});
 return {app,read,submit};
}

test("the inactive excess-review flag denies reads and decisions even to an assigned owner",async t=>{
 const {app,read,submit}=await setup(t,false);
 assert.equal((await read("owner")).status,403);
 assert.equal((await submit("owner",{decision:"approved"})).status,403);
 assert.equal((await app.request(quoteOrigin+route)).status,404);
 assert.equal(app.outbox.length,0);
});

test("review requires a permitted account, a saved proposal and a reason for waivers",async t=>{
 const {read,submit}=await setup(t);
 assert.equal((await read("none")).status,401);
 assert.equal((await read("expired")).status,401);
 assert.equal((await read("other")).status,403);
 assert.equal((await submit("other",{decision:"approved"})).status,403);
 assert.equal((await read("owner","/api/hire-returns/archived/excess-review")).status,404);
 const rateRoute="/api/hire-returns/no-rate/excess-review";
 assert.deepEqual(await (await read("owner",rateRoute)).json(),{proposal:null,review:null});
 assert.equal((await submit("owner",{decision:"approved"},rateRoute)).status,409);
 assert.equal((await submit("valid",{decision:"waived",reason:"  "})).status,400);
 const waiver=await submit("valid",{decision:"waived",reason:"Synthetic waiver reason"});
 assert.equal(waiver.status,201);
 const {review}=await waiver.json();
 assert.equal(review.decision,"waived");
 assert.equal(review.reason,"Synthetic waiver reason");
});

test("one immutable decision uses the saved amount and leaves invoices, returns and ledger untouched",async t=>{
 const {app,read,submit}=await setup(t);
 const initial=await (await read("owner")).json();
 const request={decision:"approved",reason:"Meters reviewed",amountCents:1,reviewer:"Client-supplied identity"};
 const results=await Promise.all([submit("valid",request),submit("owner",{decision:"waived",reason:"Competing decision"})]);
 assert.deepEqual(results.map(result=>result.status).sort(),[201,409]);
 const winner=results[0].status===201?["valid",request]:["owner",{decision:"waived",reason:"Competing decision"}];
 const receipt=await submit(...winner);
 assert.equal(receipt.status,200);
 const decision=await receipt.json();
 assert.equal(decision.proposal.amountCents,10000);
 assert.equal(decision.review.reviewer,winner[0]==="valid"?"operator@example.invalid":"owner@example.invalid");
 assert.ok(Number.isFinite(Date.parse(decision.review.reviewedAt)));
 assert.equal(initial.review,null);
 assert.equal(receipt.headers.get("Cache-Control"),"no-store");
 assert.deepEqual(await (await read("owner")).json(),decision);
 assert.deepEqual((await (await read("owner","/api/hire-returns/finished")).json()).record,returned);
 assert.deepEqual((await (await read("owner","/api/invoices")).json()).invoices[0].payload,invoice);
 const ledger=await (await read("owner","/api/ledger")).json();
 assert.equal(ledger.revision,7);
 assert.deepEqual(ledger.record.jobs[0],job);
 assert.deepEqual(app.outbox,[]);
});
