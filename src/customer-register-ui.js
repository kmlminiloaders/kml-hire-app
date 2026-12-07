// Bundled into the private Worker page. Keep customer searches out of local storage.
export const customerRegisterScript = String.raw`
const customerFieldIds = {
 job:{name:'customer',phone:'phone',email:'jobEmail',address:'jobCustomerAddress'},
 quote:{name:'qCustomer',phone:'qPhone',email:'qEmail',address:'quoteCustomerAddress'}
};
const profileFieldIds = {name:'registerName',phone:'registerPhone',email:'registerEmail',address:'registerAddress',notes:'registerNotes'};
const customerLookup = {};
let profileId, profileRevision, profileBaseline, profileRequest = 0;

function registerElement(id){return document.getElementById(id);}
function readCustomerFields(ids){return Object.fromEntries(Object.entries(ids).map(([key,id])=>[key,val(id).trim()]));}
function setCustomerFields(ids,customer){
 for(const [key,id] of Object.entries(ids))registerElement(id).value=customer[key]||'';
}
function setBookingCustomer(kind,customer,autofill=false){
 const form=customerLookup[kind];
 form.link.value=customer?.id||'';
 form.notice.textContent=customer?.id?'Linked to '+(customer.name||'a saved customer'):'';
 form.clear.hidden=!customer?.id;
 form.save.hidden=Boolean(customer?.id);
 if(autofill){
  form.newId=null;
  setCustomerFields(customerFieldIds[kind],customer);
  form.panel.open=false;
 }
}
function resetCustomerPicker(kind){
 const form=customerLookup[kind];
 if(!form)return;
 form.newId=null;
 setBookingCustomer(kind,null);
 form.search.value='';
 form.panel.open=false;
}

function customerSearch(search,results,status,onSelect,limit){
 let request=0,timer;
 async function refresh(){
  const serial=++request;
  results.replaceChildren();
  status.textContent='Looking up customers…';
  try{
   const data=await apiCall('/api/customers/search',{method:'POST',body:JSON.stringify({query:search.value.trim()})});
   if(serial!==request)return;
   for(const customer of data.customers.slice(0,limit)){
    const button=document.createElement('button');
    button.type='button';button.className='btn customer-choice';
    const name=document.createElement('strong');name.textContent=customer.name;
    const detail=document.createElement('small');detail.textContent=[customer.phone,customer.email,customer.address].filter(Boolean).join(' · ');
    button.append(name,detail);
    button.addEventListener('click',()=>onSelect(customer));
    results.append(button);
   }
   status.textContent=data.customers.length===0?'No saved customers found.':(data.more||data.customers.length>limit?'Type more to narrow the results.':'');
  }catch(e){if(serial===request)status.textContent='Customer lookup unavailable. '+e.message;}
 }
 search.addEventListener('input',()=>{
  request++;clearTimeout(timer);results.replaceChildren();
  timer=setTimeout(refresh,250);
 });
 return refresh;
}

async function saveCustomerFromBooking(kind){
 const form=customerLookup[kind],fields=readCustomerFields(customerFieldIds[kind]);
 if(!fields.name){form.notice.textContent='Enter the customer name first.';return;}
 form.newId??=crypto.randomUUID();
 const id=form.newId;
 form.save.disabled=true;
 try{
  const {customer}=await apiCall('/api/customers/'+id,{method:'POST',body:JSON.stringify({...fields,notes:'',revision:0})});
  if(form.newId!==id)return;
  setBookingCustomer(kind,customer);
  form.panel.open=false;
 }catch(e){if(form.newId===id)form.notice.textContent='Could not save customer. '+e.message;}
 finally{form.save.disabled=false;}
}

function customerPdfButton(label,path){
 const button=document.createElement('button');
 button.type='button';button.className='btn small';button.textContent=label;
 button.addEventListener('click',async()=>{
  const status=registerElement('customerDocumentStatus');
  status.textContent='Preparing '+label.toLowerCase()+'…';
  button.disabled=true;
  try{await downloadPrivatePdf(path);status.textContent='Download started.';}
  catch(e){status.textContent=e.message;}
  finally{button.disabled=false;}
 });
 return button;
}

function customerHistoryList(id,records,render){
 const list=registerElement(id);
 list.replaceChildren();
 if(!records.length){
  const empty=document.createElement('li');empty.textContent='No linked records.';list.append(empty);
  return;
 }
 for(const record of records){const item=document.createElement('li');render(item,record);list.append(item);}
}

function renderCustomerHistory(data){
 registerElement('customerDocumentStatus').textContent='';
 customerHistoryList('customerJobHistory',data.jobs,(item,job)=>{
  const invoice=job.invoice_number?' · Invoice INV-'+String(job.invoice_number).padStart(4,'0'):'';
  const receipt=job.receipt_number?' · Receipt RCT-'+String(job.receipt_number).padStart(4,'0'):'';
  item.textContent=(job.date||'Date to be confirmed')+' · '+(job.type==='dry'?'Dry hire':'Wet hire')+' · '+money(job.total)+' · '+(job.paid?'Paid':'Unpaid')+invoice+receipt;
  const actions=document.createElement('div');actions.className='actions';
  const id=encodeURIComponent(job.id);
  if(job.invoice_number)actions.append(customerPdfButton('Invoice PDF','/api/invoices/'+job.invoice_number+'/pdf'));
  if(job.receipt_number)actions.append(customerPdfButton('Receipt PDF','/api/receipts/'+job.receipt_number+'/pdf'));
  if(job.has_collection)actions.append(customerPdfButton('Signed collection PDF','/api/signed-handovers/'+id+'/pdf'));
  if(job.has_return)actions.append(customerPdfButton('Return inspection PDF','/api/hire-returns/'+id+'/pdf'));
  if(actions.childElementCount)item.append(actions);
 });
 customerHistoryList('customerQuoteHistory',data.quotes,(item,quote)=>{
  item.textContent=quote.quote_number+' · '+(quote.job_date||quote.created_at.slice(0,10))+' · '+money(quote.total)+' · '+quoteStatusLabel(quote.status);
  const actions=document.createElement('div');actions.className='actions';
  const link=document.createElement('a');link.className='btn small';link.textContent='Print quote';
  link.href='/api/quotes/'+encodeURIComponent(quote.id)+'/print';link.target='_blank';link.rel='noopener noreferrer';
  actions.append(link);item.append(actions);
 });
 registerElement('customerHistory').hidden=false;
 showPrivatePhotos('customerPrivatePhotos','identity',data.customer.id);
}

function showCustomerEditor(customer){
 profileId=customer?.id||crypto.randomUUID();
 profileRevision=customer?.revision||0;
 setCustomerFields(profileFieldIds,customer||{});
 profileBaseline=JSON.stringify(readCustomerFields(profileFieldIds));
 registerElement('customerEditorTitle').textContent=customer?'Edit customer':'New customer';
 registerElement('customerProfileStatus').textContent='';
 registerElement('customerEditor').hidden=false;
 registerElement('customerHistory').hidden=true;
 showPrivatePhotos('customerPrivatePhotos','identity',null);
}
function canChangeCustomer(){
 return registerElement('customerEditor').hidden||profileBaseline===JSON.stringify(readCustomerFields(profileFieldIds))||confirm('Discard the unsaved customer changes?');
}
async function openCustomer(id){
 if(!canChangeCustomer())return;
 const serial=++profileRequest;
 const fields=JSON.stringify(readCustomerFields(profileFieldIds));
 const status=registerElement('customerSearchStatus');
 try{
  const data=await apiCall('/api/customers/'+id);
  if(serial!==profileRequest)return;
  if(fields!==JSON.stringify(readCustomerFields(profileFieldIds))){status.textContent='Finish editing the current customer before opening another.';return;}
  showCustomerEditor(data.customer);
  renderCustomerHistory(data);
 }catch(e){if(serial===profileRequest)status.textContent='Could not open customer. '+e.message;}
}
function showCustomers(){
 if(customerLookup.register)customerLookup.register();
}
function installCustomerRegister(){
 for(const kind of ['job','quote']){
  const form={panel:registerElement(kind+'CustomerPicker'),search:registerElement(kind+'CustomerSearch'),
   link:registerElement(kind+'CustomerId'),clear:registerElement(kind+'CustomerUnlink'),save:registerElement(kind+'SaveCustomer'),notice:registerElement(kind+'CustomerLinkStatus')};
  customerLookup[kind]=form;
  const refresh=customerSearch(form.search,registerElement(kind+'CustomerMatches'),registerElement(kind+'CustomerSearchStatus'),
   customer=>setBookingCustomer(kind,customer,true),8);
  form.panel.addEventListener('toggle',()=>{if(form.panel.open)refresh();});
  form.clear.addEventListener('click',()=>{form.newId=null;setBookingCustomer(kind,null);});
  form.save.addEventListener('click',()=>saveCustomerFromBooking(kind));
 }
 customerLookup.register=customerSearch(registerElement('customerRegisterSearch'),registerElement('customerRegisterResults'),
  registerElement('customerSearchStatus'),customer=>openCustomer(customer.id),50);
 registerElement('newCustomer').addEventListener('click',()=>{
  if(canChangeCustomer()){profileRequest++;showCustomerEditor(null);}
 });
 registerElement('customerProfileForm').addEventListener('submit',async event=>{
  event.preventDefault();
  const button=registerElement('saveCustomerProfile'),status=registerElement('customerProfileStatus');
  const id=profileId,fields=readCustomerFields(profileFieldIds);
  button.disabled=true;
  try{
   const {customer}=await apiCall('/api/customers/'+id,{method:'POST',body:JSON.stringify({...fields,revision:profileRevision})});
   if(id!==profileId)return;
   profileRevision=customer.revision;
   profileBaseline=JSON.stringify(fields);
   registerElement('customerEditorTitle').textContent='Edit customer';
   status.textContent='Customer saved.';
   showCustomers();
   const data=await apiCall('/api/customers/'+id);
   if(id===profileId)renderCustomerHistory(data);
  }catch(e){if(id===profileId)status.textContent='Could not complete the customer request. '+e.message;}
  finally{button.disabled=false;}
 });
}
`;
