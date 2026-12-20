// Private Worker only. Cloud draft sync never carries the signing key or ink.
export async function signingKey(db,subject) {
 await db.prepare("CREATE TABLE IF NOT EXISTS signing_device_keys (subject TEXT PRIMARY KEY, secret TEXT NOT NULL)").run();
 const random=crypto.getRandomValues(new Uint8Array(32));
 await db.prepare("INSERT OR IGNORE INTO signing_device_keys(subject,secret) VALUES (?,?)")
  .bind(subject,btoa(String.fromCharCode(...random))).run();
 const row=await db.prepare("SELECT secret FROM signing_device_keys WHERE subject=?").bind(subject).first();
 return {secret:row.secret};
}

const sharedStart=String.raw`
let evidence=null, pendingInk=0,inkTicket=0;
const hand=id=>document.getElementById(id);
const signingFields=['dhSigner','dhConfirmed','dhAgree','dhTermsAgree'];
const encoder=new TextEncoder();
function signingInfo(){
 return {signer:val('dhSigner'),confirmed:hand('dhConfirmed').checked,
  agreed:hand('dhAgree').checked,terms:hand('dhTermsAgree').checked};
}
`;
const collectionChecks=String.raw`
function signingContext(){
 const j=db.jobs.find(x=>x.id===val('dhJob'));
 const checks=id=>Array.from(hand(id).querySelectorAll('input'),x=>[x.value,x.checked]);
 return JSON.stringify({job:j.id,customer:j.customer,quote:j.quoteId,days:j.days,date:j.date,
  price:j.total,bond:j.bondDueCents,attachments:j.attachmentSelection,location:j.location,
  agreement:dhTerms?.version,text:dhTerms?.text,groups:dhSafetyGroups,rules:dhAttachmentRules,
  fields:['dhOut','dhDue','dhTrainer','dhStart','dhHeld','dhBond','dhAllowance','dhExcessRate','dhFuel','dhNotesOut'].map(val),
  cleaning:hand('dhCleaning').checked,inspection:dhReadInspection().out,checks:checks('dhChecksOut'),
  safety:checks('dhSafety'),supplied:checks('dhAttachmentSafety')});
}
function readyToSign(){
 const e=evidence;
 if(!e||e.id!==val('dhJob'))return false;
 const j=db.jobs.find(x=>x.id===e.id);
 if(!j)return false;
 const missing=[];
 const need=(ok,label,node)=>{
  if(node){node.style.outline=ok?'':'2px solid #e88a37';node.setAttribute('aria-invalid',String(!ok))}
  if(!ok)missing.push(label);
 };
 need(e.ready,'Secure storage and current agreement (connect and sign in)');
 need(j.paid,'Confirm full hire payment in Jobs and sync');
 need(val('dhOut'),'Collection time',hand('dhOut'));
 need(val('dhDue')>val('dhOut'),'Return after collection',hand('dhDue'));
 for(const [id,label] of [['dhStart','Start meter'],['dhHeld','Bond received'],['dhBond','Required bond'],['dhAllowance','Usage allowance'],['dhExcessRate','Excess rate']]){
  const n=Number(val(id));
  need(val(id)!==''&&Number.isFinite(n)&&n>=0&&(id!=='dhHeld'||n>=Number(val('dhBond')))&&(id!=='dhBond'||j.bondDueCents===undefined||n===j.bondDueCents/100),label,hand(id));
 }
 need(val('dhTrainer').trim(),'Instructor name',hand('dhTrainer'));
 for(const [id,title] of [['dhChecksOut','collection checks'],['dhSafety','induction checks']]){
  const list=hand(id).querySelectorAll('input:not(:checked)');
  hand(id).querySelectorAll('input').forEach(x=>x.style.outline=x.checked?'':'2px solid #e88a37');
  if(list.length)missing.push(list.length+' '+title+' remaining');
 }
 const required=dhAttachmentRequired(j);
 hand('dhAttachmentSafety').querySelectorAll('.dhSupplied').forEach(x=>{
  const demo=x.closest('div').querySelector('.dhDemonstrated');
  need(!required.includes(x.value)||x.checked,'Confirm supplied: '+x.value,x);
  need(!x.checked||demo.checked,'Demonstrate: '+x.value,demo);
 });
 need(val('dhSigner').trim()&&val('dhSigner').length<=150,'Actual signatory name',hand('dhSigner'));
 need(hand('dhConfirmed').checked,'Confirm actual signatory',hand('dhConfirmed'));
 need(hand('dhTermsAgree').checked,'Accept displayed agreement',hand('dhTermsAgree'));
 need(hand('dhAgree').checked,'Acknowledge induction',hand('dhAgree'));
 if(db.hireDraftSync?.[e.id+':collection']?.conflict)missing.push('Resolve the cloud draft conflict');
 if(e.bound&&(e.bound!==signingContext()||e.identity!==JSON.stringify(signingInfo())))
  missing.unshift('Signed details changed. Restore the original details or clear and obtain fresh consent.');
 if(e.blocked)missing.unshift(e.blocked);
 if(e.failed)missing.unshift('Save progress again before proceeding');
 hand('dhMissing').textContent=missing.length?'Before signing — '+missing.join(' • '):'All checks complete. Customer may sign.';
 hand('dhPad').style.opacity=missing.length?'.45':'1';
 return !missing.length;
}
`;
const sharedEnd=String.raw`
function inkMessage(e,message){
 if(e===evidence)hand('dhEvidence').textContent=message;
}
function protectInk(clear=false){
 const e=evidence;
 if(!e||!e.ready||e.blocked||e.id!==val('dhJob'))return Promise.resolve(false);
 const context=signingContext(),info=signingInfo();

 if(!clear&&e.bound&&(e.bound!==context||e.identity!==JSON.stringify(info))){
  inkMessage(e,'Original evidence protected. Changes do not carry the signature.');return Promise.resolve(false);
 }
 const signature=dhSigned&&!clear?(e.original||hand('dhPad').toDataURL('image/png')):null;
 if(signature){e.bound=context;e.identity=JSON.stringify(info);e.captured??=new Date().toISOString()}
 const payload=encoder.encode(JSON.stringify({context,info,signature,captured:e.captured}));
 inkMessage(e,'Saving securely — keep this screen open.');
 pendingInk++;
 const number=++e.sequence;
 e.queue=e.queue.then(async()=>{
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(e.slot)},e.key,payload);
  const packed=JSON.stringify([Array.from(iv),await new Promise((resolve,reject)=>{
   const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=reject;
   reader.readAsDataURL(new Blob([cipher]));
  })]);
  const write=()=>{
   if(localStorage.getItem(e.slot)!==e.raw)throw Error('Another tab changed the draft');
   localStorage.setItem(e.slot,packed);
   if(localStorage.getItem(e.slot)!==packed)throw Error('Signature readback failed');
   e.raw=packed;
  };
  if(navigator.locks)await navigator.locks.request(e.slot,write);else write();
  if(number!==e.sequence||e!==evidence||context!==signingContext()||
     JSON.stringify(info)!==JSON.stringify(signingInfo()))return false;
  if(number===e.sequence){
   e.failed=false;
   if(e===evidence)readyToSign();
   inkMessage(e,(signature?'Signature and acknowledgements saved securely':'Signatory progress saved')+' on this device only. Collection NOT recorded.');
  }
  return true;
 }).catch(()=>{
  e.failed=true;
  inkMessage(e,'SAVE FAILED — keep this page open. Check device storage or another open tab. Do not release equipment.');
  return false;
 }).finally(()=>{pendingInk--});
 return e.queue;
}
async function initialiseInk(j,restricted,recorded){
 const e=evidence={id:j.id,sequence:0,queue:Promise.resolve()};
 hand('dhConfirmed').checked=false;
 hand('dhConfirmed').disabled=restricted||recorded;
 hand('dhEvidence').textContent=hand('dhMissing').textContent='';
 hand('dhPad').style.opacity='1';
 if(recorded||restricted){evidence=null;return}
 for(const id of signingFields)hand(id).disabled=true;
 hand('dhSigner').value=j.customer;
 readyToSign();
 try{
  const r=await apiCall('/api/hire-drafts/signing/key',{method:'POST',body:'{}'});
  if(r.scope!==staffScope.signingScope)throw Error('Session changed');
  e.scope=r.scope;
  e.key=await crypto.subtle.importKey('raw',Uint8Array.from(atob(r.secret),x=>x.charCodeAt(0)),'AES-GCM',false,['encrypt','decrypt']);
  e.slot='kml:pending-signature:1:'+r.scope+':'+j.id;
  e.raw=localStorage.getItem(e.slot);
  if(e.raw){
   const [iv,data]=JSON.parse(e.raw);
   const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(iv),additionalData:encoder.encode(e.slot)},e.key,Uint8Array.from(atob(data),x=>x.charCodeAt(0)));
   const saved=JSON.parse(new TextDecoder().decode(bytes));
   if(e!==evidence)return;
   if(saved.context!==signingContext()&&(saved.signature||saved.info.terms||saved.info.agreed)){
    e.blocked='Saved details or terms differ. Original protected. Review before clearing for a new signature.';
   }else{
    const img=new Image();
    if(saved.signature){img.src=saved.signature;await img.decode()}
    if(e!==evidence)return;
    if(saved.signature&&saved.context!==signingContext())throw Error('Form changed');
    hand('dhSigner').value=saved.info.signer;
    hand('dhConfirmed').checked=saved.info.confirmed;
    hand('dhAgree').checked=saved.info.agreed;
    hand('dhTermsAgree').checked=saved.info.terms;
    if(saved.signature){
     hand('dhPad').getContext('2d').drawImage(img,0,0);
     e.bound=saved.context;e.identity=JSON.stringify(saved.info);e.captured=saved.captured;
     dhSigned=true;e.original=saved.signature;
     hand('dhSignStatus').textContent='Signature restored from encrypted progress';
    }
    inkMessage(e,'Progress restored on this device. Collection NOT recorded.');
   }
  }
  e.ready=true;
 }catch{
  e.blocked='Cannot unlock signing progress. Reconnect, sign in with the same account and reopen the booking. Do not clear storage.';
 }
 if(e===evidence){
  if(e.blocked)inkMessage(e,e.blocked);
  if(e.ready)for(const id of signingFields)hand(id).disabled=false;
  readyToSign();
 }
}
function clearInk(){
 const e=evidence;
 if(!e?.ready||!confirm('Discard this pending signature and acknowledgements? The customer must sign again.'))return;
 dhClearSignature();
 e.bound=e.blocked=e.captured=e.original=null;
 for(const id of signingFields.slice(1))hand(id).checked=false;
 readyToSign();protectInk(true);
}
window.addEventListener('beforeunload',event=>{
 if(pendingInk||evidence?.failed||dhDrawing){event.preventDefault();event.returnValue=''}
});
`;

