import assert from "node:assert/strict";
import test from "node:test";
import { openWorker, privateOrigin, quoteOrigin } from "./support/worker.mjs";

const route="/api/business-settings";
const settings={wet:130,travelRate:1.5,freeKm:0,dry1:300,dry3:850,dry7:1750,minHours:2,excessRate:50,
 attachmentRates:[120,60,40,25,30,35,40,40],taxRate:30,gst:false,gstRate:10,fyStart:"2026-07-01",
 invoice:{abn:"00000000000",accountName:"Synthetic account",bsb:"000000",account:"00000000",terms:7}};
const flags={KML_SHARED_SETTINGS_ENABLED:"true",KML_STAFF_PERMISSIONS_ENABLED:"true",KML_STAFF_ROLES:JSON.stringify({
 "operator@example.invalid":"booking","other@example.invalid":"finance","owner@example.invalid":"owner"})};

const fetch=(app,session,body)=>app.request(privateOrigin+route,{session,method:body?"POST":"GET",
 headers:{Origin:privateOrigin},body:body&&JSON.stringify(body)});

test("shared business settings start empty and publish only approved fields for each role",async t=>{
 const app=await openWorker({staffEnv:flags});
 t.after(app.close);
 assert.equal((await fetch(app,"expired")).status,401);
 assert.equal((await app.request(quoteOrigin+route)).status,404);
 assert.deepEqual(await (await fetch(app,"owner")).json(),{settings:null,revision:0,canEdit:true});
 assert.equal((await fetch(app,"valid",{settings,revision:0})).status,403);
 const saved=await fetch(app,"owner",{settings:{...settings,apiKey:"synthetic-device-only"},revision:0});
 assert.equal(saved.headers.get("Cache-Control"),"no-store");
 assert.deepEqual(await saved.json(),{settings,revision:1,canEdit:true});
 const book=await (await fetch(app,"valid")).json(), finance=await (await fetch(app,"other")).json();
 assert.equal(book.settings.travelRate,1.5);
 assert.equal(book.settings.invoice,undefined);
 assert.equal(finance.settings.travelRate,undefined);
 assert.equal(finance.settings.invoice.terms,7);
 assert.equal(book.canEdit,false);
 assert.equal(finance.canEdit,false);
 assert.deepEqual(app.outbox,[]);
});

test("settings revisions reject conflicting saves and recognise a retry after a lost response",async t=>{
 const app=await openWorker({staffEnv:flags});
 t.after(app.close);
 assert.equal((await fetch(app,"owner",{settings:{...settings,wet:120},revision:0})).status,400);
 const body={settings,revision:0};
 assert.equal((await fetch(app,"owner",body)).status,200);
 assert.equal((await (await fetch(app,"owner",body)).json()).revision,1);
 const changed={...settings,travelRate:2};
 assert.equal((await (await fetch(app,"owner",{settings:changed,revision:1})).json()).revision,2);
 assert.equal((await fetch(app,"owner",{settings:{...settings,travelRate:3},revision:1})).status,409);
 assert.deepEqual(await (await fetch(app,"owner")).json(),{settings:changed,revision:2,canEdit:true});
});

test("production-style defaults leave shared settings inactive",async t=>{
 const app=await openWorker();
 t.after(app.close);
 assert.equal((await fetch(app,"valid")).status,404);
 assert.equal((await fetch(app,"valid",{settings,revision:0})).status,404);
});

test("only the owner publishes a valid refundable bond, including zero",async t=>{
 const app=await openWorker({staffEnv:flags});
 t.after(app.close);
 for(const dryBondCents of [-1,0.1,100000001,"500",null]){
  assert.equal((await fetch(app,"owner",{revision:0,settings:{...settings,dryBondCents}})).status,400);
 }
 for(const [revision,dryBondCents] of [50000,0].entries()){
  const payload={revision,settings:{...settings,dryBondCents}};
  assert.equal((await fetch(app,"valid",payload)).status,403);
  assert.equal((await fetch(app,"owner",payload)).status,200);
  assert.equal((await (await fetch(app,"valid")).json()).settings.dryBondCents,dryBondCents);
  assert.equal((await (await fetch(app,"other")).json()).settings.dryBondCents,undefined);
 }
});
