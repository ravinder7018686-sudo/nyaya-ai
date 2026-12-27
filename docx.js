"use strict";
/* Word (.docx) export without any library: a plain ZIP holding the Word XML. */

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function zip(files) {
  const enc = new TextEncoder();
  const parts = [], central = [];
  let offset = 0;
  const head = (size, fields) => {
    const view = new DataView(new ArrayBuffer(size));
    for (const [at, value, width] of fields) view[width === 2 ? "setUint16" : "setUint32"](at, value, true);
    return new Uint8Array(view.buffer);
  };
  for (const [name, text] of files) {
    const n = enc.encode(name), data = enc.encode(text), crc = crc32(data);
    const local = head(30, [[0, 0x04034b50], [4, 20, 2], [6, 0x800, 2], [12, 33, 2], [14, crc], [18, data.length], [22, data.length], [26, n.length, 2]]);
    parts.push(local, n, data);
    central.push(head(46, [[0, 0x02014b50], [4, 20, 2], [6, 20, 2], [8, 0x800, 2], [14, 33, 2], [16, crc], [20, data.length], [24, data.length], [28, n.length, 2], [42, offset]]), n);
    offset += 30 + n.length + data.length;
  }
  const size = central.reduce((a, b) => a + b.length, 0);
  return new Blob([...parts, ...central, head(22, [[0, 0x06054b50], [8, files.length, 2], [10, files.length, 2], [12, size], [16, offset]])],
    { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
}

const xml = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const wrun = (text, f = {}) => `<w:r>${f.b || f.i || f.u || f.size ? "<w:rPr>" + (f.b ? "<w:b/>" : "") + (f.i ? "<w:i/>" : "") + (f.size ? `<w:sz w:val="${f.size}"/>` : "") + (f.u ? '<w:u w:val="single"/>' : "") + "</w:rPr>" : ""}<w:t xml:space="preserve">${xml(text)}</w:t></w:r>`;

function docxParts(html) {
  const body = new DOMParser().parseFromString(sanitize(html), "text/html").body;
  const notes = [];
  const out = [];
  const para = (runs, o = {}) => `<w:p><w:pPr>${o.style ? `<w:pStyle w:val="${o.style}"/>` : ""}${o.indent ? `<w:ind w:left="${o.indent}" w:hanging="360"/>` : ""}${o.align ? `<w:jc w:val="${o.align}"/>` : ""}</w:pPr>${runs}</w:p>`;
  const inlineRuns = (node, f = {}) => [...node.childNodes].map((c) => {
    if (c.nodeType === 3) return wrun(c.textContent, f);
    const n = c.nodeName;
    if (n === "BR") return "<w:r><w:br/></w:r>";
    if (n === "SUP") {
      notes.push(c.textContent.trim());
      return `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="${notes.length}"/></w:r>`;
    }
    if (n === "UL" || n === "OL") return "";
    return inlineRuns(c, { ...f, b: f.b || n === "B" || n === "STRONG", i: f.i || n === "I" || n === "EM", u: f.u || n === "U" });
  }).join("");
  const align = (node) => ({ center: "center", right: "right", left: "left", justify: "both" })[node.style && node.style.textAlign];
  const walk = (node, depth = 0) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) { if (child.textContent.trim()) out.push(para(wrun(child.textContent))); continue; }
      const n = child.nodeName;
      if (n === "HR") out.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
      else if (n === "H1" || n === "H2" || n === "H3") out.push(para(inlineRuns(child), { style: "Heading" + n[1], align: align(child) }));
      else if (n === "OL" || n === "UL") {
        let i = Number(child.getAttribute("start")) || 1;
        for (const li of child.children) {
          out.push(para(wrun((n === "OL" ? i++ + "." : "•") + " ") + inlineRuns(li), { indent: 720 + depth * 360, align: "both" }));
          for (const sub of li.querySelectorAll(":scope > ul, :scope > ol")) walk({ childNodes: [sub] }, depth + 1);
        }
      } else if (n === "TABLE") {
        const rows = [...child.querySelectorAll("tr")];
        const cols = Math.max(1, ...rows.map((r) => r.children.length));
        const border = ["top", "left", "bottom", "right", "insideH", "insideV"].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="808080"/>`).join("");
        out.push(`<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${border}</w:tblBorders></w:tblPr><w:tblGrid>${`<w:gridCol w:w="${Math.floor(9000 / cols)}"/>`.repeat(cols)}</w:tblGrid>` +
          rows.map((r) => "<w:tr>" + Array.from({ length: cols }, (_, k) => `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr>${para(r.children[k] ? inlineRuns(r.children[k], { b: r.children[k].nodeName === "TH" }) : "")}</w:tc>`).join("") + "</w:tr>").join("") + "</w:tbl>" + para(""));
      } else if (n === "DIV") walk(child, depth);
      else out.push(para(inlineRuns(child), { align: align(child) || (child.querySelector("br") ? "left" : "both") }));
    }
  };
  walk(body);

  const style = (id, name, size, extra) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/>${extra}</w:pPr><w:rPr><w:b/><w:sz w:val="${size}"/></w:rPr></w:style>`;
  const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/";
  const rels = (list) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target]) => `<Relationship Id="${id}" Type="${R}${type}" Target="${target}"/>`).join("")}</Relationships>`;
  const type = (part, kind) => `<Override PartName="/word/${part}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${kind}+xml"/>`;
  return [
    ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${type("document", "document.main")}${type("styles", "styles")}${type("footnotes", "footnotes")}${type("footer1", "footer")}</Types>`],
    ["_rels/.rels", rels([["rId1", "officeDocument", "word/document.xml"]])],
    ["word/_rels/document.xml.rels", rels([["rId1", "styles", "styles.xml"], ["rId2", "footnotes", "footnotes.xml"], ["rId3", "footer", "footer1.xml"]])],
    ["word/styles.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Mangal"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>${style("Heading1", "heading 1", 28, '<w:jc w:val="center"/><w:outlineLvl w:val="0"/>')}${style("Heading2", "heading 2", 26, '<w:outlineLvl w:val="1"/>')}${style("Heading3", "heading 3", 24, '<w:outlineLvl w:val="2"/>')}</w:styles>`],
    ["word/footnotes.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:footnotes ${W}><w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>${notes.map((t, i) => `<w:footnote w:id="${i + 1}"><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r>${wrun(" " + t, { size: 20 })}</w:p></w:footnote>`).join("")}</w:footnotes>`],
    ["word/footer1.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr ${W}><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:fldSimple w:instr="PAGE"><w:r><w:t>1</w:t></w:r></w:fldSimple></w:p></w:ftr>`],
    ["word/document.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${out.join("")}<w:sectPr><w:footerReference w:type="default" r:id="rId3"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`],
  ];
}

function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = el("a", { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
const safeName = (title) => String(title).replace(/[^\p{L}\p{M}\p{N} ._-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "NyayaAI document";
const downloadDocx = (title, html) => saveBlob(zip(docxParts(html)), safeName(title) + ".docx");
