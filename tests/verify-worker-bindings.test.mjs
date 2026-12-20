import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const yaml=readFileSync(new URL('../.github/workflows/verify-worker-bindings.yml',import.meta.url),'utf8');
const script=yaml.split("node <<'NODE'\n")[1].split('\n          NODE')[0].replace(/^          /gm,'');
const ids=['137b8d3f','e69e92d9','88c0d03e'].map(p=>p+'-aaaa-bbbb-cccc-123456789abc');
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
   {name:'DB',type:'d1'},
   {name:'KML_STAFF_ROLES',type:'secret_text',text:sentinel},
   {name:'KML_SIGNED_PILOT',type:'plain_text',text:'true'},
   ...(id===ids[2]?[{name:'KML_DRY_PAYMENT_STAFF',type:'secret_text',text:sentinel}]:[])
  ];
  const result=id==='deployments'?{deployments:ids.map(v=>({id:v,versions:[{version_id:v,percentage:100}]})).reverse()}:{id,resources:{bindings}};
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
test('compares all three versions with redacted secrets and verifies traffic twice',async()=>{
 const r=await run();
 assert.equal(r.code,0);
 assert.equal(r.count,5);
 assert.match(r.report,/KML_DRY_PAYMENT_STAFF. \| absent \| absent \| encrypted/);
});
test('missing or incorrect bindings fail with no contents exposed',async()=>{
 for(const change of [
  b=>b.splice(1,1), b=>b.pop(), b=>b[2].text=sentinel, b=>b[2].text='false',
  b=>b[1].type='plain_text', b=>b.shift(), b=>b.push({name:'KML_STAFF_PERMISSIONS_ENABLED',type:'secret_text'})
 ])assert.equal((await run(r=>{if(r.id===ids[2])change(r.resources.bindings)})).code,1);
});
test('fails closed on split traffic, incomplete history, ambiguous prefixes, changed deployments or denial',async()=>{
 for(const mutate of [
  d=>d.versions[0].percentage=50,
  (d,ds)=>ds.pop(),
  (d,ds)=>ds.push({versions:[{version_id:ids[0].replace('aaaa','abcd')}]}),
  (d,ds,n)=>{if(n===5)d.id='changed'}
 ])assert.equal((await run((r,n)=>{if(r.deployments)mutate(r.deployments[0],r.deployments,n)})).code,1);
 assert.equal((await run(undefined,403)).code,1);
});
