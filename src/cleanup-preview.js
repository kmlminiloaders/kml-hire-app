function customerName(value) {
 return typeof value === "string" ? value.normalize("NFKC").trim().replace(/\s+/gu, " ").toUpperCase() : "";
}

function problem(status, error) {
 return {status, data:{error}};
}

export async function cleanupPreview(db, criteria) {
 const names = criteria?.keepCustomers;
 const amount = criteria?.expenseAmount;
 if(!Array.isArray(names) || names.length !== 2 ||
    names.some(name => !customerName(name) || name.length > 160) ||
    customerName(names[0]) === customerName(names[1])){
  return problem(400,"Enter two different customer names to keep.");
 }
 const cents = typeof amount === "number" ? Math.round(amount * 100) : NaN;
 if(!Number.isSafeInteger(cents) || cents <= 0 || cents / 100 !== amount){
  return problem(400,"Enter a positive expense amount with up to two decimal places.");
 }

 const {results} = await db.prepare("PRAGMA table_list").all();
 const tables = new Set(results.filter(row=>row.schema==="main"&&row.type==="table").map(row=>row.name));
 if(!tables.has("kml_ledger"))return problem(409,"There is no saved cloud ledger to preview.");
 // Some related tables are created on first use. Keep the preview read-only even when they are absent.
 const ids = (table, column) => tables.has(table) ?
  `(SELECT json_group_array(${column}) FROM ${table})` : "'[]'";
 const snapshot = await db.prepare(`
  SELECT payload, revision,
   (SELECT json_group_array(json_object('number',number,'jobId',job_id,
    'customer',json_extract(payload,'$.customer'),'total',json_extract(payload,'$.total'),
    'date',json_extract(payload,'$.date'))) FROM invoices) AS invoices,
   (SELECT json_group_array(json_object('id',id,'customer',customer))
    FROM quotes WHERE status='accepted') AS accepted_quotes,
   ${ids("signed_handovers","job_id")} AS signed,
   ${ids("hire_returns","job_id")} AS returned,
   ${ids("handover_drafts","job_id")} AS drafts,
   ${ids("receipts","invoice_number")} AS receipted
  FROM kml_ledger WHERE id=1
 `).first();
 if(!snapshot)return problem(409,"There is no saved cloud ledger to preview.");

 const {jobs,expenses,deletedJobQuoteIds=[]} = JSON.parse(snapshot.payload);
 const invoices = JSON.parse(snapshot.invoices);
 const keeps = new Set(names.map(customerName));
 const isKept = record => keeps.has(customerName(record?.customer));
 const matched = new Set([...jobs,...invoices].filter(isKept).map(record => customerName(record.customer)));
 const missing = names.filter(name => !matched.has(customerName(name)));
 if(missing.length)return problem(409,"No saved job or invoice matches "+missing.map(name=>name.trim()).join(" and ")+". Check the full customer name.");

 const signed = new Set(JSON.parse(snapshot.signed));
 const returned = new Set(JSON.parse(snapshot.returned));
 const drafts = new Set(JSON.parse(snapshot.drafts));
 const receipted = new Set(JSON.parse(snapshot.receipted));
 const jobsById = new Map(jobs.map(job=>[job.id,job]));
 const jobReview = new Map();
 const invoiceReview = new Map();

 for(const job of jobs){
  if(!customerName(job.customer))jobReview.set(job.id,"Customer name is missing.");
  else if(signed.has(job.id)||returned.has(job.id))jobReview.set(job.id,"Has a signed collection or recorded return.");
  else if(drafts.has(job.id))jobReview.set(job.id,"Has a saved cloud handover draft.");
 }
 for(const invoice of invoices){
  const job = jobsById.get(invoice.jobId);
  const invoiceName = customerName(invoice.customer);
  let reason;
  if(!invoiceName)reason="Customer name is missing.";
  else if(job && customerName(job.customer)!==invoiceName)reason="Customer name differs from the linked job.";
  else if(receipted.has(invoice.number))reason="Has a saved payment receipt.";
  if(reason){
   invoiceReview.set(invoice.number,reason);
   if(job && !jobReview.has(job.id))jobReview.set(job.id,"Linked invoice needs review.");
  }
 }

 const plannedJobs = jobs.map(job=>{
  const reason=jobReview.get(job.id);
  return {customer:job.customer,date:job.date,total:job.total,paid:job.paid,
   disposition:isKept(job)?"keep":reason?"review":"remove",reason};
 });
 const plannedInvoices = invoices.map(invoice=>{
  const linked=jobsById.get(invoice.jobId);
  const reason=invoiceReview.get(invoice.number) ?? (jobReview.has(invoice.jobId)?"Linked job needs review.":undefined);
  const {number,customer,total,date}=invoice;
  return {number,customer,total,date,disposition:isKept(invoice)||isKept(linked)?"keep":reason?"review":"remove",reason};
 });

 const matchesExpense = item => Math.round(item.amount * 100) === cents;
 const expenseCount = expenses.filter(matchesExpense).length;
 const plannedExpenses = expenses.map(item=>{
  const {description,date,amount,businessUse}=item;
  const disposition=!matchesExpense(item)?"keep":expenseCount===1?"remove":"review";
  return {description,date,amount,businessUse,disposition,
   reason:disposition==="review"?"Multiple expenses match this amount.":undefined};
 });

 const accepted = JSON.parse(snapshot.accepted_quotes);
 const dismissed = new Set(deletedJobQuoteIds);
 const liveAccepted = accepted.filter(quote=>!dismissed.has(quote.id));
 const jobQuote = job=>job.quoteId||job.id;
 const linkedQuotes = new Set(jobs.map(jobQuote));
 const removedJobQuotes = new Set(jobs.filter((_,i)=>plannedJobs[i].disposition==="remove").map(jobQuote));
 return {status:200,data:{
  revision:snapshot.revision,
  jobs:plannedJobs,
  invoices:plannedInvoices,
  expenses:plannedExpenses,
  expenseCount,
  quotesToSuppress:liveAccepted.filter(quote=>removedJobQuotes.has(quote.id)).length,
  unmatchedAcceptedQuotes:liveAccepted.filter(quote=>!isKept(quote)&&!linkedQuotes.has(quote.id)).length
 }};
}
