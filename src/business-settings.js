import { validBondCents } from "../customer-documents.js";

export const bookingSettings = ["wet","travelRate","freeKm","dry1","dry3","dry7","minHours","excessRate","attachmentRates","dryBondCents"];
export const financeSettings = ["taxRate","gst","gstRate","fyStart","invoice"];
export const invoiceSettings = ["abn","accountName","bsb","account","terms"];

const reply=(body,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
const pick=(data,keys)=>Object.fromEntries(keys.map(key=>[key,data[key]]));
const visible=(data,role)=>pick(data,role==="booking"?bookingSettings:role==="finance"?financeSettings:[...bookingSettings,...financeSettings]);
const isRecord=value=>value && typeof value==="object" && !Array.isArray(value);

function clean(settings){
 if(!isRecord(settings)||!isRecord(settings.invoice))return null;
 const data=visible(settings,"owner");
 if(data.dryBondCents!==undefined&&!validBondCents(data.dryBondCents))return null;
 const {attachmentRates,wet,minHours,excessRate,taxRate,gst,gstRate,fyStart}=data;
 const invoice=pick(settings.invoice,invoiceSettings);
 const nonnegative=value=>Number.isFinite(value)&&value>=0;
 if(![data.travelRate,data.freeKm,data.dry1,data.dry3,data.dry7,gstRate].every(nonnegative)||
    !Number.isFinite(wet)||wet<130||!Number.isFinite(minHours)||minHours<.5||
    !(excessRate===null||nonnegative(excessRate))||typeof gst!=="boolean"||!nonnegative(taxRate)||taxRate>60||
    !/^\d{4}-\d{2}-\d{2}$/.test(fyStart)||!Number.isFinite(Date.parse(fyStart))||
    !Array.isArray(attachmentRates)||attachmentRates.length!==8||!attachmentRates.every(nonnegative))return null;
 if(![20,60,12,20].every((max,i)=>typeof invoice[invoiceSettings[i]]==="string"&&invoice[invoiceSettings[i]].length<=max)||
    !nonnegative(invoice.terms)||invoice.terms>90)return null;
 return {...data,invoice};
}

export async function businessSettingsRequest(env,request,role,canEdit){
 if(env.KML_SHARED_SETTINGS_ENABLED!=="true")return reply({error:"Shared business settings are inactive."},404);
 if(request.method==="GET"){
  const row=await env.DB.prepare("SELECT payload,revision FROM kml_business_settings WHERE id=1").first();
  return reply(row?{settings:visible(JSON.parse(row.payload),role),revision:row.revision,canEdit}:{settings:null,revision:0,canEdit});
 }
 if(request.method!=="POST")return reply({error:"Method not allowed."},405);
 if(!canEdit)return reply({error:"Only an assigned owner can publish business settings."},403);
 let input;
 try{
  const raw=await request.text();
  if(raw.length>6000)return reply({error:"Settings are too large."},413);
  input=JSON.parse(raw);
 }catch{return reply({error:"Invalid business settings."},400);}
 const data=clean(input?.settings),revision=input?.revision;
 if(!data||!Number.isSafeInteger(revision)||revision<0)return reply({error:"Review the rates and payment details before publishing settings."},400);
 const payload=JSON.stringify(data),at=new Date().toISOString();
 const result=revision===0?
  await env.DB.prepare("INSERT INTO kml_business_settings VALUES(1,?,1,?) ON CONFLICT(id) DO NOTHING RETURNING revision").bind(payload,at).first():
  await env.DB.prepare("UPDATE kml_business_settings SET payload=?,revision=revision+1,updated_at=? WHERE id=1 AND revision=? RETURNING revision")
   .bind(payload,at,revision).first();
 if(result)return reply({settings:data,revision:result.revision,canEdit});
 const saved=await env.DB.prepare("SELECT payload,revision FROM kml_business_settings WHERE id=1").first();
 if(saved?.payload===payload)return reply({settings:data,revision:saved.revision,canEdit});
 return reply({error:"Business settings changed on another device. Review the latest shared settings before publishing."},409);
}
