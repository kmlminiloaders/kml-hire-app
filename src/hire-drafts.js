const collectionFields = ["trainer", "out", "due", "bond", "held", "allowance", "excessRate", "start", "fuel", "notesOut", "safetyVersion"];
const returnFields = ["back", "end", "refund", "retained", "notesBack"];
const attachmentNames = ["4-in-1 bucket", "Trencher", "Power head / auger", "Rake bucket", "Cement mixer"];
const conditions = ["Not checked", "OK", "Issue", "Not applicable"];
const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);

// Only send editable draft fields. Completed records, signatures and legal acceptance
// stay in their existing workflows and are never taken from a draft.
export function draftFields(value, stage) {
 const record = {};
 for (const key of stage === "collection" ? collectionFields : returnFields) {
  const field = value[key];
  if (typeof field === "string" || Number.isFinite(field)) record[key] = String(field).slice(0, 2000);
 }
 for (const key of stage === "collection" ? ["checksOut", "safety"] : ["checksBack"]) {
  if (Array.isArray(value[key])) record[key] = [...new Set(value[key].filter(i => Number.isInteger(i) && i >= 0 && i < 100))];
 }
 const inspect = items => (Array.isArray(items) ? items : []).slice(0, 20).map(item => ({
  item: String(item?.item || "").slice(0, 150),
  condition: conditions.includes(item?.condition) ? item.condition : "Not checked",
  notes: String(item?.notes || "").slice(0, 1000)
 }));
 if (stage === "return") {
  record.inspectionsBack = inspect(value.inspectionsBack);
 } else {
  record.cleaning = value.cleaning !== false;
  record.inspections = {out: inspect(value.inspections?.out)};
  if (Array.isArray(value.attachmentSafety)) record.attachmentSafety = value.attachmentSafety
   .filter(item => attachmentNames.includes(item?.name)).slice(0, 5)
   .map(({name, demonstrated}) => ({name, demonstrated: demonstrated === true}));
 }
 return record;
}

const activeJob = `EXISTS (SELECT 1 FROM kml_ledger, json_each(kml_ledger.payload, '$.jobs') AS job
 WHERE kml_ledger.id=1 AND json_extract(job.value,'$.id')=? AND json_extract(job.value,'$.type')='dry')`;

export const draftWriteGuard = `(? IS NULL OR ? = COALESCE((SELECT revision FROM handover_drafts WHERE job_id=?),0)
 OR ? = (SELECT json_extract(payload,'$.editId') FROM handover_drafts WHERE job_id=?))`;

export function draftWriteParams(input, stage, id) {
 const key = stage + ":" + id;
 const revision = Object.hasOwn(input, "draftRevision") ? (Number.isSafeInteger(input.draftRevision) && input.draftRevision >= 0 ? input.draftRevision : -1) : null;
 const editId = typeof input.draftEditId === "string" ? input.draftEditId : null;
 return [revision, revision, key, editId, key];
}

export async function hireDraft(db, req, id, respond) {
 const job = await db.prepare(`SELECT ${activeJob} AS active,
  (SELECT payload FROM signed_handovers WHERE job_id=?) AS signed,
  (SELECT payload FROM hire_returns WHERE job_id=?) AS returned`).bind(id,id,id).first();
 if (!job.active) return respond({error:"This dry hire is missing, archived, or waiting for the job to sync."}, 404);
 const stage = job.returned ? "complete" : job.signed ? "return" : "collection";
 const key = stage + ":" + id;
 if (req.method === "GET") {
  // Existing manually backed-up collection drafts can be read until the first automatic save.
  const row = stage === "complete" ? null : await db.prepare("SELECT payload,revision FROM handover_drafts WHERE job_id=?").bind(key).first();
  let legacy;
  if (!row && stage === "collection") {
   const saved = await db.prepare("SELECT payload FROM handover_drafts WHERE job_id=?").bind(id).first();
   if (saved) legacy = JSON.parse(saved.payload);
  }
  const payload = row ? JSON.parse(row.payload) : {record: legacy?.status === "draft" ? draftFields(legacy, stage) : null};
  const handover = job.returned || job.signed;
  const completed = handover ? JSON.parse(handover) : null;
  if (completed) delete completed.signature;
  return respond({stage, ...payload, revision:row?.revision ?? 0, handover:completed});
 }
 if (req.method !== "POST") return respond({error:"Method not allowed"}, 405);
 let input;
 try {
  const raw = await req.text();
  if (raw.length > 50000) return respond({error:"This draft is too large. Shorten the inspection notes before syncing."}, 413);
  input = JSON.parse(raw);
 } catch { return respond({error:"Invalid draft"}, 400); }
 if (!isRecord(input) || !Number.isSafeInteger(input.revision) || input.revision < 0 ||
     typeof input.editId !== "string" || !/^[a-zA-Z0-9-]{1,80}$/.test(input.editId) || !isRecord(input.record)) {
  return respond({error:"Invalid draft"}, 400);
 }
 if (stage === "complete" || input.stage !== stage) {
  return respond({error:"The hire moved to another stage. Retrieve the saved record."}, 409);
 }
 const payload = JSON.stringify({record:draftFields(input.record, stage), editId:input.editId});
 const eligible = `${activeJob} AND NOT EXISTS (SELECT 1 FROM hire_returns WHERE job_id=?)
  AND EXISTS (SELECT 1 FROM signed_handovers WHERE job_id=?) = ?`;
 const at = new Date().toISOString();
 const params = [id, id, id, Number(stage === "return")];
 const result = input.revision === 0 ? await db.prepare(`INSERT INTO handover_drafts (job_id,payload,updated_at)
  SELECT ?,?,? WHERE ${eligible} ON CONFLICT(job_id) DO NOTHING RETURNING revision`).bind(key,payload,at,...params).first()
  : await db.prepare(`UPDATE handover_drafts SET payload=?,revision=revision+1,updated_at=?
  WHERE job_id=? AND revision=? AND ${eligible} RETURNING revision`).bind(payload,at,key,input.revision,...params).first();
 if (result) return respond(result);
 const saved = await db.prepare("SELECT payload,revision FROM handover_drafts WHERE job_id=?").bind(key).first();
 // A device may retry the same save after the server committed it and the connection dropped.
 if (saved?.payload === payload) return respond({revision:saved.revision});
 return respond({error:"The cloud draft changed. Review both copies before saving again."}, 409);
}
