import { customerExists, customerIdIsValid } from "./customers.js";

const maxBytes = 3 * 1024 * 1024;
const noCache = {"Cache-Control":"private, no-store"};
const response = (body, status=200) => Response.json(body,{status,headers:noCache});
const photoKinds = {
 before:{scope:"hire",prefix:"hires"}, after:{scope:"hire",prefix:"hires"},
 licence:{scope:"identity",prefix:"customers"}, vehicle:{scope:"identity",prefix:"customers"},
};

function photoAccess(env, staff) {
 let grants;
 try { grants=JSON.parse(env.KML_PHOTO_ACCESS || "{}"); } catch { return {}; }
 const email=typeof staff.email==="string" && staff.email.toLowerCase();
 if (!email || typeof staff.sub!=="string" || !staff.sub || !grants || !Object.hasOwn(grants,email) || !Array.isArray(grants[email])) return {};
 const permissions=grants[email];
 return {
  hire:env.KML_HIRE_PHOTOS_ENABLED==="true" && permissions.includes("hire") && env.KML_HIRE_PHOTOS,
  identity:env.KML_CUSTOMER_PHOTOS_ENABLED==="true" && permissions.includes("identity") && env.KML_CUSTOMER_PHOTOS,
 };
}

async function boundedImage(req) {
 if (!req.body) return new Uint8Array();
 const reader=req.body.getReader(), chunks=[];
 let length=0;
 try {
  while (true) {
   const {done,value}=await reader.read();
   if (done) break;
   length+=value.byteLength;
   if (length>maxBytes) { await reader.cancel(); return null; }
   chunks.push(value);
  }
 } finally { reader.releaseLock(); }
 const bytes=new Uint8Array(length);
 let offset=0;
 for (const chunk of chunks) { bytes.set(chunk,offset); offset+=chunk.byteLength; }
 return bytes;
}

// Accept the browser's baseline JPEG and remove optional metadata segments, including EXIF/GPS.
function cleanJpeg(bytes) {
 const word=offset => (bytes[offset]<<8) | bytes[offset+1];
 if (word(0)!==0xffd8) return null;
 const parts=[bytes.subarray(0,2)];
 let hasFrame=false,offset=2;
 while (offset+4<bytes.length) {
  const marker=word(offset),size=word(offset+2),end=offset+2+size;
  if (size<2 || end>bytes.length) return null;
  if (marker===0xffda) {
   if (!hasFrame) return null;
   // A single scan may contain stuffed bytes and restart markers. Nothing can follow EOI.
   for (let i=end;i+1<bytes.length;i++) {
    if (bytes[i]!==0xff) continue;
    const next=bytes[++i];
    if (next===0xd9 && i===bytes.length-1) return new Blob([...parts,bytes.subarray(offset)],{type:"image/jpeg"});
    if (next!==0 && (next<0xd0 || next>0xd7)) return null;
   }
   return null;
  }
  if (marker===0xffc0) {
   const height=word(offset+5),width=word(offset+7);
   if (hasFrame || size<8 || !height || !width || Math.max(height,width)>2400) return null;
   hasFrame=true;
  }
  if ([0xffc0,0xffc4,0xffdb,0xffdd].includes(marker)) parts.push(bytes.subarray(offset,end));
  else if (!(marker>=0xffe0 && marker<=0xffef) && marker!==0xfffe) return null;
  offset=end;
 }
 return null;
}

async function savePhoto(bucket,key,request,id,staff) {
 if (request.headers.get("Content-Type")!=="image/jpeg") return response({error:"Choose a photo that can be converted to JPEG."},415);
 if (Number(request.headers.get("Content-Length"))>maxBytes) return response({error:"Choose a photo under 3 MB."},413);
 const bytes=await boundedImage(request);
 if (!bytes) return response({error:"Choose a photo under 3 MB."},413);
 const image=cleanJpeg(bytes);
 if (!image) return response({error:"This photo could not be read. Take another photo or select a different image."},422);
 const digest=await crypto.subtle.digest("SHA-256",await image.arrayBuffer());
 const sha256=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
 const stored=await bucket.put(key,image,{onlyIf:new Headers({"If-None-Match":"*"}),customMetadata:{sha256,uploadedBy:staff.sub}});
 if (stored) return response({id},201);
 if ((await bucket.head(key))?.customMetadata?.sha256===sha256) return response({id});
 return response({error:"This photo was already saved with different contents. Select the photo again to start a new upload."},409);
}

async function activeHire(db,id) {
 return Boolean(await db.prepare(`SELECT 1 FROM kml_ledger, json_each(kml_ledger.payload,'$.jobs') AS job
  WHERE kml_ledger.id=1 AND json_extract(job.value,'$.id')=? AND json_extract(job.value,'$.type')='dry'`).bind(id).first());
}

export async function privatePhotoRequest(env,request,url,staff) {
 const access=photoAccess(env,staff);
 if (url.pathname==="/api/photos" && request.method==="GET") return response({hire:Boolean(access.hire),identity:Boolean(access.identity)});
 const match=url.pathname.match(/^\/api\/photos\/(before|after|licence|vehicle)\/([A-Za-z0-9_-]{1,80})(?:\/([a-f0-9-]{36}))?$/);
 if (!match || match[3] && !customerIdIsValid(match[3])) return response({error:"Photo not found."},404);
 const [,category,recordId,photoId]=match;
 const kind=photoKinds[category];
 const bucket=access[kind.scope];
 if (!bucket) return response({error:"Photo storage is unavailable for this sign-in."},403);
 if (request.method!=="GET" && !(request.method==="PUT" && photoId)) return response({error:"Method not allowed."},405);
 try {
  const exists=await (kind.scope==="hire" ? activeHire(env.DB,recordId) : customerExists(env.DB,recordId));
  if (!exists) return response({error:"This record is unavailable. Open a saved customer or sync the dry hire job first."},404);
  const prefix=`${kind.prefix}/${recordId}/${category}/`;
  if (request.method==="PUT") return await savePhoto(bucket,prefix+photoId,request,photoId,staff);
  if (!photoId) {
   const cursor=url.searchParams.get("cursor")||undefined;
   if (cursor?.length>4096) return response({error:"Invalid photo list page."},400);
   const page=await bucket.list({prefix,limit:24,cursor});
   const photos=page.objects.map(object=>({id:object.key.slice(prefix.length),uploaded:object.uploaded.toISOString()}));
   return response({photos,next:page.truncated ? page.cursor : null});
  }
  const saved=await bucket.get(prefix+photoId);
  if (!saved) return response({error:"Photo not found."},404);
  return new Response(saved.body,{headers:{...noCache,"Content-Type":"image/jpeg","X-Content-Type-Options":"nosniff",
   "Content-Security-Policy":"default-src 'none'; sandbox","Cross-Origin-Resource-Policy":"same-origin","Referrer-Policy":"no-referrer"}});
 } catch { return response({error:"Photo storage could not respond. Check your connection and try again."},503); }
}
