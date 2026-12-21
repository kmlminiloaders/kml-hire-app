import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { brandArtworkBytes } from "../branding.js";

const aud = amount => new Intl.NumberFormat("en-AU", {style:"currency",currency:"AUD"}).format(Number(amount) || 0);
const perthTime = value => new Date(value).toLocaleString("en-AU", {timeZone:"Australia/Perth"});
const returnChecks = [
 "Machine and attachments returned", "Trailer inspected", "Fuel and hour meter checked",
 "Damage and cleanliness inspected", "Additional charges reviewed", "Bond settlement recorded"
];

async function createReport(title,lab) {
 const document = await PDFDocument.create();
 const font = await document.embedFont(StandardFonts.Helvetica);
 const bold = await document.embedFont(StandardFonts.HelveticaBold);
 const artwork = await document.embedJpg(brandArtworkBytes());
 const ink = rgb(.06,.12,.13), teal = rgb(.03,.48,.47), white = rgb(1,1,1);
 let page, y;

 function nextPage() {
  page = document.addPage([595,842]);
  page.drawRectangle({x:0,y:760,width:595,height:82,color:ink});
  page.drawImage(artwork, {x:35,y:771,...artwork.scaleToFit(92,62)});
  page.drawText(lab?"TEST ONLY - NO LEGAL EFFECT":"KENDENUP MINI LOADERS", {x:146,y:803,size:18,font:bold,color:white});
  page.drawText(title, {x:146,y:779,size:12,font:bold,color:white});
  y = 730;
 }

 function line(value, heading = false) {
  const face = heading ? bold : font;
  const size = heading ? 13 : 10;
  const write = text => {
   if (y < 55) nextPage();
   page.drawText(text, {x:35,y,size,font:face,color:heading ? teal : ink});
  };
  const words = String(value ?? "").replace(/[^\x20-\x7E•—–’‘“”]/g,"?").split(/\s+/);
  let text = "";
  for (const word of words) {
   for (const part of word.match(/.{1,65}/g) || [""]) {
    const candidate = text ? text + " " + part : part;
    if (text && face.widthOfTextAtSize(candidate,size) > 520) {
     write(text);
     y -= 15;
     text = part;
    } else text = candidate;
   }
  }
  write(text);
  y -= heading ? 22 : 17;
 }

 async function signature(dataUrl) {
  const image = await document.embedPng(dataUrl.split(",")[1]);
  if (y < 170) nextPage();
  const scale = Math.min(350 / image.width, 100 / image.height);
  page.drawRectangle({x:35,y:y-110,width:360,height:110,color:ink});
  page.drawImage(image,{x:40,y:y-105,width:image.width*scale,height:image.height*scale});
  y -= 130;
 }

 nextPage();
 return {line,signature,save:() => document.saveAsBase64()};
}

export async function collectionReportPDF(x,lab=false) {
 const {line,signature,save} = await createReport("SIGNED COLLECTION / SAFETY INDUCTION",lab);
 line("Customer: " + x.customer,true);
 line("Signed by: " + x.signer);
 line("Instructor: " + x.trainer);
 line("Signed (WA): " + perthTime(x.signedAt));
 line("Pickup: " + x.out + " (WA)");
 line("Return due: " + x.due + " (WA)");
 line("Collection meter: " + x.start);
 if(Number.isFinite(x.bond)) line("Bond required: " + aud(x.bond));
 line("Bond held: " + aud(x.held));
 line("Machine hours per day: " + x.allowance);
 line("Excess rate: " + (x.excessRate == null ? "Not recorded" : aud(x.excessRate) + "/hour"));
 line("Safety induction",true);
 line("Version: " + x.safetyVersion);
 for (const label of x.safetyLabels || []) line("Completed - " + label);
 if (x.attachmentSafety?.length) {
  line("Attachment demonstrations",true);
  for (const item of x.attachmentSafety) line(item.name + ": " + item.rule);
 }
 line("Collection condition",true);
 for (const item of x.inspections?.out || []) line(item.item + ": " + item.condition + " " + (item.notes || ""));
 line("Notes: " + (x.notesOut || ""));
 line("Customer acknowledgement",true);
 if(x.agreementAcknowledgement) line(x.agreementAcknowledgement);
 line(x.acknowledgement);
 if(x.signatureNotice) line(x.signatureNotice);
 await signature(x.signature);
 line("Original stored signature.");
 if (x.agreementAccepted) {
  line("Accepted draft hire agreement - " + x.agreementVersion,true);
  for (const paragraph of x.agreementText.split("\n")) line(paragraph);
  line(x.signatureNotice ? "Integrated wording retained. Insurer verification outstanding." : "Draft pilot only - not an approved production agreement.");
 } else line("This report is not a separate signed hire agreement.");
 return save();
}

export async function returnReportPDF(x,lab=false) {
 const {line,save} = await createReport("DRY HIRE RETURN INSPECTION",lab);
 line("Customer: " + x.customer,true);
 line("Pickup: " + x.out + " (WA)");
 line("Expected return: " + x.due + " (WA)");
 line("Actual return: " + x.back + " (WA)");
 line("Recorded (WA): " + perthTime(x.returnedAt));
 line("Machine usage",true);
 line("Collection meter: " + x.start);
 line("Return meter: " + x.end);
 line("Hours used: " + x.used);
 line("Allowed machine hours per hire day: " + x.allowance);
 line("Excess hours: " + x.excess);
 line("Proposed excess charge: " + (x.excessCharge == null ? "No agreed rate recorded" : aud(x.excessCharge)));
 line("Return checks",true);
 for (const index of x.checksBack || []) if (returnChecks[index]) line("Completed - " + returnChecks[index]);
 line("Return condition",true);
 for (const item of x.inspections?.back || []) line(item.item + ": " + item.condition + (item.notes ? " - " + item.notes : ""));
 if (x.notesBack) line("Notes: " + x.notesBack);
 line("Bond settlement",true);
 if(Number.isFinite(x.bond)) line("Bond required: " + aud(x.bond));
 line("Bond held: " + aud(x.held));
 line("Bond refunded: " + aud(x.refund));
 line("Bond retained: " + aud(x.retained));
 if([x.held,x.refund,x.retained].every(Number.isFinite)) line("Balance still held: " + aud(Math.round((x.held-x.refund-x.retained)*100)/100));
 return save();
}
