// With the repository dependencies installed, run: node --test tests/ledger_reliability.test.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { openWorker, privateOrigin } from "./support/worker.mjs";

const source = await readFile(new URL("../src/worker.js", import.meta.url), "utf8");

async function fixture(t, options={}) {
 const customer = "Synthetic Hire";
 let beforeSigning;
 const worker = await openWorker({beforeSigning:db => beforeSigning?.(db),...options});
 t.after(() => worker.close());
 const request = async (path, body) => {
  const response = await worker.request(privateOrigin+path,{
   method:body?"POST":"GET",headers:{Origin:privateOrigin},body:body&&JSON.stringify(body)
  });
  return {status:response.status,data:await response.json()};
 };
 const paidJob = {id:"synthetic-job",customer,type:"dry",total:300,paid:true,days:1};
 const ledger = {jobs:[paidJob],expenses:[],deletedJobQuoteIds:[]};
 const first = await request("/api/ledger",{revision:0,record:ledger});
 assert.equal(first.status,200);
 const terms = (await request("/api/hire-agreement")).data;
 const safetyLabels = JSON.parse(source.match(/JSON\.stringify\(x\.safetyLabels\)!==JSON\.stringify\((\[[^\n]+?\])\)/)[1]);
 const signed = {
  customer,status:"out",safetyVersion:"DW625-PM000103-21.2-full-v1",
  safety:safetyLabels.map((_,index)=>index),safetyLabels,trainer:"Synthetic trainer",signer:"Synthetic signer",
  signatoryConfirmed:true,signatureCapturedAt:"2026-12-05T01:00:00Z",
  captureScope:Buffer.from(await crypto.subtle.digest("SHA-256",new TextEncoder().encode("test"))).toString("hex"),
  agreed:true,signature:"data:image/png;base64,dGVzdA==",
  agreementAccepted:true,agreementVersion:terms.version,agreementText:terms.text,
  attachmentSafety:[{name:"4-in-1 bucket",demonstrated:true}],
  out:"2026-12-05T09:00",due:"2026-12-06T09:00",start:"120",
  bond:500,held:500,allowance:6,excessRate:50,checksOut:Array.from({length:9},(_,index)=>index)
 };
 return {request,ledger,signed,setBeforeSigning: fn => {beforeSigning=fn;}};
}

test("a signed collection protects its ledger job while ordinary jobs can still be deleted", async t => {
 const {request,ledger,signed} = await fixture(t);
 const extra = {...ledger.jobs[0],id:"unsigned-job"};
 const added = await request("/api/ledger",{revision:1,record:{...ledger,jobs:[...ledger.jobs,extra]}});
 assert.equal(added.status,200);
 assert.equal((await request("/api/signed-handovers/synthetic-job",{record:signed})).status,200);
 const blocked = await request("/api/ledger",{revision:2,record:{...ledger,jobs:[extra]}});
 assert.equal(blocked.status,409);
 assert.match(blocked.data.error,/signed collection cannot be deleted/);
 assert.equal((await request("/api/ledger")).data.record.jobs.length,2);
 assert.deepEqual(await request("/api/ledger",{revision:2,record:ledger}),{status:200,data:{revision:3}});
 assert.deepEqual((await request("/api/ledger")).data.record,ledger);
});

test("a collection cannot become orphaned if a concurrent ledger deletion wins", async t => {
 const {request,ledger,signed,setBeforeSigning} = await fixture(t);
 setBeforeSigning(db => {
  db.prepare("UPDATE kml_ledger SET payload=?, revision=2 WHERE id=1").run(JSON.stringify({...ledger,jobs:[]}));
 });
 const failed = await request("/api/signed-handovers/synthetic-job",{record:signed});
 assert.equal(failed.status,409);
 assert.equal((await request("/api/signed-handovers/synthetic-job")).data.record,null);
});

test("recording a collection cannot supersede a newer draft from another device", async t => {
 const {request,signed} = await fixture(t);
 const draft = {stage:"collection",revision:0,editId:"another-device",record:{start:"125"}};
 assert.equal((await request("/api/hire-drafts/synthetic-job",draft)).status,200);
 const failed = await request("/api/signed-handovers/synthetic-job",{record:signed,draftRevision:0});
 assert.equal(failed.status,409);
 assert.equal((await request("/api/signed-handovers/synthetic-job")).data.record,null);
 assert.equal((await request("/api/hire-drafts/synthetic-job")).data.record.start,"125");
});

test("real-customer signing remains disabled with the pilot off", async t => {
 const {request,signed} = await fixture(t,{signedPilot:false});
 const blocked = await request("/api/signed-handovers/synthetic-job",{record:signed});
 assert.equal(blocked.status,403);
 assert.match(blocked.data.error,/pending approval/);
});

test("an abbreviated induction cannot authorise collection", async t => {
 const {request,signed} = await fixture(t);
 assert.equal(signed.safety.length,34);
 for(const record of [{...signed,safety:signed.safety.slice(0,10)}, {...signed,safetyVersion:"DW625-PM000103-21.2-short-v1"}, {...signed,attachmentSafety:[]}]){
  assert.equal((await request("/api/signed-handovers/synthetic-job",{record})).status,400);
 }
});
