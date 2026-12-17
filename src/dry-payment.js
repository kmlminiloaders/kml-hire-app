// This capability never widens the Booking role's ledger or finance reads.
export function dryCashier(env, role, identity) {
 if (role !== "booking" || env.KML_STAFF_PERMISSIONS_ENABLED !== "true" || !identity?.sub || !identity.email) return false;
 try {
  const allowed=JSON.parse(env.KML_DRY_PAYMENT_STAFF || "[]");
  return Array.isArray(allowed) && allowed.includes(identity.email.toLowerCase());
 } catch { return false; }
}

export async function takeDryPayment(db, req, who, id) {
 let b;
 try { b=await req.json(); } catch { return {error:"Invalid payment request"}; }
 const today=new Date().toLocaleDateString("en-CA",{timeZone:"Australia/Perth"});
 if(!/^\d{4}-\d\d-\d\d$/.test(b?.date) || !Number.isFinite(Date.parse(b.date)) ||
    new Date(b.date).toISOString().slice(0,10)!==b.date || b.date>today ||
    !["Cash","Card","Other","Bank transfer"].includes(b.method))
  return {error:"Confirm the payment date and method."};
 const stale={error:"Check the cloud booking, payment and invoice before retrying."};
 const current=await db.prepare("SELECT payload,revision FROM kml_ledger WHERE id=1").first();
 if(!current || current.revision!==b.revision)return stale;
 const ledger=JSON.parse(current.payload),job=ledger.jobs.find(j=>j.id===id);
 if(!job || job.type!=="dry" || job.paid!==false || job.total!==b.total || !Number.isFinite(job.total) || job.total<0)return stale;
 const inv=await db.prepare("SELECT number,payload FROM invoices WHERE job_id=?").bind(id).first();
 if(inv && JSON.parse(inv.payload).total!==job.total)return stale;
 const at=new Date().toISOString(), event=crypto.randomUUID();
 job.paid=true;
 job.hirePayment={date:b.date,method:b.method,amount:job.total,recordedAt:at,by:who.sub,event};
 const payload=JSON.stringify(ledger);
 if(payload.length>500000)return {error:"Ledger size limit reached. Contact the owner."};
 // Compare the current invoice and receipt state inside the same transaction.
 const update=db.prepare(`UPDATE kml_ledger SET payload=?,revision=revision+1,updated_at=?
  WHERE id=1 AND revision=? AND (SELECT number FROM invoices WHERE job_id=?) IS ?
  AND (SELECT payload FROM invoices WHERE job_id=?) IS ?
  AND NOT EXISTS(SELECT 1 FROM receipts WHERE invoice_number=?) RETURNING revision`)
  .bind(payload,at,b.revision,id,inv?.number??null,id,inv?.payload??null,inv?.number??null);
 if(!inv)return await update.first()?{ok:true}:stale;
 const receipt=JSON.stringify({date:b.date,method:b.method,invoice:"INV-"+String(inv.number).padStart(4,"0")});
 const issue=db.prepare(`INSERT INTO receipts(invoice_number,payload,created_at)
  SELECT ?,?,? FROM kml_ledger WHERE id=1 AND revision=? AND payload=?`).bind(inv.number,receipt,at,b.revision+1,payload);
 const [result]=await db.batch([update,issue]);
 return result.results.length?{ok:true}:stale;
}
