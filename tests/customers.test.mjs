import assert from "node:assert/strict";
import test from "node:test";
import { openWorker, privateOrigin, quoteOrigin } from "./support/worker.mjs";

const profile = {name:"Repeat Synthetic Customer",phone:"0400 123 456",email:"repeat@example.invalid",
 address:"Private billing address",notes:"Synthetic staff-only note",revision:0};

function staff(app, path, data, options = {}) {
 return app.request(privateOrigin + path, {method:data ? "POST" : "GET",headers:{Origin:privateOrigin},
  body:data && JSON.stringify(data),...options});
}

test("the private register distinguishes profiles, validates input and prevents stale overwrites", async t => {
 const app = await openWorker();
 t.after(app.close);
 const id = crypto.randomUUID(), second = crypto.randomUUID(), path = "/api/customers/" + id;
 assert.equal((await staff(app,"/api/customers",null,{session:"none"})).status,401);
 assert.equal((await staff(app,path,profile,{session:"expired"})).status,401);
 assert.equal((await staff(app,path,profile,{headers:{Origin:quoteOrigin}})).status,401);
 assert.equal((await app.request(quoteOrigin+"/api/customers")).status,404);
 assert.equal((await staff(app,path,{...profile,email:"invalid"})).status,400);
 const first = await staff(app,path,profile);
 assert.equal(first.status,201);
 assert.equal(first.headers.get("Cache-Control"),"no-store");
 assert.equal((await staff(app,path,profile)).status,200);
 assert.equal((await staff(app,"/api/customers/"+second,{...profile,email:"other@example.invalid",phone:"+61 (2) 8000.1000"})).status,201);
 const matches = await (await staff(app,"/api/customers/search",{query:"synthetic"})).json();
 assert.deepEqual(new Set(matches.customers.map(customer=>customer.id)),new Set([id,second]));
 assert.ok(matches.customers.every(customer=>!Object.hasOwn(customer,"notes")));
 for(const [query,expected] of [["0400123456",id],["+61 400 123 456",id],["(02) 8000 1000",second]]){
  const phone=await (await staff(app,"/api/customers/search",{query})).json();
  assert.deepEqual(phone.customers.map(customer=>customer.id),[expected]);
 }
 assert.deepEqual((await (await staff(app,"/api/customers/search",{query:"%"})).json()).customers,[]);
 const edit = {...profile,revision:1,phone:"0400 222 333"};
 assert.equal((await (await staff(app,path,edit)).json()).customer.revision,2);
 assert.equal((await staff(app,path,edit)).status,200);
 assert.equal((await staff(app,path,{...edit,phone:"0400 000 000"})).status,409);
 assert.equal((await (await staff(app,path)).json()).customer.phone,edit.phone);
});

test("explicit links carry booking history and quote details remain private", async t => {
 const app = await openWorker();
 t.after(app.close);
 const id = crypto.randomUUID(), path = "/api/customers/" + id;
 assert.equal((await staff(app,path,profile)).status,201);
 const quote = {customer:profile.name,customerId:id,customerAddress:profile.address,email:profile.email,hireType:"wet",
  location:"Synthetic job site",items:[{description:"Wet hire",amount:300}]};
 assert.equal((await staff(app,"/api/quotes",{...quote,customerId:crypto.randomUUID()})).status,409);
 const created = await staff(app,"/api/quotes",quote);
 assert.equal(created.status,201);
 const saved = await created.json();
 const {quotes:[internal]} = await (await staff(app,"/api/quotes")).json();
 assert.equal(internal.customer_id,id);
 assert.equal(internal.customer_address,profile.address);
 const share = await (await staff(app,"/api/quotes/"+saved.id+"/share",{})).json();
 const publicPage = await (await app.request(share.acceptUrl)).text();
 const {html:printed} = await (await staff(app,"/api/quote-print",{...quote,total:300,quoteNumber:saved.quoteNumber})).json();
 assert.match(publicPage,/Synthetic job site/);
 for(const document of [publicPage,printed]){
  assert.match(document,/<img[^>]+alt="Kendenup Mini Loaders"/);
  for(const privateValue of [id,profile.address,profile.notes]) assert.ok(!document.includes(privateValue));
 }
 const linked = {id:"linked-job",customer:profile.name,customerId:id,customerAddress:profile.address,type:"wet",total:300,paid:false};
 const legacy = {id:"legacy-job",customer:profile.name,type:"wet",total:200,paid:false};
 const converted = {...legacy,id:"converted-job",quoteId:saved.id};
 const record = {jobs:[linked,legacy,converted],expenses:[],deletedJobQuoteIds:[]};
 assert.equal((await staff(app,"/api/ledger",{revision:0,record})).status,200);
 const {jobs,quotes} = await (await staff(app,path)).json();
 assert.deepEqual(jobs.map(job=>job.id),["converted-job","linked-job"]);
 assert.deepEqual(quotes.map(item=>item.id),[saved.id]);
 assert.equal((await staff(app,path,{...profile,revision:1,address:"Changed profile address"})).status,200);
 assert.deepEqual((await (await staff(app,"/api/ledger")).json()).record,record);
 assert.equal((await (await staff(app,"/api/quotes/"+saved.id)).json()).customer_address,profile.address);
});

test("two staff devices can save quotes concurrently with distinct numbers",async t=>{
 const fixtureQuote=(db,id,number)=>db.prepare(`INSERT INTO quotes(id,quote_number,token,status,customer,hire_type,items_json,subtotal,total,created_at)
   VALUES(?,?,?,'draft','Synthetic fixture','wet','[]',200,200,'2026-12-08')`).run(id,number,"dummy-token-"+id);
 const app=await openWorker({
  seed:db=>fixtureQuote(db,"existing","KML-0050"),
  // A second device commits while this device is waiting for its linked save.
  beforeBatch:db=>fixtureQuote(db,"other-device","KML-0002"),
 });
 t.after(app.close);
 const id=crypto.randomUUID();
 assert.equal((await staff(app,"/api/customers/"+id,profile)).status,201);
 const template={customer:profile.name,email:profile.email,hireType:"wet",items:[{description:"Site work",amount:300}]};
 const linked=await staff(app,"/api/quotes",{...template,customerId:id,customerAddress:profile.address});
 assert.equal(linked.status,201);
 assert.equal((await linked.json()).quoteNumber,"KML-0051");
 const standalone=await Promise.all(["valid","other"].map((session,index)=>
  staff(app,"/api/quotes",{...template,customer:"Synthetic hire "+index},{session})));
 assert.deepEqual(standalone.map(result=>result.status),[201,201]);
 const numbers=await Promise.all(standalone.map(async result=>(await result.json()).quoteNumber));
 assert.deepEqual(numbers.sort(),["KML-0052","KML-0053"]);
 const {quotes}=await (await staff(app,"/api/quotes")).json();
 assert.equal(quotes.find(q=>q.customer===profile.name).customer_id,id);
 assert.equal(quotes.find(q=>q.id==="other-device").quote_number,"KML-0002");
 assert.equal(quotes.find(q=>q.id==="existing").quote_number,"KML-0050");
 assert.ok(quotes.every(q=>q.status==="draft"));
 assert.deepEqual(app.outbox,[]);
});
