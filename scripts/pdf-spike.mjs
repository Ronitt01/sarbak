// Spike: does PDFKit shape Hindi and Telugu correctly? Writes tmp/pdf-spike.pdf; check it by eye.
import PDFDocument from "pdfkit";
import fs from "node:fs";

const font = (f) => `fonts/${f}-Regular.ttf`;
fs.mkdirSync("tmp", { recursive: true });
const doc = new PDFDocument({ font: font("NotoSans"), size: "A4", margin: 50 });
doc.pipe(fs.createWriteStream("tmp/pdf-spike.pdf"));

const lines = [
  ["NotoSans", "English: My ID was blocked without notice."],
  ["NotoSansDevanagari", "मेरी आईडी बिना नोटिस के ब्लॉक कर दी गई।"],
  ["NotoSansDevanagari", "कठिन: क्षत्रिय, प्रश्न, धर्म, कि, द्वारा, श्री, हृदय"],
  ["NotoSansTelugu", "నా ఐడీ నోటీసు లేకుండా బ్లాక్ చేశారు."],
  ["NotoSansTelugu", "కఠిన: స్త్రీ, క్ష్మ, ప్రశ్న, ధర్మం, కొండాపూర్, సెక్యూరిటీ"],
];
for (const [f, t] of lines) doc.font(font(f)).fontSize(34).text(t).moveDown(0.6);
doc.end();
console.log("wrote tmp/pdf-spike.pdf");
