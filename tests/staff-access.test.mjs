import assert from "node:assert/strict";
import test from "node:test";
import { openWorker, privateOrigin, quoteOrigin } from "./support/worker.mjs";

const enabled={KML_STAFF_PERMISSIONS_ENABLED:"true",KML_STAFF_ROLES:JSON.stringify({
 "owner@example.invalid":"owner", "operator@example.invalid":"staff",
})};

test("opt-in staff policy protects the management app without interrupting the public quote site",async t=>{
 const app=await openWorker({staffEnv:enabled,seed(db){
  db.prepare(`INSERT INTO quotes(id,quote_number,token,status,customer,hire_type,items_json,subtotal,total,created_at)
   VALUES('staff-test','KML-1','synthetic-staff-quote','sent','Dummy customer','wet','[]',100,100,'2026-12-07')`).run();
 }});
 t.after(app.close);
 for(const path of ["/","/api/ledger","/api/customers","/api/photos"]){
  assert.equal((await app.request(privateOrigin+path,{session:"other"})).status,403);
  assert.equal((await app.request(privateOrigin+path,{session:"expired"})).status,401);
  assert.equal((await app.request(privateOrigin+path,{session:"valid"})).status,200);
 }
 const ledger=await app.request(privateOrigin+"/api/ledger");
 assert.equal(ledger.headers.get("Cache-Control"),"no-store");
 assert.equal((await app.request(quoteOrigin+"/q/synthetic-staff-quote")).status,200);
 assert.deepEqual(await (await app.request(privateOrigin+"/api/photos",{session:"owner"})).json(),{hire:false,identity:false});
});

test("only assigned owners can preview, archive or restore a cleanup",async t=>{
 const app=await openWorker({staffEnv:enabled});
 t.after(app.close);
 const staffPage=await (await app.request(privateOrigin+"/")).text();
 const ownerPage=await (await app.request(privateOrigin+"/",{session:"owner"})).text();
 assert.match(staffPage,/id="cleanupPreview" hidden/);
 assert.doesNotMatch(ownerPage,/id="cleanupPreview" hidden/);
 for(const [path,method] of [["/api/cleanup-preview","POST"],["/api/cleanup-archive","POST"],
  ["/api/cleanup-archive","GET"],["/api/cleanup-archive/restore","POST"]]){
  const opts={method,headers:{Origin:privateOrigin},body:method==="POST"?"{}":undefined};
  assert.equal((await app.request(privateOrigin+path,opts)).status,403);
  assert.notEqual((await app.request(privateOrigin+path,{...opts,session:"owner"})).status,403);
 }
 assert.deepEqual(app.outbox,[]);
});

test("an invalid allowlist fails closed only if staff enforcement is enabled",async t=>{
 const app=await openWorker({staffEnv:{...enabled,KML_STAFF_ROLES:"invalid JSON"}});
 try{
  assert.equal((await app.request(privateOrigin+"/api/ledger",{session:"owner"})).status,403);
 }finally{app.close();}
 const disabled=await openWorker({staffEnv:{KML_STAFF_ROLES:"invalid JSON"}});
 t.after(disabled.close);
 assert.equal((await disabled.request(privateOrigin+"/api/ledger",{session:"other"})).status,200);
});

test("staff permission changes apply to the next request from an existing session",async t=>{
 const app=await openWorker({staffEnv:enabled,signedPilot:false});
 t.after(app.close);
 const open=(path,session)=>app.request(privateOrigin+path,{session});
 const routes=["/","/api/ledger","/api/customers","/api/invoices","/api/photos","/api/hire-drafts/dummy-hire"];
 assert.equal((await open("/api/invoices")).status,200);
 app.setStaffRoles({"owner@example.invalid":"owner","operator@example.invalid":"booking"});
 assert.equal((await open("/api/customers")).status,200);
 assert.equal((await open("/api/invoices")).status,403);
 app.setStaffRoles({"owner@example.invalid":"owner","operator@example.invalid":"finance"});
 assert.equal((await open("/api/invoices")).status,200);
 assert.equal((await open("/api/customers")).status,403);
 app.setStaffRoles({"owner@example.invalid":"owner"});
 for(const path of routes)assert.equal((await open(path)).status,403,path);
 for(const path of routes.slice(0,-1))assert.equal((await open(path,"owner")).status,200,path);
 assert.deepEqual(app.outbox,[]);
});
