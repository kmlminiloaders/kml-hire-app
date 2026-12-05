// With the repository dependencies installed, run: node --test tests/ledger_reliability.test.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import worker from "../src/worker.js";

const host = "https://app.kmlminiloaders.com.au";
const source = await readFile(new URL("../src/worker.js", import.meta.url), "utf8");
const accessValue = name => source.match(new RegExp(`const ${name}="([^"]+)"`))[1];
const issuer = accessValue("ACCESS_ISSUER");
const audience = accessValue("ACCESS_AUD");
const schema = await readFile(new URL("../schema.sql", import.meta.url), "utf8");

async function fixture(t) {
 const db = new DatabaseSync(":memory:");
 t.after(() => db.close());
 db.exec(schema);
 const algorithm = {name:"RSASSA-PKCS1-v1_5", hash:"SHA-256"};
 const keys = await crypto.subtle.generateKey(
  {...algorithm, modulusLength:2048, publicExponent:new Uint8Array([1,0,1])},
  true,
  ["sign","verify"]
 );
 const jwk = {...await crypto.subtle.exportKey("jwk",keys.publicKey),kid:"test"};
 const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
 const epoch = Math.floor(Date.now()/1000);
 const customer = "Synthetic Hire";
 const unsigned = [
  encode({alg:"RS256",kid:"test"}),
  encode({iss:issuer,aud:[audience],exp:epoch+300,iat:epoch,email:"operator@example.invalid",sub:"test"})
 ].join(".");
 const signature = await crypto.subtle.sign(algorithm,keys.privateKey,new TextEncoder().encode(unsigned));
 const headers = {"Origin":host,"Cf-Access-Jwt-Assertion":unsigned+"."+Buffer.from(signature).toString("base64url")};
 t.mock.method(globalThis,"fetch",async url => {
  assert.equal(url,issuer+"/cdn-cgi/access/certs");
  return Response.json({keys:[jwk]});
 });

 let beforeSigning;
 const env = {KML_SIGNED_PILOT:"true", DB:{prepare(query) {
  const statement = db.prepare(query);
  const bind = (...args) => ({
   first: async () => {
    if(query.includes("INSERT INTO signed_handovers") && beforeSigning)beforeSigning();
    return statement.get(...args);
   },
   run: async () => statement.run(...args)
  });
  return {...bind(),bind};
 }}};
 const request = async (path, body) => {
  const response = await worker.fetch(new Request(host+path,{
   method:body?"POST":"GET",headers,body:body&&JSON.stringify(body)
  }),env);
  return {status:response.status,data:await response.json()};
 };
 const paidJob = {id:"synthetic-job",customer,type:"dry",total:300,paid:true,days:1};
 const ledger = {jobs:[paidJob],expenses:[],deletedJobQuoteIds:[]};
 const first = await request("/api/ledger",{revision:0,record:ledger});
 assert.equal(first.status,200);
 const terms = (await request("/api/hire-agreement")).data;
 const safetyLabels = JSON.parse(source.match(/JSON\.stringify\(x\.safetyLabels\)!==JSON\.stringify\((\[[^\n]+?\])\)/)[1]);
 const signed = {
  customer,status:"out",safetyVersion:"DW625-PM000103-21.2-short-v1",
  safety:safetyLabels.map((_,index)=>index),safetyLabels,trainer:"Synthetic trainer",signer:"Synthetic signer",
  agreed:true,signature:"data:image/png;base64,dGVzdA==",
  agreementAccepted:true,agreementVersion:terms.version,agreementText:terms.text,
  attachmentSafety:[{name:"4-in-1 bucket",demonstrated:true}],
  out:"2026-12-05T09:00",due:"2026-12-06T09:00",start:"120",
  bond:500,held:500,allowance:6,excessRate:50,checksOut:Array.from({length:9},(_,index)=>index)
 };
 return {db,request,ledger,signed,setBeforeSigning: fn => {beforeSigning=fn;}};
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
 const {db,request,ledger,signed,setBeforeSigning} = await fixture(t);
 setBeforeSigning(() => {
  db.prepare("UPDATE kml_ledger SET payload=?, revision=2 WHERE id=1").run(JSON.stringify({...ledger,jobs:[]}));
 });
 const failed = await request("/api/signed-handovers/synthetic-job",{record:signed});
 assert.equal(failed.status,409);
 assert.equal((await request("/api/signed-handovers/synthetic-job")).data.record,null);
});
