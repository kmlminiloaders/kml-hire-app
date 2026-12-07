import assert from "node:assert/strict";

class TestBucket {
 objects=new Map();

 async put(key,body,options) {
  assert.equal(options.onlyIf.get("If-None-Match"),"*");
  if (this.objects.has(key)) return null;
  const object={key,bytes:await body.arrayBuffer(),customMetadata:options.customMetadata,uploaded:new Date()};
  // Recheck after awaiting the upload to model R2's atomic condition.
  if (this.objects.has(key)) return null;
  this.objects.set(key,object);
  return object;
 }
 async head(key) { return this.objects.get(key) || null; }
 async get(key) {
  const object=await this.head(key);
  return object && {body:object.bytes};
 }
 async list({prefix,limit,cursor}) {
  const matching=[...this.objects.values()].filter(object=>object.key.startsWith(prefix));
  const start=Number(cursor || 0),end=start+limit;
  return {objects:matching.slice(start,end),truncated:end<matching.length,cursor:String(end)};
 }
}

export function syntheticPhotoEnv() {
 return {
  KML_HIRE_PHOTOS:new TestBucket(), KML_CUSTOMER_PHOTOS:new TestBucket(),
  KML_HIRE_PHOTOS_ENABLED:"true", KML_CUSTOMER_PHOTOS_ENABLED:"true",
  KML_PHOTO_ACCESS:JSON.stringify({"operator@example.invalid":["hire"],"owner@example.invalid":["hire","identity"]}),
 };
}
