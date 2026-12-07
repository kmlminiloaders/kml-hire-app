export const quoteBrand="<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 300 150\" role=\"img\" aria-label=\"Kendenup Mini Loaders\"><path d=\"M8 76 L83 14 L111 38 L150 3 L185 36 L203 22 L292 76\" fill=\"#101719\" stroke=\"#19b7b0\" stroke-width=\"5\"/><path d=\"M60 40 L83 20 L99 37 L83 31 Z M120 35 L150 9 L177 36 L151 25 Z M185 42 L203 28 L224 46 L203 38 Z\" fill=\"white\"/><text x=\"150\" y=\"91\" text-anchor=\"middle\" font-family=\"Georgia,serif\" font-weight=\"bold\" font-size=\"76\" fill=\"#101719\" stroke=\"white\" stroke-width=\"1\">KML</text><text x=\"150\" y=\"118\" text-anchor=\"middle\" font-family=\"Arial,sans-serif\" font-weight=\"bold\" font-size=\"23\" fill=\"#101719\">KENDENUP</text><text x=\"150\" y=\"140\" text-anchor=\"middle\" font-family=\"Arial,sans-serif\" font-weight=\"bold\" font-size=\"19\" fill=\"#087c79\">MINI LOADERS</text></svg>";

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
 if (savedType !== "wet" && (i.pickup && i.returnDue || (hireType ?? savedType) === "dry")) return i.description;
 const description = customerWetText(i.description);
 if (description === "Wet hire - agreed scope of works") return wetHireDescription;
 return description || wetHireDescription;
}

function esc(value) {
 return String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[c]));
}

const aud = value => new Intl.NumberFormat("en-AU", {style:"currency", currency:"AUD"}).format(Number(value) || 0);

export function printQuoteDocument(quote) {
 const q = customerQuote(quote);
 const rows = q.items.map(item => `<tr><td>${esc(item.description)}</td><td>${aud(item.amount)}</td></tr>`).join("");
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(q.quoteNumber)}</title>
 <style>body{font:15px Arial;padding:35px;color:#182326}.quote-brand{max-width:220px}h1{color:#078c85}.muted{color:#667}table{width:100%;border-collapse:collapse;margin:25px 0}td{padding:12px;border-bottom:1px solid #ddd}.total{text-align:right;font-size:25px;font-weight:bold}footer{margin-top:40px;color:#667;font-size:12px}@media screen and (max-width:600px){body{margin:0;padding:16px;overflow-wrap:anywhere}td{padding:10px 6px}}</style>
 </head><body><div class="quote-brand">${quoteBrand}</div><h1>QUOTE ${esc(q.quoteNumber)}</h1>
 <p>Prepared for: <b>${esc(q.customer)}</b><br>Email: ${esc(q.email)}<br>Phone: ${esc(q.phone)}<br>Job date: ${esc(q.jobDate || "To be confirmed")}</p>
 <p>${esc(q.description)}</p><p>${esc(q.location)}</p><table>${rows}</table><div class="total">TOTAL ${aud(q.total)}</div>
 <p>${esc(q.notes).replace(/\n/g, "<br>")}</p><p>${esc(q.terms).replace(/\n/g, "<br>")}</p><p class="muted">GST is not charged. KML Mini Loaders · 0413 195 915</p>
 <footer>Thank you for considering KML Mini Loaders.</footer><script>window.onload=()=>window.print()</script></body></html>`;
}
