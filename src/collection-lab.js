const id='TEST-ONLY-67',customer='TEST ONLY - Synthetic hirer';
const job={id,customer,type:'dry',days:1,date:'2026-12-19',total:0,paid:true,bondDueCents:0,attachmentSelection:[],notes:'SIMULATION ONLY',created:'2026-12-19T00:00:00Z'};
const list=n=>Array.from({length:n},(_,i)=>i);
const draft={trainer:'TEST ONLY',out:'2026-12-19T09:00',due:'2026-12-20T09:00',bond:'0',held:'0',allowance:'6',excessRate:'0',start:'100',cleaning:true,fuel:'full',safetyVersion:'DW625-PM000103-21.2-full-v1',safety:list(34),checksOut:list(9),attachmentSafety:[{name:'4-in-1 bucket',demonstrated:true}],inspections:{out:list(9).map(()=>({condition:'OK',notes:''}))},notesOut:'Synthetic inspection only'};
const inject=`<style>
#nav,button[data-view],#dhRegister,#hirePrivatePhotos,#dhReturnReport,button[onclick*="Email"],button[onclick*="Send"],.top,.view:not(#dryhire){display:none!important}
#testBanner{background:#ffd558;color:#142223;padding:12px;font:bold 15px system-ui;position:sticky;top:0;z-index:20}
#dhSigner{pointer-events:none}
</style><div id="testBanner">TEST ONLY · Isolated booking · $0<br>Use a zigzag only. Never enter real details.</div>`;
const launch=`<script>
show('dryhire');
const start=setInterval(()=>{
 if(!db.jobs.some(j=>j.id==='TEST-ONLY-67'))return;
 if(val('dhJob')!=='TEST-ONLY-67'){renderHire();hand('dhJob').value='TEST-ONLY-67';openHire()}
 if(['out','returned'].includes(db.handover?.['TEST-ONLY-67']?.status)){clearInterval(start);return}
 if(!evidence?.ready||!hand('dhSafety').querySelector('input:checked'))return;
 clearInterval(start);dhStage(2);hand('dhSigner').readOnly=true;
 hand('dhSigner').previousElementSibling.scrollIntoView({block:'center'});
},150);
</script>`;

export const labRoot='/collection-test';
const drafts='/api/hire-drafts/'+id, signed='/api/signed-handovers/'+id, returned='/api/hire-returns/'+id;
const writes=[drafts,signed,returned,'/api/hire-drafts/signing/key'];
const reads=['/','/api/ledger','/api/hire-agreement','/api/quotes',drafts,signed,returned,signed+'/pdf',returned+'/pdf'];
const deny=()=>new Response('Collection test unavailable',{status:403});

export async function routeLab(req,namespace,identity,role){
 const url=new URL(req.url), path=url.pathname.slice(labRoot.length)||'/';
 if(!namespace||!identity||!['owner','booking','staff'].includes(role))return deny();
 if(req.method==='POST'){
  if(req.headers.get('Origin')!==url.origin||!writes.includes(path))return deny();
 }else if(req.method!=='GET'||!reads.includes(path))return deny();
 const headers={'Cf-Access-Jwt-Assertion':req.headers.get('Cf-Access-Jwt-Assertion'),Origin:url.origin,'Content-Type':'application/json'};
 // Pass only the allowed route and identity. Never forward cookies or API keys.
 const target=new Request(url.origin+path,{method:req.method,headers,body:req.body?await req.arrayBuffer():undefined});
 return namespace.get(namespace.idFromName(id)).fetch(target);
}

// Narrow D1-compatible interface over a dedicated Durable Object SQLite database.
export function isolatedDatabase(sql){
 for(const ddl of [
  'kml_ledger(id INTEGER PRIMARY KEY,payload TEXT,revision INTEGER,updated_at TEXT)',
  'handover_drafts(job_id TEXT PRIMARY KEY,payload TEXT,revision INTEGER DEFAULT 1,updated_at TEXT)',
  'signed_handovers(job_id TEXT PRIMARY KEY,payload TEXT,signed_at TEXT)',
  'hire_returns(job_id TEXT PRIMARY KEY,payload TEXT,returned_at TEXT)',
  'kml_cleanup_archives(id TEXT PRIMARY KEY,backup TEXT,restored_at TEXT)'
 ])sql.exec('CREATE TABLE IF NOT EXISTS '+ddl);
 sql.exec('INSERT OR IGNORE INTO kml_ledger VALUES(1,?,1,?)',JSON.stringify({jobs:[job],expenses:[],deletedJobQuoteIds:[]}),job.created);
 sql.exec('INSERT OR IGNORE INTO handover_drafts VALUES(?,?,1,?)','collection:'+id,JSON.stringify({record:draft,editId:'test-start'}),job.created);
 return {prepare(query){
  const bind=(...args)=>({
   first:()=>sql.exec(query,...args).toArray()[0]??null,
   run:()=>sql.exec(query,...args).toArray()
  });
  return {...bind(),bind};
 }};
}

export async function serveLab(req,db,app,identity){
 const url=new URL(req.url), path=url.pathname;
 if(!identity||!(req.method==='GET'?reads.includes(path):req.method==='POST'&&writes.includes(path)))return deny();
 if(path==='/api/quotes')return Response.json({quotes:[]});
 if(path===signed&&req.method==='POST'){
  const raw=await req.clone().text();
  if(raw.length>750000||JSON.parse(raw).record?.signer!==customer)return deny();
 }
 // Same production handlers, but a fresh environment with no external delivery credentials.
 const response=await app.fetch(req,{
  DB:db,KML_QUOTE_FIRST:'true',KML_SIGNED_PILOT:'true',KML_STAFF_PERMISSIONS_ENABLED:'true',
  KML_STAFF_ROLES:JSON.stringify({[identity.email.toLowerCase()]:'booking'}),lab:true
 });
 if(path!=='/'||!response.ok)return response;
 const html=(await response.text())
  .replaceAll('kmlHireManager_v1','kmlLab67_v1')
  .replaceAll('kml:pending-signature:1:','kml:lab67:signature:')
  .replace('privateHost?location.origin:db.settings.apiUrl',"privateHost?location.origin+'/collection-test':db.settings.apiUrl")
  .replace('<body>','<body>'+inject).replace('</body>',launch+'</body>')
  .replace(/<link[^>]*>/g,'').replace(/<img[^>]*>/g,'').replace(/<title>.*?<\/title>/,'<title>TEST ONLY · KML</title>');
 if(html.includes('kmlHireManager_v1')||!html.includes("location.origin+'/collection-test'"))return deny();
 return new Response(html,{headers:{
  'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store',
  'Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src "+url.origin+labRoot+"/api/; form-action 'none'; base-uri 'none'; frame-ancestors 'none'"
 }});
}
