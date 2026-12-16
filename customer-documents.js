import { brandedArtwork } from "./branding.js";

export const wetHireDescription = "Wet hire - agreed scope of works (fixed price)";

const internalPricing = [
 /\b(?:hourly|per[\s-]+(?:labou?r[\s-]+)?(?:hours?|hrs?))\b|\/\s*(?:h|hrs?|hours?)\b/i,
 /\b\d+(?:[.,]\d+)?\s*[- ]?\s*(?:hours?|hrs?|h)\b|\b(?:hours?|hrs?)\s*[:=]\s*\d/i,
 /\b(?:estimated|billable|machine|labou?r)\s+(?:hours?|hrs?)\b/i,
 /\b(?:labou?r|internal|operator|wet hire)\s+(?:rate|cost(?:ing)?|estimate)\b/i,
 /\b(?:profit|gross|net|internal)\s+margin\b|\b(?:margin|mark[ -]?up|profit)\s*[:=]?\s*\$?\s*\d|\b\d+(?:[.,]\d+)?\s*%\s*(?:margin|mark[ -]?up|profit)\b/i,
];

function customerWetText(value) {
 return String(value ?? "").split(/\r?\n/).filter(line => !internalPricing.some(pattern => pattern.test(line))).join("\n").trim();
}

export function customerQuote(q) {
 if ((q.hireType ?? q.hire_type) !== "wet") return q;
 const total = Math.round(Number(q.total) * 100);
 const delivery = (q.items || []).reduce((sum, item) => {
  const amount = Number(item?.amount);
  return /^(travel|delivery|travel\s*\/\s*delivery)$/i.test(String(item?.description || "").trim()) && Number.isFinite(amount)
   ? sum + Math.round(amount * 100) : sum;
 }, 0);
 const travel = Math.min(Math.max(0, delivery), Math.max(0, total));
 const items = [{description:wetHireDescription, quantity:1, amount:(total - travel) / 100}];
 if (travel) items.push({description:"Travel / delivery", quantity:1, amount:travel / 100});
 return {...q, items, description:customerWetText(q.description), location:customerWetText(q.location),
  notes:customerWetText(q.notes), terms:customerWetText(q.terms)};
}

export function invoiceDescription(i, hireType) {
 const savedType = i.description?.trim().match(/^(dry|wet) hire\b/i)?.[1].toLowerCase();
 if (hireType !== "wet" && savedType !== "wet" &&
     (i.pickup && i.returnDue || (hireType ?? savedType) === "dry")) return i.description;
 const description = customerWetText(i.description);
 if (description === "Wet hire - agreed scope of works") return wetHireDescription;
 return description || wetHireDescription;
}

function esc(value) {
 return String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[c]));
}

const aud = value => new Intl.NumberFormat("en-AU", {style:"currency", currency:"AUD"}).format(Number(value) || 0);

export function validBondCents(value) {
 return Number.isSafeInteger(value) && value >= 0 && value <= 100000000;
}

export function quoteBondMarkup(quote) {
 const cents = quote.items?.[0]?.bondDueCents;
 return quote.hireType === "dry" && validBondCents(cents)
  ? `<p><strong>Refundable security bond required:</strong> ${aud(cents / 100)}</p>`
  : "";
}

export function printQuoteDocument(quote) {
 const q = customerQuote(quote);
 const rows = q.items.map(item => `<tr><td>${esc(item.description)}</td><td>${aud(item.amount)}</td></tr>`).join("");
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(q.quoteNumber)}</title>
 <style>body{font:15px Arial;padding:35px;color:#182326}.quote-brand{max-width:220px}h1{color:#078c85}.muted{color:#667}table{width:100%;border-collapse:collapse;margin:25px 0}td{padding:12px;border-bottom:1px solid #ddd}td:last-child{text-align:right;white-space:nowrap}.total{text-align:right;font-size:25px;font-weight:bold}footer{margin-top:40px;color:#667;font-size:12px}@media screen and (max-width:600px){body{margin:0;padding:16px;overflow-wrap:anywhere}td{padding:10px 6px}}</style>
 </head><body><div class="quote-brand">${brandedArtwork(true)}</div><h1>QUOTE ${esc(q.quoteNumber)}</h1>
 <p>Prepared for: <b>${esc(q.customer)}</b><br>Email: ${esc(q.email)}<br>Phone: ${esc(q.phone)}<br>Job date: ${esc(q.jobDate || "To be confirmed")}</p>
 <p>${esc(q.description)}</p><p>${esc(q.location)}</p><table>${rows}</table><div class="total">TOTAL ${aud(q.total)}</div>${quoteBondMarkup(q)}
 <p>${esc(q.notes).replace(/\n/g, "<br>")}</p><p>${esc(q.terms).replace(/\n/g, "<br>")}</p><p class="muted">GST is not charged. KML Mini Loaders · 0413 195 915</p>
 <footer>Thank you for considering KML Mini Loaders.</footer><script>window.onload=()=>window.print()</script></body></html>`;
}
