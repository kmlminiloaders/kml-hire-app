// Browser code must stay literal. Serialising a bundled function leaks
// Wrangler's Worker-only helpers (e.g. __name) into the private app.
export const quoteTools=String.raw`
;(function installQuoteTools(){
 const byId=id=>document.getElementById(id);
 if(staffScope.quoteFirst){
  const create=document.querySelector('.nav button[data-view="newjob"]');
  create.textContent='＋ New Quote';
  create.classList.add('btn','primary');
  byId('nav').before(create);
  create.style.cssText='width:100%;margin-top:12px;min-height:44px';
  create.onclick=()=>show('quotes');
  for(const shortcut of document.querySelectorAll('#dashboard button[onclick*="newjob"],#jobs button[onclick*="newjob"]'))shortcut.remove();
 }
 const control=byId('soundControl');
 let audio;
 function chime(){
  if(audio?.state!=='running')return;
  for(const [i,hz] of [660,880].entries()){
   const osc=audio.createOscillator(), gain=audio.createGain(), t=audio.currentTime+i*.19;
   osc.frequency.value=hz;
   gain.gain.setValueAtTime(.12,t);
   gain.gain.exponentialRampToValueAtTime(.001,t+.32);
   osc.connect(gain).connect(audio.destination);
   osc.start(t);osc.stop(t+.33);
  }
 }
 control.onclick=async()=>{
  try{
   if(audio){await audio.close();audio=null;control.textContent='Enable acceptance sound';return}
   audio=new AudioContext();
   await audio.resume();
   control.textContent='Mute acceptance sound';
   chime();
  }catch{audio=null;control.textContent='Audio unavailable — retry'}
 };
 const heard=new Set();
 window.quoteTransition=(q,status)=>{
  if(status!=='accepted'||!['sent','draft'].includes(q.status)||heard.has(q.apiId))return;
  heard.add(q.apiId);
  chime();
 };
 window.reviseQuote=id=>{
  const q=db.quotes.find(row=>row.id===id);
  if(!q||!['draft','sent'].includes(q.status))return;
  const dialog=document.createElement('dialog');
  dialog.style='max-width:min(95vw,32rem);max-height:85vh;background:#122024;color:white;border-radius:12px';
  const form=document.createElement('form');
  dialog.append(form);
  const title=document.createElement('h2');
  title.textContent='Revise '+q.quoteNumber+' · '+q.customer;
  form.append(title);
  const input=(label,value,type='text')=>{
   const l=document.createElement('label'), field=document.createElement(type==='textarea'?'textarea':'input');
   l.textContent=label;
   if(type!=='textarea')field.type=type;
   if(type==='number'){field.step='.01';field.required=true}
   field.value=value??'';
   l.append(field);form.append(l);
   return field;
  };
  const email=input('Email',q.email,'email'),date=input('Job date',q.jobDate,'date'),
   location=input('Location',q.location),description=input('Scope',q.description,'textarea'),
   notes=input('Notes',q.notes,'textarea');
  const prices=q.items.map(item=>{
   const field=input(item.description+' ($)',item.amount,'number');
   if(item.description==='Discount')field.max=0;else field.min=0;
   return field;
  });
  const bond=q.hireType==='dry'?input('Refundable bond ($)',q.items[0]?.bondDueCents==null?'':q.items[0].bondDueCents/100,'number'):null;
  if(bond)bond.min=0;
  const info=document.createElement('p');
  form.oninput=()=>{info.textContent='Hire total '+money(prices.reduce((n,x)=>n+Number(x.value),0))+'. Saving retires the old link immediately. Send the new draft for acceptance.'};
  form.oninput();
  const save=document.createElement('button'),cancel=document.createElement('button');
  save.textContent='Save revision';cancel.textContent='Cancel';cancel.type='button';
  save.className=cancel.className='btn';
  cancel.onclick=()=>dialog.close();
  form.append(info,save,cancel);
  form.onsubmit=async e=>{
   e.preventDefault();
   const items=q.items.map((item,i)=>({...item,amount:Number(prices[i].value)}));
   if(items.reduce((s,x)=>s+x.amount,0)<0)return alert('Check the discount.');
   if(bond)items[0].bondDueCents=Math.round(Number(bond.value)*100);
   save.disabled=cancel.disabled=true;
   try{
    const next={revises:q.apiId,customer:q.customer,customerId:q.customerId,customerAddress:q.customerAddress,
     phone:q.phone,hireType:q.hireType,hours:q.hours,days:q.days,terms:q.terms,items,
     email:email.value,jobDate:date.value,location:location.value,description:description.value,notes:notes.value};
    await apiCall('/api/quotes',{method:'POST',body:JSON.stringify(next)});
    dialog.close();
    await refreshQuotes(true);
   }catch(err){alert(err.message);save.disabled=cancel.disabled=false}
  };
  document.body.append(dialog);
  dialog.onclose=()=>dialog.remove();
  dialog.showModal();
 };
})();
`;
