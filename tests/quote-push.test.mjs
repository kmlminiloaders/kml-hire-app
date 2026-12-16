import test from 'node:test';
import assert from 'node:assert/strict';
import {openWorker,privateOrigin,quoteOrigin} from './support/worker.mjs';
import {pushAcceptance,serviceWorker} from '../src/quote-push.js';

test('device registration is off by default and restricted to designated owner and approved providers',async t=>{
 let value;
 const staffEnv={KML_STAFF_ROLES:'{"owner@example.invalid":"owner"}',KML_PUSH_OWNER_SUB:'owner',
   KML_PUSH_OWNER_EMAIL:'owner@example.invalid',KML_PUSH_CONTACT:'mailto:owner@example.invalid',
   KML_VAPID_JWK:'dummy',KML_VAPID_PUBLIC:'a'.repeat(87),
   KML_PUSH_STORE:{put:async(k,v)=>{value=JSON.parse(v)}}};
 const disabled=await openWorker({staffEnv});
 assert.equal((await disabled.request(privateOrigin+'/quote-alerts/sw.js',{session:'owner'})).status,404);
 disabled.close();
 const app=await openWorker({staffEnv:{...staffEnv,KML_QUOTE_PUSH:'true'}});
 t.after(app.close);
 const endpoint='https://fcm.googleapis.com/fcm/send/dummy';
 const register=(session,url=endpoint,origin=privateOrigin)=>app.request(privateOrigin+'/api/quote-device',{
   session,method:'POST',headers:{Origin:origin},body:JSON.stringify({endpoint:url})});
 assert.equal((await register('valid')).status,403);
 assert.equal((await register('owner',endpoint,quoteOrigin)).status,401);
 assert.equal((await register('owner','https://example.invalid/device')).status,400);
 assert.equal(value,undefined);
 assert.equal((await register('owner')).status,200);
 assert.equal(value.endpoint,endpoint);
 assert.equal(await (await app.request(privateOrigin+'/quote-alerts/sw.js',{session:'owner'})).text(),serviceWorker);
 assert.equal((await app.request(quoteOrigin+'/quote-alerts/sw.js')).status,404);
});

test('signed owner ping has empty payload, no redirects and no delivery after role removal',async t=>{
 const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 const device={endpoint:'https://web.push.apple.com/dummy',email:'owner@example.invalid',sub:'test'};
 const env={KML_QUOTE_PUSH:'true',KML_PUSH_OWNER_EMAIL:device.email,KML_PUSH_OWNER_SUB:'test',
  KML_PUSH_STORE:{get:async()=>device},KML_STAFF_ROLES:JSON.stringify({[device.email]:'owner'}),
  KML_PUSH_CONTACT:'mailto:owner@example.invalid',KML_VAPID_JWK:JSON.stringify(await crypto.subtle.exportKey('jwk',pair.privateKey)),
  KML_VAPID_PUBLIC:Buffer.from(await crypto.subtle.exportKey('raw',pair.publicKey)).toString('base64url')};
 const mock=t.mock.method(globalThis,'fetch',async()=>({ok:true}));
 await pushAcceptance(env);
 env.KML_STAFF_ROLES='{}';
 await pushAcceptance(env);
 assert.equal(mock.mock.callCount(),1);
 const [url,opts]=mock.mock.calls[0].arguments;
 assert.equal(url,device.endpoint);
 assert.equal(opts.body.length,0);
 assert.equal(opts.redirect,'error');
 const [head,body,sig]=opts.headers.Authorization.slice(8).split(',')[0].split('.');
 assert.equal(JSON.parse(Buffer.from(body,'base64url')).aud,'https://web.push.apple.com');
 assert.ok(await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},pair.publicKey,Buffer.from(sig,'base64url'),Buffer.from(head+'.'+body)));
});

test('closed app worker displays only a generic alert and opens the private origin',async()=>{
 const events={},shown=[],opened=[];
 const scope={addEventListener:(name,handler)=>events[name]=handler,registration:{
   showNotification:async(title,options)=>shown.push({title,...options})}};
 const clients={openWindow:async path=>opened.push(path)};
 new Function('self','clients',serviceWorker)(scope,clients);
 let done;
 const waitUntil=promise=>done=promise;
 events.push({waitUntil,data:'Dummy private customer'});
 await done;
 assert.equal(shown.length,1);
 assert.equal(shown[0].silent,false);
 assert.doesNotMatch(JSON.stringify(shown),/Dummy/);
 events.notificationclick({waitUntil,notification:{close(){}}});
 await done;
 assert.deepEqual(opened,['/']);
});
