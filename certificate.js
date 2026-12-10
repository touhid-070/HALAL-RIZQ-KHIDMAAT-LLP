// Automatic certificate generation.
// Uses YOUR designed template (assets/certificate-template.pdf) as the background and fills in:
// Ref No, Date, company details, scope, validity, a fresh QR code, the authority signature and the Halal seal.
const { PDFDocument, StandardFonts, rgb, degrees } = require("pdf-lib");
const QRCode = require("qrcode");
const fs = require("fs/promises");
const path = require("path");

const BASE_URL = () => (process.env.BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const verifyUrl = (certNo) => `${BASE_URL()}/verify/${certNo}`;
const qrPng = (certNo, width = 300) => QRCode.toBuffer(verifyUrl(certNo), { margin: 1, width });

// Standard PDF fonts only support Latin characters
const clean = (t) => String(t || "").replace(/[^\x20-\x7E\u00A0-\u00FF]/g, "");
const dmy = (d) => { const x = new Date(d); return `${String(x.getDate()).padStart(2, "0")}/${String(x.getMonth() + 1).padStart(2, "0")}/${x.getFullYear()}`; };

function wrap(text, font, size, maxW) {
  const lines = []; let line = "";
  for (const w of clean(text).split(/\s+/).filter(Boolean)) {
    const t = line ? line + " " + w : w;
    if (font.widthOfTextAtSize(t, size) > maxW && line) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}

// ---- Positions measured from the template (PDF points, page 841.89 x 595.28) ----
const PAGE_H = 595.276;
const VALUE_X = 222;                 // where the values start (right after the printed labels)
const VALUE_MAX_W = 385;             // keeps text clear of the QR box
const ROW_TOP = [299.7, 328.5, 357.3, 386.1, 414.9, 443.7]; // label tops: Name, Regd, Plant, Scope, Reg No, Validity
const baseline = (top) => PAGE_H - (top + 12.7);
const QR_BOX = { x: 621, y: 170, size: 156 };   // the QR frame printed in the template
const SEAL = { x: 658, y: 86, size: 80 };       // above "Seal of Issuing Authority"
const SIGN = { x: 92, y: 84, h: 48 };           // authority signature, above "Signature of Issuing Authority"

async function buildCertificatePdf(c) {
  const pdf = await PDFDocument.load(await fs.readFile(path.join(__dirname, "assets/certificate-template.pdf")));
  const page = pdf.getPage(0);
  const bold = await pdf.embedFont(StandardFonts.TimesRomanBold);
  const sans = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.06, 0.1, 0.08);

  // Text next to a label: one line at full size if it fits, otherwise up to two smaller lines
  const value = (rowIndex, text, size = 13.5) => {
    const base = baseline(ROW_TOP[rowIndex]);
    const t = clean(text);
    if (bold.widthOfTextAtSize(t, size) <= VALUE_MAX_W) {
      page.drawText(t, { x: VALUE_X, y: base, size, font: bold, color: ink });
      return;
    }
    const small = 11.5;
    let lines = wrap(t, bold, small, VALUE_MAX_W);
    if (lines.length > 2) { lines = lines.slice(0, 2); lines[1] = lines[1].replace(/.{0,3}$/, "..."); }
    lines.forEach((l, i) => page.drawText(l, { x: VALUE_X, y: base + 5 - i * 12, size: small, font: bold, color: ink }));
  };

  const regdAddress = `${c.address}, ${c.city}, ${c.state} - ${c.pincode}`;

  // ---- Fill the template fields (change this mapping if you want different data) ----
  page.drawText(clean(`Sr. No. ${c.sr_no}`), { x: 125, y: baseline(166.97), size: 14, font: bold, color: ink }); // Ref No
  page.drawText(dmy(c.issue_date), { x: 712, y: baseline(166.97), size: 13, font: bold, color: ink });          // Date

  let nameSize = 16;
  while (bold.widthOfTextAtSize(clean(c.business_name), nameSize) > VALUE_MAX_W && nameSize > 10) nameSize -= 0.5;
  page.drawText(clean(c.business_name), { x: VALUE_X, y: baseline(ROW_TOP[0]), size: nameSize, font: bold, color: ink }); // Name of Company
  value(1, regdAddress);                                       // Regd Address
  value(2, c.plant_address || regdAddress);                    // Plant Address (same as Regd if not given)
  value(3, `${c.scheme} - ${c.products}`);                     // Scope
  page.drawText(clean(c.cert_no), { x: VALUE_X, y: baseline(ROW_TOP[4]), size: 14, font: bold, color: ink }); // Registration No.
  page.drawText(clean(`${dmy(c.issue_date)} to ${dmy(c.expiry_date)}`), { x: VALUE_X, y: baseline(ROW_TOP[5]), size: 14, font: bold, color: ink }); // Date of Validity

  // ---- Replace the sample QR in the template with this certificate's own QR ----
  page.drawRectangle({ x: QR_BOX.x - 4, y: QR_BOX.y - 4, width: QR_BOX.size + 8, height: QR_BOX.size + 8, color: rgb(1, 1, 1) });
  page.drawRectangle({ x: QR_BOX.x, y: QR_BOX.y, width: QR_BOX.size, height: QR_BOX.size, borderColor: rgb(0, 0, 0), borderWidth: 0.8, color: rgb(1, 1, 1) });
  const qr = await pdf.embedPng(await qrPng(c.cert_no, 480));
  page.drawImage(qr, { x: QR_BOX.x + 6, y: QR_BOX.y + 6, width: QR_BOX.size - 12, height: QR_BOX.size - 12 });

  // ---- Halal seal above "Seal of Issuing Authority" ----
  const seal = await pdf.embedJpg(await fs.readFile(path.join(__dirname, "public/images/stamp.jpeg")));
  page.drawImage(seal, { x: SEAL.x, y: SEAL.y, width: SEAL.size, height: SEAL.size });

  // ---- Authority signature (assets/signature.png, transparent background) ----
  const sig = await pdf.embedPng(await fs.readFile(path.join(__dirname, "assets/signature.png")));
  page.drawImage(sig, { x: SIGN.x, y: SIGN.y, width: (sig.width / sig.height) * SIGN.h, height: SIGN.h });

  if (c.status === "revoked")
    page.drawText("REVOKED", { x: 190, y: 170, size: 110, font: sans, color: rgb(0.8, 0.1, 0.1), opacity: 0.28, rotate: degrees(25) });

  return pdf.save();
}

module.exports = { buildCertificatePdf, qrPng, verifyUrl };
