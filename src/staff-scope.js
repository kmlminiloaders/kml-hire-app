const financeJobFields = ["id","customer","email","date","type","days","total","paid","depositCents","bondDueCents"];
const bookingJobFields = [...financeJobFields,"customerId","customerAddress","phone","location","notes","hours",
 "travel","attachment","attachmentSelection","other","discount","created","quoteId"];
const fields = (record,names) => Object.fromEntries(names.filter(name=>Object.hasOwn(record,name)).map(name=>[name,record[name]]));
const same = (a,b) => JSON.stringify(a)===JSON.stringify(b);

export const limitedStaff = role => role==="booking" || role==="finance";

export function staffRouteAllowed(role,path,method) {
 if(!limitedStaff(role) || path==="/api/ledger" || path==="/api/business-settings")return true;
 if(role==="finance")return /^\/api\/(?:invoices|receipts|invoice-booking)(?:\/|$)/.test(path);
 if(method==="DELETE")return false;
 return /^\/api\/(?:customers|quotes|quote-print|photos|hire-agreement|hire-drafts|signed-handovers|hire-returns)(?:\/|$)/.test(path);
}

export function ledgerForStaff(record,role) {
 if(!limitedStaff(role))return record;
 const booking=role==="booking";
 return {
  jobs:record.jobs.map(job=>fields(job,booking?bookingJobFields:financeJobFields)),
  expenses:booking?[]:record.expenses,
  deletedJobQuoteIds:booking?record.deletedJobQuoteIds||[]:[],
 };
}

export function mergeStaffLedger(role,request,current) {
 const baseline=ledgerForStaff(current,role);
 const previous=new Map(current.jobs.map(job=>[job.id,job]));
 const submitted=new Set(request.jobs.map(job=>job.id));
 if(submitted.size!==request.jobs.length || current.jobs.some(job=>!submitted.has(job.id)) ||
    !same(request.deletedJobQuoteIds,baseline.deletedJobQuoteIds))return null;
 if(role==="finance"){
  if(request.jobs.length!==current.jobs.length)return null;
  const jobs=[];
  for(const input of request.jobs){
   const saved=previous.get(input.id);
   if(!saved || saved.paid&&!input.paid || !same(fields({...input,paid:saved.paid},financeJobFields),fields(saved,financeJobFields)))return null;
   jobs.push({...saved,paid:input.paid});
  }
  return {record:{...current,jobs,expenses:request.expenses},changedBookingIds:[]};
 }
 if(request.expenses.length)return null;
 const jobs=[],changedBookingIds=[];
 for(const input of request.jobs){
  const saved=previous.get(input.id),job=fields(input,bookingJobFields);
  if(input.depositCents!==saved?.depositCents || input.bondDueCents!==saved?.bondDueCents || input.paid!==(saved?.paid??false) || !saved&&input.quoteId&&input.id!==input.quoteId)return null;
  if(saved && !same(job,fields(saved,bookingJobFields))){
   if(saved.paid || (saved.quoteId && (input.quoteId!==saved.quoteId || input.total!==saved.total)))return null;
   changedBookingIds.push(saved.id);
  }
  jobs.push({...saved,...job});
 }
 return {record:{...current,jobs},changedBookingIds};
}
