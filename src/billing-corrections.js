import { invoiceOutsideArchive } from "./cleanup-preview.js";

const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const sourceJoins=`FROM invoices AS bill
 LEFT JOIN receipts AS payment ON payment.invoice_number=bill.number
 LEFT JOIN kml_ledger AS ledger ON ledger.id=1`;
const activeBill=invoiceOutsideArchive("bill.number");

export function canRequestCorrection(env,assignedRole){
 return env.KML_CORRECTION_REQUESTS_ENABLED==="true" && ["owner","finance"].includes(assignedRole);
}

export function correctionPendingField(kind){
 const number=kind==="invoice" ? "invoices.number" : "receipts.invoice_number";
 return `, EXISTS (SELECT 1 FROM kml_correction_requests AS request
  WHERE request.invoice_number=${number} AND request.document_kind='${kind}') AS correction_pending`;
}

function sourceFor(db,kind,number){
 return db.prepare(`SELECT bill.payload AS invoice, bill.created_at AS invoice_created, bill.sent_at AS invoice_sent,
  payment.payload AS receipt, payment.created_at AS receipt_created, payment.sent_at AS receipt_sent,
  ledger.revision AS ledger_revision,
  (SELECT json_extract(job.value,'$.paid') FROM json_each(ledger.payload,'$.jobs') AS job
   WHERE json_extract(job.value,'$.id')=bill.job_id LIMIT 1) AS paid,
  pending.reason,pending.snapshot,pending.requested_at,pending.requested_by_subject,pending.requested_by_email
  ${sourceJoins}
  LEFT JOIN kml_correction_requests AS pending ON pending.invoice_number=bill.number AND pending.document_kind=?
  WHERE bill.number=? AND ${activeBill}`).bind(kind,number).first();
}

function snapshotFor(row,kind,number){
 const invoice=JSON.parse(row.invoice),receipt=row.receipt&&JSON.parse(row.receipt);
 const invoiceNumber="INV-"+String(number).padStart(4,"0"), isReceipt=kind==="receipt";
 return {
  number:isReceipt ? "RCT-"+String(number).padStart(4,"0") : invoiceNumber,
  invoiceNumber,
  total:Number.isFinite(invoice.total)?invoice.total:null,
  date:isReceipt ? receipt.date||row.receipt_created : invoice.date||row.invoice_created,
  sentAt:isReceipt ? row.receipt_sent : row.invoice_sent,
  payment:receipt||row.paid===1?"recorded":row.paid===0?"unpaid":"unknown",
  paymentDate:receipt?.date??null,
  paymentMethod:receipt?.method??null,
 };
}

async function versionFor(snapshot,row){
 const bytes=new TextEncoder().encode(JSON.stringify([snapshot,row.invoice,row.receipt]));
 const hash=await crypto.subtle.digest("SHA-256",bytes);
 return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,"0")).join("");
}

function savedReview(row){
 return {reason:row.reason,requestedAt:row.requested_at,requestedBy:row.requested_by_email};
}

export async function correctionRequest(db,req,kind,number,identity){
 if(!Number.isSafeInteger(number))return reply({error:"Document not found."},404);
 if(!["GET","POST"].includes(req.method))return reply({error:"Method not allowed."},405);
 const row=await sourceFor(db,kind,number);
 if(!row||kind==="receipt"&&!row.receipt)return reply({error:"Open a saved document that is outside the cleanup archive."},404);
 if(req.method==="GET"&&row.requested_at)return reply({document:JSON.parse(row.snapshot),request:savedReview(row)});
 const document=snapshotFor(row,kind,number),version=await versionFor(document,row);
 if(req.method==="GET")return reply({document,version,request:null});

 let input;
 try{
  const raw=await req.text();
  if(raw.length>2400)return reply({error:"Keep the correction reason within 400 characters."},413);
  input=JSON.parse(raw);
 }catch{return reply({error:"Invalid correction request."},400);}
 const reason=typeof input?.reason==="string"?input.reason.trim():"";
 if(!reason||reason.length>400)return reply({error:"Enter a correction reason of up to 400 characters."},400);
 const matching=row=>row?.requested_by_subject===identity.sub&&row.reason===reason;
 if(row.requested_at)return matching(row)?reply({document:JSON.parse(row.snapshot),request:savedReview(row)}):
  reply({error:"A correction request is already pending. Reopen this document to review it."},409);
 if(input.version!==version)return reply({error:"The document or its payment details changed. Close and reopen the request before saving."},409);

 // The INSERT writes the review record only and confirms the original evidence is still current.
 const saved=await db.prepare(`INSERT INTO kml_correction_requests
  (document_kind,invoice_number,reason,snapshot,requested_by_subject,requested_by_email,requested_at)
  SELECT ?,bill.number,?,?,?,?,? ${sourceJoins}
  WHERE bill.number=? AND ${activeBill} AND bill.payload=? AND bill.created_at=? AND bill.sent_at IS ?
   AND payment.payload IS ? AND payment.created_at IS ? AND payment.sent_at IS ? AND ledger.revision IS ?
  ON CONFLICT(document_kind,invoice_number) DO NOTHING RETURNING reason,requested_by_email,requested_at`)
  .bind(kind,reason,JSON.stringify(document),identity.sub,identity.email,new Date().toISOString(),
   number,row.invoice,row.invoice_created,row.invoice_sent,row.receipt,row.receipt_created,row.receipt_sent,row.ledger_revision).first();
 if(saved)return reply({document,request:savedReview(saved)},201);
 const latest=await sourceFor(db,kind,number);
 if(matching(latest))return reply({document:JSON.parse(latest.snapshot),request:savedReview(latest)});
 return reply({error:"This document changed or has a pending request. Reopen it before continuing."},409);
}
