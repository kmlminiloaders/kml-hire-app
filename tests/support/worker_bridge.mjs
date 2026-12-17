import { createInterface } from "node:readline";
import { PDFDocument } from "pdf-lib";
import { openWorker, privateOrigin } from "./worker.mjs";
import { pdfText } from "./pdf.mjs";
import { syntheticPhotoEnv } from "./photos.mjs";

const scoped=process.argv.includes("--scoped-staff");
const excessReview=process.argv.includes("--excess-review");
const billingCorrections=process.argv.includes("--billing-corrections");
const staffEnv={};
if(scoped||excessReview||billingCorrections)staffEnv.KML_STAFF_ROLES=JSON.stringify({
 "owner@example.invalid":"owner","operator@example.invalid":billingCorrections?"finance":"booking","other@example.invalid":"finance",
});
if(scoped)staffEnv.KML_STAFF_PERMISSIONS_ENABLED="true";
if(scoped&&process.argv.includes("--shared-settings"))staffEnv.KML_SHARED_SETTINGS_ENABLED="true";
if(excessReview)staffEnv.KML_EXCESS_REVIEW_ENABLED="true";
if(billingCorrections)staffEnv.KML_CORRECTION_REQUESTS_ENABLED="true";
if(process.argv.includes("--quote-first"))staffEnv.KML_QUOTE_FIRST="true";
if(scoped&&process.argv.includes("--cashier"))staffEnv.KML_DRY_PAYMENT_STAFF='["operator@example.invalid"]';
const worker = await openWorker({signedPilot:!process.argv.includes("--locked"),photoEnv:syntheticPhotoEnv(),staffEnv});
try{
 const setup = await worker.request(privateOrigin+"/api/ledger",{
  method:"POST",headers:{Origin:privateOrigin},session:scoped?"owner":"valid",
  body:JSON.stringify({revision:0,record:{jobs:[],expenses:[],deletedJobQuoteIds:[]}})
 });
 if(!setup.ok)throw Error("Could not initialise the empty test ledger");
 process.stdout.write(JSON.stringify({ready:true})+"\n");
 for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
  let result;
  try{
   const command = JSON.parse(line);
   if(command.operation==="request"){
    const response = await worker.request(command.url,command.options);
    const isPhoto=/^image\//.test(response.headers.get("Content-Type")||"");
    const body=isPhoto ? Buffer.from(await response.arrayBuffer()).toString("base64") : await response.text();
    result = {status:response.status,headers:Object.fromEntries(response.headers),body,isPhoto};
   }else if(command.operation==="outbox"){
    result = worker.outbox;
   }else if(command.operation==="email-status"){
    worker.setEmailStatus(command.status);
    result = true;
   }else if(command.operation==="pdf-pages"){
    const pdf = await PDFDocument.load(Buffer.from(command.pdf,"base64"));
    result = pdf.getPageCount();
   }else if(command.operation==="pdf-text"){
    result = await pdfText(command.pdf);
   }else if(command.operation==="unexpected"){
    result = worker.unexpected;
   }else{
    throw Error("Unknown test operation");
   }
   process.stdout.write(JSON.stringify({result})+"\n");
  }catch(error){
   process.stdout.write(JSON.stringify({error:error.message})+"\n");
  }
 }
}finally{
 worker.close();
}
