import { invoiceOutsideArchive } from "./cleanup-preview.js";

export const customerIdIsValid = value => typeof value === "string" &&
 /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);

const fieldLimits = {name:80, phone:40, email:120, address:240, notes:1000};
const profileFields = "id,name,phone,email,address,notes,revision,updated_at";

function response(body, status = 200) {
 return Response.json(body, {status, headers:{"Cache-Control":"no-store"}});
}

export async function customerExists(db, id) {
 return customerIdIsValid(id) && Boolean(await db.prepare("SELECT 1 FROM customers WHERE id=?").bind(id).first());
}

async function searchCustomers(db, query) {
 const text = query.trim().slice(0, 120);
 const pattern = "%" + text.replace(/[\\%_]/g, "\\$&") + "%";
 const digits = /^[+().\d\s-]+$/.test(text) ? text.replace(/\D/g, "") : "";
 const local = /^61[23478]\d{8}$/.test(digits) ? "0" + digits.slice(2) : digits;
 const {results} = await db.prepare(`WITH contacts AS (
  SELECT id,name,phone,email,address,
   replace(replace(replace(replace(replace(replace(replace(phone,' ',''),'-',''),'(',''),')',''),'+',''),'.',''),char(9),'') AS digits
  FROM customers
 ) SELECT id,name,phone,email,address FROM contacts
  WHERE name LIKE ? ESCAPE '\\' OR email LIKE ? ESCAPE '\\' OR phone LIKE ? ESCAPE '\\'
     OR (? <> '' AND (digits LIKE ? OR
       (CASE WHEN digits GLOB '61[23478][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]' THEN '0'||substr(digits,3) ELSE digits END) LIKE ?))
  ORDER BY name COLLATE NOCASE,id LIMIT 51`).bind(pattern, pattern, pattern, digits, "%" + digits + "%", "%" + local + "%").all();
 return response({customers:results.slice(0,50), more:results.length > 50});
}

async function history(db, id, includeBilling) {
 const customer = await db.prepare(`SELECT ${profileFields} FROM customers WHERE id=?`).bind(id).first();
 if (!customer) return response({error:"Customer not found."},404);
 const [{results:jobs},{results:quotes}] = await db.batch([
  db.prepare(`SELECT json_extract(job.value,'$.id') AS id, json_extract(job.value,'$.date') AS date,
   json_extract(job.value,'$.type') AS type, json_extract(job.value,'$.total') AS total,
   json_extract(job.value,'$.paid') AS paid, invoice.number AS invoice_number, receipt.invoice_number AS receipt_number,
   collection.job_id IS NOT NULL AS has_collection, returned.job_id IS NOT NULL AS has_return
   FROM kml_ledger, json_each(kml_ledger.payload,'$.jobs') AS job
   LEFT JOIN quote_customer_details AS detail ON detail.quote_id=json_extract(job.value,'$.quoteId')
   LEFT JOIN invoices AS invoice ON invoice.job_id=json_extract(job.value,'$.id') AND ${invoiceOutsideArchive("invoice.number")}
   LEFT JOIN receipts AS receipt ON receipt.invoice_number=invoice.number
   LEFT JOIN signed_handovers AS collection ON collection.job_id=json_extract(job.value,'$.id')
   LEFT JOIN hire_returns AS returned ON returned.job_id=json_extract(job.value,'$.id')
   WHERE kml_ledger.id=1 AND (json_extract(job.value,'$.customerId')=?
    OR (json_type(job.value,'$.customerId') IS NULL AND detail.customer_id=?))
   ORDER BY date DESC, id LIMIT 250`).bind(id,id),
  db.prepare(`SELECT q.id,q.quote_number,q.job_date,q.created_at,q.total,q.status FROM quotes AS q
   JOIN quote_customer_details AS detail ON detail.quote_id=q.id
   WHERE detail.customer_id=? AND q.status!='deleted' ORDER BY q.created_at DESC LIMIT 250`).bind(id)
 ]);
 const historyJobs=includeBilling?jobs:jobs.map(({invoice_number,receipt_number,...job})=>job);
 return response({customer,jobs:historyJobs,quotes});
}

async function saveCustomer(db, request, id) {
 let input;
 try {
  const raw = await request.text();
  if (raw.length > 7000) return response({error:"Customer details are too long."},413);
  input = JSON.parse(raw);
 } catch { return response({error:"Invalid customer details."},400); }
 if (!input || typeof input !== "object" || Array.isArray(input) ||
     !Number.isSafeInteger(input.revision) || input.revision < 0) {
  return response({error:"Invalid customer revision."},400);
 }
 const fields = {};
 for (const [name,limit] of Object.entries(fieldLimits)) {
  if (typeof input[name] !== "string" || input[name].trim().length > limit) {
   return response({error:`Enter a valid ${name} (up to ${limit} characters).`},400);
  }
  fields[name] = input[name].trim();
 }
 if (!fields.name) return response({error:"Enter a customer name."},400);
 if (fields.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email)) {
  return response({error:"Enter a valid email address."},400);
 }
 const values = Object.values(fields);
 const changedAt = new Date().toISOString();
 if (input.revision === 0) {
  const created = await db.prepare(`INSERT INTO customers (id,name,phone,email,address,notes,updated_at)
   VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING RETURNING ${profileFields}`).bind(id,...values,changedAt).first();
  if (created) return response({customer:created},201);
 }
 const before = await db.prepare(`SELECT ${profileFields} FROM customers WHERE id=?`).bind(id).first();
 if (!before) return response({error:"Customer not found."},404);
 // A retry after a lost response can acknowledge a save that already reached D1.
 if (Object.keys(fields).every(key => fields[key] === before[key])) return response({customer:before});
 if (input.revision > 0) {
  const updated = await db.prepare(`UPDATE customers SET name=?,phone=?,email=?,address=?,notes=?,
   updated_at=?,revision=revision+1 WHERE id=? AND revision=? RETURNING ${profileFields}`)
   .bind(...values,changedAt,id,input.revision).first();
  if (updated) return response({customer:updated});
 }
 return response({error:"This customer changed on another device. Keep your edits and reopen the saved profile before saving again."},409);
}

export async function customerRequest(db, request, url, {includeBilling=true}={}) {
 if (url.pathname === "/api/customers") {
  if (request.method === "GET") return searchCustomers(db,"");
  return response({error:"Method not allowed."},405);
 }
 if (url.pathname === "/api/customers/search") {
  if (request.method !== "POST") return response({error:"Method not allowed."},405);
  let input;
  try {
   const raw=await request.text();
   if(raw.length>1500)return response({error:"Customer search is too long."},413);
   input=JSON.parse(raw);
  } catch {return response({error:"Invalid customer search."},400);}
  if(typeof input?.query!=="string")return response({error:"Enter customer search text."},400);
  return searchCustomers(db,input.query);
 }
 const id = url.pathname.slice("/api/customers/".length);
 if (!customerIdIsValid(id)) return response({error:"Customer not found."},404);
 if (request.method === "GET") return history(db,id,includeBilling);
 if (request.method === "POST") return saveCustomer(db,request,id);
 return response({error:"Method not allowed."},405);
}
