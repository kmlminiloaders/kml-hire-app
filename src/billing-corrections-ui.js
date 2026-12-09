export const billingCorrectionScript=String.raw`
function correctionButton(kind,number,pending){
 if(!staffScope.billingCorrections||!Number.isSafeInteger(number)||number<1)return '';
 const label=pending?'View '+kind+' correction request':'Request '+kind+' correction';
 return ' <button type="button" class="btn small" onclick="openCorrectionRequest(\''+kind+'\','+number+')">'+label+'</button>';
}

async function openCorrectionRequest(kind,number){
 const panel=document.getElementById('billingCorrectionPanel');
 const section=document.createElement('div');
 const title=document.createElement('h3');title.textContent='Correction request';
 const close=document.createElement('button');close.type='button';close.className='btn small';close.textContent='Close correction request';
 close.onclick=()=>{panel.hidden=true;panel.replaceChildren();};
 const status=document.createElement('p');status.setAttribute('role','status');status.textContent='Loading saved document…';
 section.append(title,status,close);panel.replaceChildren(section);panel.hidden=false;
 title.tabIndex=-1;title.focus();

 const path='/api/'+(kind==='invoice'?'invoices':'receipts')+'/'+number+'/correction';
 let data;
 try{data=await apiCall(path);}
 catch(error){status.textContent='Could not load the document. '+error.message;return;}
 if(!section.isConnected)return;
 const {document:record,version,request}=data;
 title.textContent='Correction request for '+record.number;
 const evidence=document.createElement('p');
 const payment={recorded:'Payment recorded',unpaid:'Unpaid',unknown:'Payment status unavailable'};
 const inPerth=date=>new Date(date).toLocaleString('en-AU',{timeZone:'Australia/Perth'});
 evidence.textContent=[record.total===null?'Amount unavailable':money(record.total),record.date?.slice(0,10),
  record.sentAt?'Last emailed '+inPerth(record.sentAt):'No email recorded',
  [payment[record.payment],record.paymentDate,record.paymentMethod].filter(Boolean).join(' · ')].filter(Boolean).join(' · ');
 section.insertBefore(evidence,status);
 function finish(saved){
  status.textContent='Correction request pending. Saved by '+saved.requestedBy+' on '+inPerth(saved.requestedAt)+'.';
  const note=document.createElement('p');note.textContent=saved.reason;section.insertBefore(note,close);
 }
 if(request){finish(request);return;}
 status.textContent='Record why this document needs review.';
 const form=document.createElement('form');
 const label=document.createElement('label');label.textContent='Reason for correction';
 const reason=document.createElement('textarea');reason.required=true;reason.maxLength=400;reason.rows=3;label.append(reason);
 const save=document.createElement('button');save.type='submit';save.className='btn';save.textContent='Save correction request';
 form.append(label,save);section.insertBefore(form,close);
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  const note=reason.value.trim();
  if(!note){status.textContent='Enter a reason for the correction.';reason.focus();return;}
  reason.disabled=save.disabled=close.disabled=true;
  status.textContent='Saving correction request…';
  try{
   const saved=await apiCall(path,{method:'POST',body:JSON.stringify({reason:note,version})});
   if(!section.isConnected)return;
   form.remove();finish(saved.request);
   await renderInvoices();
  }catch(error){status.textContent='Could not confirm the request was saved. '+error.message;}
  finally{reason.disabled=save.disabled=close.disabled=false;}
 });
}
`;
