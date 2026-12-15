// Minimal PDF 1.4 writer (no dependency): vector text/lines/rectangles in Helvetica, plus JPEG image pages.
// Used for the formal WIP statement, the management annexure tables and rasterised executive pages.
// Characters outside WinAnsi are transliterated (₹ -> "INR", dashes -> "-"); nothing is dropped silently except undrawable symbols -> "?".

const W = { " ": 278, "!": 278, '"': 355, "#": 556, $: 556, "%": 889, "&": 667, "'": 191, "(": 333, ")": 333, "*": 389, "+": 584, ",": 278, "-": 333, ".": 278, "/": 278, ":": 278, ";": 278, "<": 584, "=": 584, ">": 584, "?": 556, "@": 1015, A: 667, B: 667, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 500, K: 667, L: 556, M: 833, N: 722, O: 778, P: 667, Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611, "[": 278, "\\": 278, "]": 278, "^": 469, _: 556, "`": 333, a: 556, b: 556, c: 500, d: 556, e: 556, f: 278, g: 556, h: 556, i: 222, j: 222, k: 500, l: 222, m: 833, n: 556, o: 556, p: 556, q: 556, r: 333, s: 500, t: 278, u: 556, v: 500, w: 722, x: 500, y: 500, z: 500, "{": 334, "|": 260, "}": 334, "~": 584 };
W["\u00b7"] = 278;
for (let d = 0; d <= 9; d++) W[String(d)] = 556;

export function winAnsi(s) {
  return String(s ?? "").replace(/₹/g, "INR ").replace(/[−–—‑]/g, "-").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/…/g, "...").replace(/[×]/g, "x").replace(/[▲]/g, "^").replace(/[▼]/g, "v")
    .replace(/[^\x20-\x7e\xa0-\xff]/g, "?");
}
export function textWidth(s, size, bold = false) {
  let w = 0;
  for (const ch of winAnsi(s)) w += (W[ch] ?? 556) * (bold ? 1.04 : 1);
  return (w / 1000) * size;
}
export function fitText(s, size, maxW, bold = false) {
  const t = winAnsi(s);
  if (textWidth(t, size, bold) <= maxW) return t;
  let out = t;
  while (out.length > 1 && textWidth(out + "...", size, bold) > maxW) out = out.slice(0, -1);
  return out + "...";
}
const esc = (s) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
const hex = (c) => { const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c || "#000000") || [0, "00", "00", "00"]; return [1, 2, 3].map((i) => (parseInt(m[i], 16) / 255).toFixed(3)).join(" "); };
const f2 = (n) => (Math.round(n * 100) / 100).toString();

export class PdfDoc {
  constructor(meta = {}) { this.pages = []; this.images = []; this.meta = meta; }
  addPage(w = 595.28, h = 841.89) {
    const p = { w, h, ops: [], imgs: [] };
    const api = {
      w, h,
      text: (x, y, str, { size = 9, bold = false, color = "#000000", align = "left", maxW } = {}) => {
        let t = maxW ? fitText(str, size, maxW, bold) : winAnsi(str);
        const tw = textWidth(t, size, bold);
        const xx = align === "right" ? x - tw : align === "center" ? x - tw / 2 : x;
        p.ops.push(`BT /${bold ? "F2" : "F1"} ${size} Tf ${hex(color)} rg ${f2(xx)} ${f2(h - y)} Td (${esc(t)}) Tj ET`);
      },
      rect: (x, y, rw, rh, { fill, stroke, lw = 0.5 } = {}) => {
        let o = "";
        if (fill) o += `${hex(fill)} rg `; if (stroke) o += `${hex(stroke)} RG ${lw} w `;
        p.ops.push(`${o}${f2(x)} ${f2(h - y - rh)} ${f2(rw)} ${f2(rh)} re ${fill && stroke ? "B" : fill ? "f" : "S"}`);
      },
      line: (x1, y1, x2, y2, { color = "#000000", lw = 0.5 } = {}) => p.ops.push(`${hex(color)} RG ${lw} w ${f2(x1)} ${f2(h - y1)} m ${f2(x2)} ${f2(h - y2)} l S`),
      image: (jpeg, iw, ih, x, y, dw, dh) => { this.images.push({ data: jpeg, w: iw, h: ih }); const idx = this.images.length; p.imgs.push(idx); p.ops.push(`q ${f2(dw)} 0 0 ${f2(dh)} ${f2(x)} ${f2(h - y - dh)} cm /Im${idx} Do Q`); },
    };
    this.pages.push(p);
    return api;
  }
  toBytes() {
    const enc = { encode: (str) => { const u = new Uint8Array(str.length); for (let i = 0; i < str.length; i++) u[i] = str.charCodeAt(i) & 0xff; return u; } }; // single-byte (WinAnsi); text is already restricted to U+0020–U+00FF
    const chunks = []; const offsets = []; let len = 0;
    const push = (b) => { const u = typeof b === "string" ? enc.encode(b) : b; chunks.push(u); len += u.length; };
    const obj = (n, body) => { offsets[n] = len; push(`${n} 0 obj\n`); push(body); push("\nendobj\n"); };
    const nPages = this.pages.length;
    // object numbering: 1 catalog, 2 pages, 3 F1, 4 F2, 5 info, then pages (content,page) pairs, then images
    push("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n");
    const imgBase = 6 + nPages * 2;
    obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
    obj(2, `<< /Type /Pages /Count ${nPages} /Kids [${this.pages.map((_, i) => `${7 + i * 2} 0 R`).join(" ")}] >>`);
    obj(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    obj(4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    const d = new Date(); const ds = `D:${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}${String(d.getUTCHours()).padStart(2, "0")}${String(d.getUTCMinutes()).padStart(2, "0")}${String(d.getUTCSeconds()).padStart(2, "0")}Z`;
    obj(5, `<< /Title (${esc(winAnsi(this.meta.title || ""))}) /Author (SASV Production) /Subject (${esc(winAnsi(this.meta.subject || ""))}) /Creator (SASV Periodic Reporting) /CreationDate (${ds}) >>`);
    this.pages.forEach((p, i) => {
      const c = 6 + i * 2, pg = 7 + i * 2;
      const content = enc.encode(p.ops.join("\n"));
      offsets[c] = len; push(`${c} 0 obj\n<< /Length ${content.length} >>\nstream\n`); push(content); push("\nendstream\nendobj\n");
      const xo = p.imgs.length ? ` /XObject << ${p.imgs.map((n) => `/Im${n} ${imgBase + n - 1 + nPages * 0} 0 R`).join(" ")} >>` : "";
      obj(pg, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f2(p.w)} ${f2(p.h)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xo} >> /Contents ${c} 0 R >>`);
    });
    this.images.forEach((im, i) => {
      const n = imgBase + i;
      offsets[n] = len; push(`${n} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.data.length} >>\nstream\n`); push(im.data); push("\nendstream\nendobj\n");
    });
    const total = imgBase + this.images.length;
    const xref = len;
    push(`xref\n0 ${total}\n0000000000 65535 f \n`);
    for (let n = 1; n < total; n++) push(`${String(offsets[n]).padStart(10, "0")} 00000 n \n`);
    push(`trailer\n<< /Size ${total} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    const out = new Uint8Array(len); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
    return out;
  }
  toBlob() { return new Blob([this.toBytes()], { type: "application/pdf" }); }
}