const canvas=String.raw`
let dhSigned=false,dhDrawing=false;
function dhClearSignature(){const c=document.getElementById('dhPad');c.getContext('2d').clearRect(0,0,c.width,c.height);dhSigned=false;dhDrawing=false;document.getElementById('dhSignStatus').textContent='Not signed';}
function dhInitSignature(){const c=document.getElementById('dhPad'),ctx=c.getContext('2d');dhClearSignature();document.getElementById('dhSigner').value='';document.getElementById('dhAgree').checked=false;ctx.strokeStyle='#ffffff';ctx.lineWidth=6;ctx.lineCap='round';ctx.lineJoin='round';const p=e=>{const r=c.getBoundingClientRect();return [(e.clientX-r.left)*c.width/r.width,(e.clientY-r.top)*c.height/r.height]};c.onpointerdown=e=>{if(dhDrawing)return;
 if(!readyToSign()||evidence.original){hand('dhMissing').scrollIntoView({block:'center'});return;}dhDrawing=true;c.setPointerCapture(e.pointerId);ctx.beginPath();ctx.moveTo(...p(e))};c.onpointermove=e=>{if(!dhDrawing)return;ctx.lineTo(...p(e));ctx.stroke();dhSigned=true;document.getElementById('dhSignStatus').textContent='Signature captured — check secure save status below'};c.onpointerup=c.onpointercancel=c.onlostpointercapture=()=>{if(!dhDrawing)return;dhDrawing=false;if(dhSigned)protectInk()};}
`;
export const signingProgressScript=sharedStart+collectionChecks+sharedEnd+canvas;
export const rehearsalScript=sharedStart+sharedEnd+canvas;
