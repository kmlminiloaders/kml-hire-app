import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const yaml=readFileSync(new URL('../.github/workflows/verify-worker-bindings.yml',import.meta.url),'utf8');
const script=yaml.split("node <<'NODE'\n")[1].split('\n          NODE')[0].replace(/^          /gm,'');
const ids=['d6333722-a9a4-4863-83f0-b5644b9cffce','1bf9e350-5e5f-410c-ac80-d8c1a76e20ec'];
const sentinel='private-test-value';
async function run(mutate=()=>{},status=200){
 const calls=[],output=[];
 const env={CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32),CLOUDFLARE_API_TOKEN:sentinel,GITHUB_STEP_SUMMARY:'summary'};
 const process={env,exitCode:0};
 const base='https://api.cloudflare.com/client/v4/accounts/'+env.CLOUDFLARE_ACCOUNT_ID+'/workers/scripts/kml-hire-api/';
 const fetch=async(url,opts)=>{
  calls.push({url,method:opts.method,redirect:opts.redirect});
  const id=url.split('/').at(-1);
  const bindings=[
   {name:'DB',type:'d1',id:sentinel},
   {name:'KML_STAFF_ROLES',type:'secret_text',text:sentinel},
   {name:'KML_SIGNED_PILOT',type:'plain_text',text:'true'},
   {name:'KML_DRY_PAYMENT_STAFF',type:'secret_text',text:sentinel},
   {name:'KML_STAFF_PERMISSIONS_ENABLED',type:'plain_text',text:'true'},
   {name:'KML_QUOTE_FIRST',type:'plain_text',text:'true'},
   {name:'COLLECTION_LAB',type:'durable_object_namespace',class_name:'CollectionLab'},
   {name:'OTHER',type:'plain_text',text:sentinel}
  ];
  const result=id==='deployments'?{deployments:ids.map(v=>({id:v,versions:[{version_id:v,percentage:100}]}))}:{id,resources:{bindings}};
  mutate(result,calls.length);
  return {status,ok:status===200,json:async()=>({success:true,result,errors:[sentinel]})};
 };
 await vm.runInNewContext(script,{process,fetch,AbortSignal,console:{error:x=>output.push(x)},
  require:()=>({appendFileSync:(_,s)=>output.push(s)})});
 const report=output.join('');
 assert(!report.includes(sentinel));
 assert(!report.includes(env.CLOUDFLARE_ACCOUNT_ID));
 assert.deepEqual(calls,['deployments',...ids.map(id=>'versions/'+id),'deployments'].slice(0,calls.length)
  .map(path=>({url:base+path,method:'GET',redirect:'error'})));
 return {code:process.exitCode,report,count:calls.length};
}

test('manual only, main only, no checkout or deploy',()=>{
 assert.match(yaml,/on:\n  workflow_dispatch:\n\npermissions: \{\}/);
 assert.match(yaml,/github.ref == 'refs\/heads\/main'/);
 assert.doesNotMatch(yaml,/uses:|wrangler |workflow_call:|schedule:|push:|pull_request:/);
});
test('compares live and previous versions with redacted secrets and verifies traffic twice',async()=>{
 const r=await run();
 assert.equal(r.code,0);
 assert.equal(r.count,4);
 assert.match(r.report,/KML_STAFF_PERMISSIONS_ENABLED — PASS/);
});
test('rejects changes without exposing values',async()=>{
 for(const change of [
  b=>b.splice(1,1), b=>b.pop(), b=>b[2].text=sentinel, b=>b[4].text='false',
  b=>b[1].type='plain_text', b=>b.shift(), b=>b[0].id='changed', b=>b[7].text='changed',
  b=>b[6].class_name='changed', b=>b.push({name:'KML_STAFF_PERMISSIONS_ENABLED',type:'secret_text'})
 ])assert.equal((await run(r=>{if(r.id===ids[0])change(r.resources.bindings)})).code,1);
});
test('fails closed on split traffic, incomplete history, wrong release, changed deployments or denial',async()=>{
 for(const mutate of [
  d=>d.versions[0].percentage=50,
  (d,ds)=>ds.pop(),
  d=>d.versions[0].version_id=ids[1],
  (d,ds,n)=>{if(n===4)d.id='changed'}
 ])assert.equal((await run((r,n)=>{if(r.deployments)mutate(r.deployments[0],r.deployments,n)})).code,1);
 assert.equal((await run(undefined,403)).code,1);
});
