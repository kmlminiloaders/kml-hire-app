import {rehearsalScript} from "./signing-progress.js";

// Separate document. No ledger, draft sync, customer data, or collection submitter.
export function rehearsalPage(scope){
 return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>KML · Signature rehearsal</title>
<style>
body{background:#101719;color:#f5faf9;font:16px/1.4 system-ui;max-width:480px;margin:auto;padding:20px}
a{color:#55dfcc}strong{display:block;color:#ffc578;margin:20px 0 4px}h1{font-size:24px;margin:0}
label{display:block;padding:9px 0}input{accent-color:#26c5b4;vertical-align:middle}
input[type=checkbox]{width:22px;height:22px}canvas,input[readonly]{box-sizing:border-box;width:100%;border:1px solid #607574;border-radius:10px;background:#070e10;color:white}
input[readonly]{font:inherit;padding:10px}canvas{height:150px;touch-action:none}
button{border:none;border-radius:9px;font:inherit;font-weight:600;padding:14px;background:#28cbb6;color:#071d1b}
button+button{background:#293739;color:#fff}button:disabled{opacity:.45}
#dhEvidence{color:#71e3cf;font-weight:600}#dhMissing{color:#ffd68a}
</style></head><body>
<a href="/">← Dashboard</a>
<strong>OWNER ONLY · TEST ONLY</strong><h1>Signature rehearsal</h1>
<p>Draw a zigzag. Never use a real signature. This records no agreement, safety declaration or transaction.</p>
<input type="hidden" id="dhJob" value="test:local">
<input readonly id="dhSigner" aria-label="Test name">
<label><input id="dhConfirmed" type="checkbox"> Confirm test name</label>
<label><input id="dhTermsAgree" type="checkbox"> Simulate terms acknowledgement</label>
<label><input id="dhAgree" type="checkbox"> Simulate induction acknowledgement</label>
<div id="dhMissing" role="status"></div>
<canvas id="dhPad" width="800" height="300"></canvas>
<div id="dhSignStatus"></div><p id="dhEvidence" role="status"></p>
<button id="save" disabled>Save progress</button> <button id="clear" disabled>Clear test</button>
<p>After the secure save message, close the app. Reopen this screen on the same device with the same login and check your zigzag and all three ticks.</p>
<script>
const staffScope={signingScope:"${scope}"};
${rehearsalScript}
const val=id=>hand(id).value;
const apiCall=async(_,options)=>{
 const response=await fetch('/api/signature-rehearsal/key',{...options,headers:{'Content-Type':'application/json'},redirect:'error'});
 if(!response.ok)throw Error('Owner login required');
 return response.json();
};
function signingContext(){return 'KML TEST ONLY / local rehearsal v1'}
function readyToSign(){
 const checked=signingFields.slice(1).every(id=>hand(id).checked);
 const ok=evidence?.ready&&!evidence.blocked&&checked;
 hand('dhMissing').textContent=evidence?.blocked||(!evidence?.ready?'Checking owner login…':!checked?'Tick all three test boxes first.':evidence.original?'Recovered. Compare the zigzag below.':'Draw a zigzag below.');
 hand('save').disabled=!ok||!dhSigned;
 hand('clear').disabled=!evidence?.ready;
 return ok;
}
dhInitSignature();
for(const id of signingFields.slice(1))hand(id).onchange=()=>{readyToSign();protectInk()};
hand('save').onclick=async()=>{if(readyToSign()&&dhSigned&&!dhDrawing)await protectInk()};
hand('clear').onclick=clearInk;
initialiseInk({id:val('dhJob'),customer:'KML TEST ONLY'},false,false);
</script></body></html>`;
}
