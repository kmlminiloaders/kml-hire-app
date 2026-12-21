// Calendar dates and unzoned hire times are WA local. Never rewrite stored timestamps.
export function waDisplay(value){
 if(!value)return "To be confirmed";
 const raw=String(value);
 const day=/^\d{4}-\d{2}-\d{2}$/.test(raw);
 const date=new Date(day?raw+"T00:00:00+08:00":/^\d{4}-\d\d-\d\dT[\d:.]+$/.test(raw)?raw+"+08:00":raw);
 if(!Number.isFinite(date.getTime()))return raw;
 return date.toLocaleString("en-AU",{timeZone:"Australia/Perth",dateStyle:"medium",...day?{}:{timeStyle:"short"}})+(day?"":" AWST");
}

export const returnReminder="Please return the machine and attachments clean and refuel as agreed at collection. Contact KML before return if you need help. Any cleaning or fuel charges are subject to your hire agreement.";

export function acceptanceSummary(q,items,at){
 const lines=["Requested hire date: "+waDisplay(q.job_date),"Hire total: "+Number(q.total).toLocaleString("en-AU",{style:"currency",currency:"AUD"})];
 const bond=items?.[0]?.bondDueCents;
 if(q.hire_type==="dry"&&Number.isSafeInteger(bond)&&bond>=0)
  lines.push("Refundable security bond (separate): "+(bond/100).toLocaleString("en-AU",{style:"currency",currency:"AUD"}));
 lines.push("Accepted: "+waDisplay(at));
 return lines;
}

export const quoteStyle=`
summary{padding:14px 0;cursor:pointer;font-weight:bold;color:#7ce2d7}
fieldset{min-width:0;margin:14px 0;border:1px solid #546a6a;border-radius:12px}
fieldset label{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:54px;width:46%;margin:8px 1%;font-weight:800;text-transform:uppercase;font-size:18px;border:1px solid #79b3ae;border-radius:10px;cursor:pointer}
fieldset input[type=radio]{width:21px;height:21px;margin:0;accent-color:#006560}
fieldset label:has(:checked){background:#70e1d3;color:#102424}
fieldset label:focus-within{outline:3px solid white}
#accept :user-invalid{outline:2px solid #ffac56}
.card{overflow-wrap:anywhere}
`;

export const privateStyle=`<style>
#dryhire details summary{cursor:pointer;padding:14px 0}
#dryhire pre{overflow-wrap:anywhere}
#dhStage3 [aria-invalid="true"],:is(#quoteForm,#jobForm,#invoiceForm) :user-invalid{outline:2px solid #ffac56}
@media(max-width:760px){
 :is(#jobsTable,#quotesTable){overflow:visible;min-width:0}
 :is(#jobsTable,#quotesTable) :is(table,tbody,tr,td){display:block;min-width:0;width:100%;box-sizing:border-box;white-space:normal;overflow-wrap:anywhere}
 :is(#jobsTable,#quotesTable) thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
 :is(#jobsTable,#quotesTable) tr{border:1px solid #395050;border-radius:12px;padding:10px;margin:10px 0}
 :is(#jobsTable,#quotesTable) td{padding:6px;border:0}
 :is(#jobsTable,#quotesTable) td:last-child{display:flex;flex-wrap:wrap;gap:6px}
 :is(#jobsTable,#quotesTable) td button{min-height:44px;white-space:normal;flex:1 1 100px;margin:0}
 #quotesTable td:nth-child(2):before{content:"Hire date · "}
 :is(#jobsTable,#quotesTable) td:nth-child(3):before{content:"Hire total · "}
}
</style>`;

// Inline browser code stays literal to avoid bundler helper references.
export const returnFeedback=String.raw`
function hireMoment(v){
 if(!v)return v;
 const d=new Date(v+'+08:00');
 return Number.isFinite(d.getTime())?d.toLocaleString('en-AU',{timeZone:'Australia/Perth',dateStyle:'medium',timeStyle:'short'})+' AWST':v;
}
function refreshReturnFields(){
 const saved=db.handover?.[val('dhJob')];
 const active=saved?.status==='out';
 const mark=(field,invalid)=>{
  field.setAttribute('aria-invalid',String(active&&invalid));
 };
 mark(hand('dhBack'),!val('dhBack')||val('dhBack')<saved?.out);
 mark(hand('dhEnd'),!val('dhEnd')||Number(val('dhEnd'))<Number(saved?.start));
 const total=Number(val('dhRefund'))+Number(val('dhRetained'));
 for(const id of ['dhRefund','dhRetained'])
  mark(hand(id),Number(val(id))<0||Math.round(total*100)>Math.round(Number(saved?.held)*100));
 hand('dhChecksBack').querySelectorAll('input').forEach(item=>mark(item,!item.checked));
}
`;
