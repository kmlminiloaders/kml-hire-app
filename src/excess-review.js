const response=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const activeDryHire=`EXISTS (SELECT 1 FROM kml_ledger, json_each(kml_ledger.payload,'$.jobs') AS job
 WHERE kml_ledger.id=1 AND json_extract(job.value,'$.id')=returned.job_id AND json_extract(job.value,'$.type')='dry')`;

export function canReviewExcess(env,assignedRole){
 return env.KML_EXCESS_REVIEW_ENABLED==="true" && ["owner","staff","booking"].includes(assignedRole);
}

function proposalFor(payload){
 const {status,start,end,allowance,excess,excessRate,excessCharge}=JSON.parse(payload);
 const cents=Math.round(excessCharge*100);
 if(status!=="returned"||!Number.isFinite(excess)||excess<=0||!Number.isFinite(excessRate)||excessRate<=0||
    !Number.isFinite(excessCharge)||!Number.isSafeInteger(cents)||cents<=0)return null;
 return {start,end,allowance,excess,excessRate,amountCents:cents};
}

const decisionView=detail=>detail ? {
 decision:detail.decision,reason:detail.reason,reviewer:detail.reviewer_email,reviewedAt:detail.reviewed_at,
} : null;

export async function excessReviewRequest(db,req,id,identity){
 if(!["GET","POST"].includes(req.method))return response({error:"Method not allowed."},405);
 const returned=await db.prepare(`SELECT returned.payload,returned.returned_at,review.decision,review.reason,
  review.proposal AS reviewed_proposal,review.reviewer_email,review.reviewed_at FROM hire_returns AS returned
  LEFT JOIN kml_excess_reviews AS review ON review.job_id=returned.job_id
  WHERE returned.job_id=? AND ${activeDryHire}`).bind(id).first();
 if(!returned)return response({error:"Open a completed return for an active dry hire."},404);
 const proposal=proposalFor(returned.payload);
 if(req.method==="GET")return response({proposal:returned.decision?JSON.parse(returned.reviewed_proposal):proposal,
  review:decisionView(returned.decision&&returned)});
 if(!proposal)return response({error:"This return has no saved excess charge to review."},409);
 let input;
 try{
  const raw=await req.text();
  if(raw.length>2400)return response({error:"Keep the review note within 400 characters."},413);
  input=JSON.parse(raw);
 }catch{return response({error:"Invalid review."},400);}
 const decision=input?.decision,reason=typeof input?.reason==="string"?input.reason.trim():"";
 if(!["approved","waived"].includes(decision)||reason.length>400||decision==="waived"&&!reason){
  return response({error:"Choose a decision and enter a reason if waiving the charge."},400);
 }
 // Use the saved return and check that it still belongs to a live booking at commit time.
 const written=await db.prepare(`INSERT INTO kml_excess_reviews
  (job_id,decision,reason,reviewer_subject,reviewer_email,reviewed_at,proposal,return_recorded_at)
  SELECT returned.job_id,?,?,?,?,?,?,returned.returned_at FROM hire_returns AS returned
  WHERE returned.job_id=? AND returned.returned_at=? AND returned.payload=? AND ${activeDryHire}
  ON CONFLICT(job_id) DO NOTHING RETURNING decision,reason,reviewer_subject,reviewer_email,reviewed_at`)
  .bind(decision,reason,identity.sub,identity.email,new Date().toISOString(),JSON.stringify(proposal),id,returned.returned_at,returned.payload).first();
 if(written)return response({proposal,review:decisionView(written)},201);
 const existing=await db.prepare(`SELECT review.decision,review.reason,review.reviewer_subject,review.reviewer_email,review.reviewed_at,review.proposal
  FROM kml_excess_reviews AS review JOIN hire_returns AS returned ON returned.job_id=review.job_id
  WHERE review.job_id=? AND review.return_recorded_at=returned.returned_at AND ${activeDryHire}`).bind(id).first();
 if(existing?.reviewer_subject===identity.sub&&existing.decision===decision&&existing.reason===reason){
  return response({proposal:JSON.parse(existing.proposal),review:decisionView(existing)});
 }
 return response({error:"A review already exists or the booking changed. Reopen the return to see the saved decision."},409);
}
