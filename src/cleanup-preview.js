function customerName(value) {
 return typeof value === "string" ? value.normalize("NFKC").trim().replace(/\s+/gu, " ").toUpperCase() : "";
}

function problem(status, error) {
 return {status, data:{error}};
}

export function invoiceOutsideArchive(column) {
 return `NOT EXISTS (
  SELECT 1 FROM kml_cleanup_archives AS archive, json_each(archive.invoice_numbers) AS number
  WHERE archive.restored_at IS NULL AND number.value=${column}
 )`;
}

const snapshotSql = `
 SELECT payload, revision,
  (SELECT json_group_array(json_object('number',number,'jobId',job_id,
   'customer',json_extract(payload,'$.customer'),'total',json_extract(payload,'$.total'),
   'date',json_extract(payload,'$.date'))) FROM (
    SELECT * FROM invoices WHERE ${invoiceOutsideArchive("invoices.number")} ORDER BY number
   )) AS invoices,
  (SELECT json_group_array(json_object('id',id,'customer',customer))
   FROM (SELECT id,customer FROM quotes WHERE status='accepted' ORDER BY id)) AS accepted_quotes,
  (SELECT json_group_array(job_id) FROM (SELECT job_id FROM signed_handovers ORDER BY job_id)) AS signed,
  (SELECT json_group_array(job_id) FROM (SELECT job_id FROM hire_returns ORDER BY job_id)) AS returned,
  (SELECT json_group_array(job_id) FROM (SELECT job_id FROM handover_drafts ORDER BY job_id)) AS drafts,
  (SELECT json_group_array(invoice_number) FROM (SELECT invoice_number FROM receipts ORDER BY invoice_number)) AS receipted
 FROM kml_ledger WHERE id=1
`;
const snapshotFields = ["payload","revision","invoices","accepted_quotes","signed","returned","drafts","receipted"];

