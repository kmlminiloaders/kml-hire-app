// In-memory SQLite rehearsal only. Never import this into the deployed Worker.
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHash, randomUUID} from 'node:crypto';
const digest=t=>createHash('sha256').update(t).digest('hex');
const requireThat=(ok,message)=>{if(!ok)throw Error(message)};
export function rehearsal(){
 const db=new DatabaseSync(':memory:');
 db.exec(readFileSync(new URL('../schema.sql',import.meta.url),'utf8'));
 db.exec(`CREATE TABLE amendments(
  id TEXT PRIMARY KEY, quote_id TEXT NOT NULL, token_hash TEXT UNIQUE NOT NULL,
  owner TEXT NOT NULL, original TEXT NOT NULL, proposal TEXT NOT NULL, revision INTEGER NOT NULL,
  created TEXT NOT NULL, expires TEXT NOT NULL, state TEXT NOT NULL, decision TEXT);
  CREATE UNIQUE INDEX one_pending ON amendments(quote_id) WHERE state='pending';`);
 function atomic(f){
  db.exec('BEGIN IMMEDIATE');
  try{const r=f();db.exec('COMMIT');return r}
  catch(e){db.exec('ROLLBACK');throw e}
 }
 function load(id){
  const q=db.prepare("SELECT * FROM quotes WHERE id=? AND status='accepted'").get(id);
  const l=db.prepare("SELECT * FROM kml_ledger WHERE id=1").get();
  requireThat(q?.accepted_at && q.accepted_by && l,'Accepted quote required');
  const ledger=JSON.parse(l.payload);
  const jobs=ledger.jobs.filter(j=>j.quoteId===id);
  const job=jobs[0];
  requireThat(jobs.length===1 && job.id && job.paid===false && job.type===q.hire_type &&
    job.total===q.total && !ledger.handover?.[job.id],'Review linked job');
  const blocked=db.prepare(`SELECT 1 FROM invoices WHERE job_id=?
    UNION ALL SELECT 1 FROM handover_drafts WHERE job_id IN (?,?,?)
    UNION ALL SELECT 1 FROM signed_handovers WHERE job_id=?
    UNION ALL SELECT 1 FROM hire_returns WHERE job_id=?`)
   .get(job.id,job.id,'collection:'+job.id,'return:'+job.id,job.id,job.id);
  requireThat(!blocked,'Financial or handover evidence present');
  const {token,...snapshot}=q;
  return {ledger,job,revision:l.revision,original:JSON.stringify({snapshot,job})};
 }
 function propose(actor,id,change){
  requireThat(actor?.assignedRole==='owner'&&actor.sub,'Assigned owner required');
  requireThat(change && Object.keys(change).sort().join(',')==='date,location,reason','Schedule only');
  const {date,location,reason}=change;
  requireThat(typeof date==='string' && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
   new Date(date).toISOString().slice(0,10)===date && [location,reason].every(v=>typeof v==='string'&&v.trim()&&v.length<=240),'Invalid request');
  return atomic(()=>{
   const {job,revision,original}=load(id);
   requireThat(job.date!==date || job.location!==location,'Unchanged');
   const key=randomUUID(), token=randomUUID(), now=new Date();
   db.prepare("UPDATE amendments SET state='expired' WHERE quote_id=? AND state='pending' AND expires<=?").run(id,now.toISOString());
   db.prepare("INSERT INTO amendments VALUES(?,?,?,?,?,?,?,?,?,'pending',NULL)").run(
    key,id,digest(token),actor.sub,original,JSON.stringify({date,location,reason}),revision,
    now.toISOString(),new Date(+now+86400000).toISOString());
   return {key,token};
  });
 }
 function decide(token,{accept,name,experience}){
  return atomic(()=>{
   const now=new Date().toISOString();
   const a=db.prepare("SELECT * FROM amendments WHERE token_hash=? AND state='pending' AND expires>?").get(digest(token),now);
   requireThat(a && typeof accept==='boolean' && typeof name==='string' && name.trim() && name.length<=120,'Fresh decision required');
   if(accept){
    const {ledger,job,revision,original}=load(a.quote_id);
    requireThat(original===a.original && revision===a.revision,'Stale proposal');
    requireThat(job.type!=='dry'||['yes','no'].includes(experience),'Fresh declaration required');
    const {date,location}=JSON.parse(a.proposal);
    Object.assign(job,{date,location});
    const updated=db.prepare("UPDATE kml_ledger SET payload=?,revision=revision+1,updated_at=? WHERE id=1 AND revision=?")
     .run(JSON.stringify(ledger),now,revision);
    requireThat(updated.changes===1,'Stale ledger');
   }
   db.prepare('UPDATE amendments SET state=?,decision=? WHERE id=?').run(accept?'accepted':'declined',
    JSON.stringify({at:now,name:name.trim(),experience:accept&&['yes','no'].includes(experience)?experience:null}),a.id);
   return a.id;
  });
 }
 return {db,propose,decide};
}
