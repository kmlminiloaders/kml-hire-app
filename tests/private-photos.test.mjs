import assert from "node:assert/strict";
import test from "node:test";
import { syntheticPhotoEnv } from "./support/photos.mjs";
import { openWorker, privateOrigin, quoteOrigin } from "./support/worker.mjs";

const customerId="45c0d347-6da3-452d-a8d1-40d6fb3db633";
const photoId="e666b5a4-ec4b-4d67-a1ac-71316ec39f81";
const photo=Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAADAAQDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABQb/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCZAKIZ/9k=", "base64");
const marker=Buffer.from("Exif\0\0dummy camera GPS");
const withMetadata=Buffer.concat([photo.subarray(0,2),Buffer.from([0xff,0xe1,0,marker.length+2]),marker,photo.subarray(2)]);
const before="/api/photos/before/synthetic-hire",after="/api/photos/after/synthetic-hire";
const licence="/api/photos/licence/"+customerId,vehicle="/api/photos/vehicle/"+customerId;

async function photoApp(t,photoEnv) {
 const app=await openWorker({photoEnv,signedPilot:false,seed(db){
  db.prepare("INSERT INTO customers(id,name,updated_at) VALUES (?, 'Synthetic customer', '2026-12-07')").run(customerId);
  db.prepare("INSERT INTO kml_ledger VALUES (1,?,1,'2026-12-07')").run(JSON.stringify({jobs:[
   {id:"synthetic-hire",type:"dry",customerId}, {id:"second-hire",type:"dry"}, {id:"wet-job",type:"wet"},
  ],expenses:[],deletedJobQuoteIds:[]}));
 }});
 t.after(app.close);
 const read=(path,session="valid")=>app.request(privateOrigin+path,{session});
 function save(path,body=photo,session="valid",headers={}) {
  return app.request(privateOrigin+path+"/"+photoId,{method:"PUT",session,body,
   headers:{Origin:privateOrigin,"Content-Type":"image/jpeg",...headers}});
 }
 return {app,read,save};
}

test("photo storage defaults off and a private session alone gives no photo permissions",async t=>{
 const config=syntheticPhotoEnv();
 config.KML_CUSTOMER_PHOTOS_ENABLED="false";
 config.KML_HIRE_PHOTOS_ENABLED="false";
 const {app,read,save}=await photoApp(t,config);
 assert.deepEqual(await (await read("/api/photos","owner")).json(),{hire:false,identity:false});
 assert.equal((await save(licence,photo,"owner")).status,403);
 assert.equal((await read(before,"owner")).status,403);
 assert.equal((await read(before,"none")).status,401);
 assert.equal((await read(licence,"expired")).status,401);
 assert.equal((await app.request(quoteOrigin+licence+"/"+photoId)).status,404);
 assert.equal(config.KML_HIRE_PHOTOS.objects.size+config.KML_CUSTOMER_PHOTOS.objects.size,0);
});

test("assigned staff can save only their authorised categories and only to existing records",async t=>{
 const config=syntheticPhotoEnv();
 const {app,read,save}=await photoApp(t,config);
 assert.deepEqual(await (await read("/api/photos")).json(),{hire:true,identity:false});
 assert.deepEqual(await (await read("/api/photos","owner")).json(),{hire:true,identity:true});
 assert.deepEqual(await (await read("/api/photos","other")).json(),{hire:false,identity:false});
 assert.equal((await save(before,photo,"other")).status,403);
 assert.equal((await save(licence)).status,403);
 assert.equal((await save(before,photo,"owner",{Origin:"https://elsewhere.example.invalid"})).status,401);
 assert.equal((await save("/api/photos/before/wet-job")).status,404);
 assert.equal((await save("/api/photos/before/missing-hire")).status,404);
 assert.equal((await save("/api/photos/vehicle/e666b5a4-ec4b-4d67-a1ac-71316ec39f81",photo,"owner")).status,404);
 assert.equal((await save(before)).status,201);
 assert.equal((await save(after)).status,201);
 assert.equal((await save(licence,photo,"owner")).status,201);
 assert.equal((await save(vehicle,photo,"owner")).status,201);
 assert.deepEqual([...config.KML_HIRE_PHOTOS.objects.keys()],[`hires/synthetic-hire/before/${photoId}`,`hires/synthetic-hire/after/${photoId}`]);
 assert.deepEqual([...config.KML_CUSTOMER_PHOTOS.objects.keys()],[`customers/${customerId}/licence/${photoId}`,`customers/${customerId}/vehicle/${photoId}`]);
 assert.equal((await read(licence+"/"+photoId)).status,403);
 assert.equal((await read("/api/photos/before/second-hire/"+photoId)).status,404);
 assert.equal((await read(before+"/"+photoId,"expired")).status,401);
 assert.equal((await read(licence+"/"+photoId,"owner")).headers.get("Cross-Origin-Resource-Policy"),"same-origin");
 const listed=await (await read(after,"owner")).json();
 assert.deepEqual(listed.photos.map(item=>item.id),[photoId]);
 assert.deepEqual(Object.keys(listed.photos[0]),["id","uploaded"]);
 assert.deepEqual(app.outbox,[]);
});

test("uploads have bounded size, strip camera metadata and retry without overwriting",async t=>{
 const config=syntheticPhotoEnv();
 const {read,save}=await photoApp(t,config);
 assert.equal((await save(before,"<html>invalid image</html>")).status,422);
 assert.equal((await save(before,Buffer.concat([photo,Buffer.from("trailing data")]))).status,422);
 assert.equal((await save(before,photo,"valid",{"Content-Type":"image/svg+xml"})).status,415);
 assert.equal((await save(before,Buffer.alloc(3*1024*1024+1))).status,413);
 const results=await Promise.all([save(before,withMetadata),save(before,withMetadata)]);
 assert.deepEqual(results.map(result=>result.status).sort(),[200,201]);
 const different=Buffer.from(photo);
 different[different.length-4]^=1;
 assert.equal((await save(before,different)).status,409);
 const result=await read(before+"/"+photoId);
 assert.equal(result.status,200);
 assert.equal(result.headers.get("Cache-Control"),"private, no-store");
 assert.equal(result.headers.get("Content-Type"),"image/jpeg");
 const saved=Buffer.from(await result.arrayBuffer());
 assert.equal(saved.includes(marker),false);
 assert.deepEqual(saved,Buffer.concat([photo.subarray(0,2),photo.subarray(20)]));
 const metadata=[...config.KML_HIRE_PHOTOS.objects.values()][0].customMetadata;
 assert.equal(metadata.uploadedBy,"test");
 assert.match(metadata.sha256,/^[a-f0-9]{64}$/);
});
