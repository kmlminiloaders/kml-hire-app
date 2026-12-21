import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
const {default:worker, CollectionLab} = process.env.KML_TEST_BUNDLE === "1"
  ? await import("../../.wrangler/ci/worker.js")
  : await import("../../src/worker.js");

const source = await readFile(new URL("../../src/worker.js", import.meta.url), "utf8");
const schema = await readFile(new URL("../../schema.sql", import.meta.url), "utf8");
const accessValue = name => source.match(new RegExp(`const ${name}="([^"]+)"`))[1];
export const privateOrigin = "https://" + accessValue("ACCESS_HOST");
export const quoteOrigin = "https://quotes.kmlminiloaders.com.au";
const issuer = accessValue("ACCESS_ISSUER");
const audience = accessValue("ACCESS_AUD");

async function accessTokens() {
 const algorithm = {name:"RSASSA-PKCS1-v1_5", hash:"SHA-256"};
 const keys = await crypto.subtle.generateKey(
  {...algorithm, modulusLength:2048, publicExponent:new Uint8Array([1,0,1])},
  true,
  ["sign","verify"]
 );
 const jwk = {...await crypto.subtle.exportKey("jwk",keys.publicKey),kid:"test"};
 const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
 const epoch = Math.floor(Date.now()/1000);
 const header = encode({alg:"RS256",kid:"test"});
 async function sign(exp,email="operator@example.invalid",sub="test") {
  const payload = encode({iss:issuer,aud:[audience],exp,iat:epoch,email,sub});
  const unsigned = header+"."+payload;
  const signature = await crypto.subtle.sign(algorithm,keys.privateKey,new TextEncoder().encode(unsigned));
  return unsigned+"."+Buffer.from(signature).toString("base64url");
 }
 const current=epoch+3600;
 return {jwk,valid:await sign(current),expired:await sign(epoch-1),
  owner:await sign(current,"owner@example.invalid","owner"),other:await sign(current,"other@example.invalid","other")};
}

export async function openWorker({beforeSigning,beforeBatch,seed,signedPilot=true,photoEnv,staffEnv}={}) {
 const {jwk,...tokens} = await accessTokens();
 const db = new DatabaseSync(":memory:");
 db.exec(schema);
 seed?.(db);
 const outbox = [];
 const unexpected = [];
 let emailStatus = 200;
 const originalFetch = globalThis.fetch;
 globalThis.fetch = async function(url, options) {
  if(url === issuer+"/cdn-cgi/access/certs")return Response.json({keys:[jwk]});
  if(url === "https://api.resend.com/emails"){
   const message = JSON.parse(options.body);
   assert.ok(message.to.length && message.to.every(address => /@example\.invalid$/i.test(address)),
    "Email tests must address only dummy recipients");
   outbox.push({...message,providerStatus:emailStatus});
   return Response.json({}, {status:emailStatus});
  }
  unexpected.push(String(url));
  throw Error("Outbound request blocked by the test fixture");
 };

 const labs = new Map();
 const env = {
  COLLECTION_LAB:{
   idFromName:key=>key,
   get(key){
    assert.match(key,/^TEST-ONLY-67(?:-full|-partial)?$/);
    if(labs.has(key))return labs.get(key).object;
    const lab=new DatabaseSync(":memory:");
    const entry={lab};
    labs.set(key,entry);
    return entry.object = new CollectionLab({storage:{sql:{
     exec(query,...args){
      const rows=lab.prepare(query).all(...args);
      return {toArray:()=>rows};
     }
    }}});
   }
  },
  ...photoEnv,
  ...staffEnv,
  KML_SIGNED_PILOT:String(signedPilot), KML_PRIVATE_ONLY:"true",
  RESEND_API_KEY:"synthetic", EMAIL_FROM:"Test KML <sender@example.invalid>", OWNER_EMAIL:"owner@example.invalid",
  DB:{
   async batch(statements){
    beforeBatch?.(db);
    db.exec("BEGIN");
    try{
     const results=[];
     for(const statement of statements)results.push(await statement.all());
     db.exec("COMMIT");
     return results;
    }catch(error){
     db.exec("ROLLBACK");
     throw error;
    }
   },
   prepare(query){
   const statement = db.prepare(query);
   const bind = (...args) => ({
    first:async () => {
     if(beforeSigning && query.includes("INSERT INTO signed_handovers"))beforeSigning(db);
     return statement.get(...args) ?? null;
    },
    all:async () => ({results:statement.all(...args)}),
    run:async () => statement.run(...args)
   });
   return {...bind(),bind};
   }
  }
 };

 function request(url,{method="GET",headers={},body,bodyBase64,session="valid"}={}) {
  const origin = new URL(url).origin;
  assert.ok([privateOrigin,quoteOrigin].includes(origin),"Production or external navigation is blocked");
  const input = new Headers(headers);
  input.delete("Cf-Access-Jwt-Assertion");
  if(origin===privateOrigin && session!=="none"){
   assert.ok(Object.hasOwn(tokens,session),"Invalid test session");
   input.set("Cf-Access-Jwt-Assertion",tokens[session]);
  }
  return worker.fetch(new Request(url,{method,headers:input,body:bodyBase64 ? Buffer.from(bodyBase64,"base64") : body}),env);
 }

 return {
  request,outbox,unexpected,
  setEmailStatus:status => {emailStatus=status;},
  setStaffRoles:roles => {env.KML_STAFF_ROLES=JSON.stringify(roles);},
  close(){
   globalThis.fetch=originalFetch;
   for(const {lab} of labs.values()) lab.close();
   db.close();
  }
 };
}
