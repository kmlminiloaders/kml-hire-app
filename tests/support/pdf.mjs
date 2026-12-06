import { decodePDFRawStream, PDFDocument, PDFRawStream } from "pdf-lib";

export async function pdfText(base64) {
 const document = await PDFDocument.load(Buffer.from(base64, "base64"));
 const strings = [];
 for (const page of document.getPages()) {
  const contents = page.node.Contents();
  for (let i = 0; i < contents.size(); i++) {
   const stream = document.context.lookup(contents.get(i), PDFRawStream);
   const operators = Buffer.from(decodePDFRawStream(stream).decode()).toString("ascii");
   for (const match of operators.matchAll(/<([0-9A-F]+)> Tj/g)) strings.push(Buffer.from(match[1], "hex").toString("latin1"));
  }
 }
 return strings.join("\n");
}
