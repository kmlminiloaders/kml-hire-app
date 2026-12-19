import assert from "node:assert/strict";
import test from "node:test";
import { openWorker, privateOrigin, quoteOrigin } from "./support/worker.mjs";

const path = "/api/hire-drafts/isolated-dry-hire";
const id = "isolated-dry-hire";
const seed = db => {
 db.prepare("INSERT INTO kml_ledger VALUES (1,?,1,'')").run(JSON.stringify({jobs:[{id,type:"dry"}]}));
};

test("cloud drafts are private, omit signatures, and reject concurrent edits without losing the saved copy", async t => {
 const app = await openWorker({seed});
 t.after(app.close);
 const request = (method = "GET", body, options = {}) => app.request(privateOrigin + path, {
  method, headers:{Origin:privateOrigin}, body:body === undefined ? undefined : JSON.stringify(body), ...options
 });
 const first = {stage:"collection",revision:0,editId:"first-edit",record:{start:"120",excessRate:"62.5",signature:"dummy",signer:"dummy",agreementAccepted:true,status:"out"}};
 assert.equal((await request("GET", undefined, {session:"none"})).status, 401);
 assert.equal((await request("POST", first, {session:"expired"})).status, 401);
 assert.equal((await request("POST", first, {headers:{Origin:quoteOrigin}})).status, 401);
 assert.equal((await app.request(quoteOrigin + path)).status, 404);
 assert.equal((await request("GET")).headers.get("Cache-Control"), "no-store");
 assert.deepEqual(await (await request("POST", first)).json(), {revision:1});
 assert.deepEqual(await (await request("POST", first)).json(), {revision:1});
 assert.equal((await request("POST", {...first, editId:"other-edit", record:{start:"125"}})).status, 409);
 const saved = await (await request()).json();
 assert.equal(saved.record.start, "120");
 assert.equal(saved.record.excessRate, "62.5");
 for (const key of ["signature","signer","agreementAccepted","status"]) assert.ok(!Object.hasOwn(saved.record,key));
 assert.equal((await request("POST", {...first,stage:"return"})).status, 409);
});

test("a recorded collection starts a separate return draft and a recorded return closes it", async t => {
 let database;
 const app = await openWorker({seed(db){seed(db);database=db;}});
 t.after(app.close);
 const request = (method, body) => app.request(privateOrigin + path, {
  method, headers:{Origin:privateOrigin}, body:body && JSON.stringify(body)
 });
 database.prepare("INSERT INTO signed_handovers VALUES (?,?,?)").run(id,JSON.stringify({status:"out",signature:"dummy"}),"now");
 const initial = await (await request("GET")).json();
 assert.deepEqual(initial, {stage:"return",record:null,revision:0,handover:{status:"out"}});
 const draft = {stage:"return",editId:"return-edit",revision:0,record:{end:"120",notesBack:"Synthetic return",agreementText:"skip"}};
 assert.deepEqual(await (await request("POST",draft)).json(),{revision:1});
 assert.deepEqual((await (await request("GET")).json()).record,{end:"120",notesBack:"Synthetic return",inspectionsBack:[]});
 database.prepare("INSERT INTO hire_returns VALUES (?,?,?)").run(id,JSON.stringify({status:"returned"}),"now");
 assert.equal((await request("POST",draft)).status,409);
 assert.deepEqual(await (await request("GET")).json(),{stage:"complete",record:null,revision:0,handover:{status:"returned"}});
});

test("signing progress keys stay private, stable and distinct across Access users", async t=>{
 const app=await openWorker({seed});
 t.after(app.close);
 const route="/api/hire-drafts/signing/key";
 const get=(session,origin=privateOrigin)=>app.request(privateOrigin+route,{session,method:"POST",headers:{Origin:origin},body:"{}"});
 for(const session of ["none","expired"])assert.equal((await get(session)).status,401);
 assert.equal((await get("valid",quoteOrigin)).status,401);
 const response=await get("valid");
 assert.equal(response.headers.get("Cache-Control"),"no-store");
 const first=await response.json();
 assert.equal(atob(first.secret).length,32);
 assert.deepEqual(await (await get("valid")).json(),first);
 const second=await (await get("other")).json();
 assert.notEqual(second.secret,first.secret);
 assert.notEqual(second.scope,first.scope);
});

test("rehearsal requires explicit owner even without role enforcement and never writes business tables",async t=>{
 let db;
 const app=await openWorker({seed:d=>{db=d;seed(d)}});
 t.after(app.close);
 const snapshot=()=>["kml_ledger","handover_drafts","signed_handovers","hire_returns","invoices","receipts","customers"].map(table=>db.prepare("SELECT * FROM "+table).all());
 const before=snapshot();
 const home=async session=>(await app.request(privateOrigin+"/",{session})).text();
 const page=session=>app.request(privateOrigin+"/signature-rehearsal",{session});
 const key=(session,origin=privateOrigin)=>app.request(privateOrigin+"/api/signature-rehearsal/key",{method:"POST",session,headers:{Origin:origin},body:"{}"});
 assert.doesNotMatch(await home("owner"),/href="\/signature-rehearsal"/);
 assert.equal((await key("owner")).status,403);
 app.setStaffRoles({"owner@example.invalid":"owner","operator@example.invalid":"booking","other@example.invalid":"finance"});
 for(const session of ["none","expired","valid","other"]){
  assert.equal((await page(session)).status,403);
  assert.equal((await key(session)).status,403);
 }
 assert.equal((await key("owner",quoteOrigin)).status,403);
 assert.equal((await page("owner")).status,200);
 assert.equal((await key("owner")).status,200);
 assert.deepEqual(snapshot(),before);
});