async function previewToken(snapshot, names, cents, includeRecorded) {
 const input = JSON.stringify([snapshotFields.map(field=>snapshot[field]), names.map(customerName).sort(), cents, includeRecorded]);
 const digest = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(input));
 return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,"0")).join("");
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
 const snapshot = await db.prepare(snapshotSql).first();
 if(!snapshot)return problem(409,"There is no saved cloud ledger to preview.");

 const record=JSON.parse(snapshot.payload);
 const {jobs,expenses,deletedJobQuoteIds=[]}=record;
 const includeRecorded=criteria.includeRecorded===true;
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
 for(const job of jobs)if(job.depositCents)jobReview.set(job.id,"Recorded hire deposit requires payment review.");
 const invoiceReview = new Map();
 const hasCollection = id=>signed.has(id)||returned.has(id);

 for(const job of jobs){
  if(!customerName(job.customer))jobReview.set(job.id,"Customer name is missing.");
  else if(hasCollection(job.id)){
   if(!includeRecorded)jobReview.set(job.id,"Has a signed collection or recorded return.");
  }
  else if(drafts.has(job.id))jobReview.set(job.id,"Has a saved cloud handover draft.");
 }
 for(const invoice of invoices){
  const job = jobsById.get(invoice.jobId);
  const invoiceName = customerName(invoice.customer);
  let reason;
  if(!invoiceName)reason="Customer name is missing.";
  else if(job && customerName(job.customer)!==invoiceName)reason="Customer name differs from the linked job.";
  else if(receipted.has(invoice.number)&&!includeRecorded)reason="Has a saved payment receipt.";
  if(reason){
   invoiceReview.set(invoice.number,reason);
   if(job && !jobReview.has(job.id))jobReview.set(job.id,"Linked invoice needs review.");
  }
 }

 const plannedJobs = jobs.map(job=>{
  const review=jobReview.get(job.id);
  const reason=review??(hasCollection(job.id)?"Signed handover and any return are available after restoring the job.":undefined);
  return {customer:job.customer,date:job.date,total:job.total,paid:job.paid,
   disposition:isKept(job)?"keep":review?"review":"remove",reason};
 });
 const plannedInvoices = invoices.map(invoice=>{
  const linked=jobsById.get(invoice.jobId);
  const review=invoiceReview.get(invoice.number) ?? (jobReview.has(invoice.jobId)?"Linked job needs review.":undefined);
  const reason=review??(receipted.has(invoice.number)?"The payment receipt is available after restoring the invoice.":undefined);
  const {number,customer,total,date}=invoice;
  return {number,customer,total,date,disposition:isKept(invoice)||isKept(linked)?"keep":review?"review":"remove",reason};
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
 const selectedJobs=jobs.filter((_,i)=>plannedJobs[i].disposition==="remove");
 const selectedExpenses=expenses.filter((_,i)=>plannedExpenses[i].disposition==="remove");
 const selectedInvoices=plannedInvoices.filter(invoice=>invoice.disposition==="remove").map(invoice=>invoice.number);
 const removedJobQuotes = new Set(selectedJobs.map(jobQuote));
 const acceptedIds=new Set(accepted.map(quote=>quote.id));
 const quoteIds=[...new Set(selectedJobs.map(job=>job.quoteId??(acceptedIds.has(job.id)?job.id:null)).filter(Boolean))]
  .filter(id=>!dismissed.has(id));
 const backup={jobs:selectedJobs,expenses:selectedExpenses,quoteIds};
 return {status:200,snapshot,record,backup,selectedInvoices,data:{
  revision:snapshot.revision,
  jobs:plannedJobs,
  invoices:plannedInvoices,
  expenses:plannedExpenses,
  expenseCount,
  totalCount:selectedJobs.length+selectedExpenses.length+selectedInvoices.length,
  planToken:await previewToken(snapshot,names,cents,includeRecorded),
  quotesToSuppress:liveAccepted.filter(quote=>removedJobQuotes.has(quote.id)).length,
  unmatchedAcceptedQuotes:liveAccepted.filter(quote=>!isKept(quote)&&!linkedQuotes.has(quote.id)).length
 }};
}

export async function activeCleanupArchive(db) {
 const archive=await db.prepare(`
  SELECT id, archived_at AS archivedAt, json_array_length(backup,'$.jobs') AS jobs,
   json_array_length(backup,'$.expenses') AS expenses, json_array_length(invoice_numbers) AS invoices
  FROM kml_cleanup_archives WHERE restored_at IS NULL
 `).first();
 return {status:200,data:{archive}};
}

export async function ledgerConflictsWithArchive(db, record) {
 const current=await db.prepare("SELECT backup FROM kml_cleanup_archives WHERE restored_at IS NULL").first();
 if(!current)return false;
 const backup=JSON.parse(current.backup);
 const jobs=new Set(record.jobs.map(job=>job.id));
 const expenses=new Set(record.expenses.map(expense=>expense.id));
 const tombstones=new Set(record.deletedJobQuoteIds);
 return backup.jobs.some(job=>jobs.has(job.id)) || backup.expenses.some(expense=>expenses.has(expense.id)) ||
  backup.quoteIds.some(id=>!tombstones.has(id)) || record.jobs.some(job=>backup.quoteIds.includes(job.quoteId));
}

function withoutRows(records,removed) {
 const ids=new Set(removed.map(record=>record.id));
 return records.filter(record=>!ids.has(record.id));
}

export async function archiveCleanup(db, input) {
 const preview=await cleanupPreview(db,input);
 if(preview.status!==200)return preview;
 if(preview.data.planToken!==input.planToken){
  return problem(409,"Cloud records or criteria changed. Run the preview again.");
 }
 const {totalCount}=preview.data;
 if(totalCount===0 || input.confirmation!=="ARCHIVE "+totalCount){
  return problem(400,"Confirm the exact number of records in this preview.");
 }
 const {snapshot,record,backup,selectedInvoices}=preview;
 const archivedAt=new Date().toISOString(), id=crypto.randomUUID();
 const next={...record,jobs:withoutRows(record.jobs,backup.jobs),expenses:withoutRows(record.expenses,backup.expenses),
  deletedJobQuoteIds:[...(record.deletedJobQuoteIds??[]),...backup.quoteIds]};
 if(next.deletedJobQuoteIds.length>2000)return problem(409,"The cloud ledger has reached its limit for removed quote links.");
 // D1 batches run in a transaction. The ledger update depends on this exact snapshot winning the archive insert.
 const archived=await db.batch([
  db.prepare(`
   INSERT INTO kml_cleanup_archives(id,archived_at,backup,invoice_numbers)
   SELECT ?,?,?,? FROM (${snapshotSql}) AS current
   WHERE ${snapshotFields.map(field=>`current.${field}=?`).join(" AND ")}
    AND NOT EXISTS (SELECT 1 FROM kml_cleanup_archives WHERE restored_at IS NULL)
   RETURNING id
  `).bind(id,archivedAt,JSON.stringify(backup),JSON.stringify(selectedInvoices),...snapshotFields.map(field=>snapshot[field])),
  db.prepare(`
   UPDATE kml_ledger SET payload=?,revision=revision+1,updated_at=?
   WHERE id=1 AND revision=? AND EXISTS (SELECT 1 FROM kml_cleanup_archives WHERE id=?)
   RETURNING revision
  `).bind(JSON.stringify(next),archivedAt,snapshot.revision,id)
 ]);
 if(!archived[0].results.length || !archived[1].results.length){
  return problem(409,"Cloud records changed or a cleanup archive is already active. Run the preview again.");
 }
 return {status:200,data:{revision:archived[1].results[0].revision,
  archive:{id,archivedAt,jobs:backup.jobs.length,expenses:backup.expenses.length,invoices:selectedInvoices.length}}};
}

export async function restoreCleanup(db, input) {
 if(typeof input?.id!=="string" || input.confirmation!=="RESTORE")return problem(400,"Confirm restoring the active cleanup.");
 const archive=await db.prepare(`
  SELECT a.backup,l.payload,l.revision FROM kml_cleanup_archives a,kml_ledger l
  WHERE a.id=? AND a.restored_at IS NULL AND l.id=1
 `).bind(input.id).first();
 if(!archive)return problem(409,"There is no matching cleanup archive to restore.");
 const record=JSON.parse(archive.payload), backup=JSON.parse(archive.backup);
 const existingJobs=new Set(record.jobs.map(job=>job.id));
 const existingJobQuotes=new Set(record.jobs.map(job=>job.quoteId).filter(Boolean));
 const existingExpenses=new Set(record.expenses.map(expense=>expense.id));
 if(backup.jobs.some(job=>existingJobs.has(job.id)||(job.quoteId&&existingJobQuotes.has(job.quoteId))) ||
    backup.expenses.some(expense=>existingExpenses.has(expense.id))){
  return problem(409,"An archived record conflicts with a current one. The archive is still available.");
 }
 const quoteIds=new Set(backup.quoteIds);
 const next={...record,jobs:[...record.jobs,...backup.jobs],expenses:[...record.expenses,...backup.expenses],
  deletedJobQuoteIds:(record.deletedJobQuoteIds??[]).filter(id=>!quoteIds.has(id))};
 const payload=JSON.stringify(next);
 if(next.jobs.length>2000||next.expenses.length>2000||payload.length>500000){
  return problem(409,"Restoring these records would exceed the cloud ledger limit. The archive is still available.");
 }
 const restoredAt=new Date().toISOString();
 const restored=await db.batch([
  db.prepare(`
   UPDATE kml_cleanup_archives SET restored_at=?
   WHERE id=? AND restored_at IS NULL AND EXISTS(SELECT 1 FROM kml_ledger WHERE id=1 AND revision=?)
   RETURNING id
  `).bind(restoredAt,input.id,archive.revision),
  db.prepare(`
   UPDATE kml_ledger SET payload=?,revision=revision+1,updated_at=?
   WHERE id=1 AND revision=? AND EXISTS(SELECT 1 FROM kml_cleanup_archives WHERE id=? AND restored_at=?)
   RETURNING revision
  `).bind(payload,restoredAt,archive.revision,input.id,restoredAt)
 ]);
 if(!restored[0].results.length || !restored[1].results.length){
  return problem(409,"Cloud records changed. The archive is still available for review.");
 }
 return {status:200,data:{revision:restored[1].results[0].revision}};
}
