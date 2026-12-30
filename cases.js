"use strict";
/* Citation checker: real Supreme Court records, the judgment PDF, and checking of cited cases. */

const PDF_ROOT = "https://indian-supreme-court-judgments.s3.amazonaws.com/data/pdf/";
const PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.530/legacy/build/";
const CREDIT = "Supreme Court record from eCourts, through the open dataset “Indian Supreme Court Judgments” (Dattam Labs), licence CC BY 4.0.";
const pdfUrl = (j) => `${PDF_ROOT}year=${j.year}/english/${j.path}_EN.pdf`;

const STOP_WORDS = new Set(["v", "vs", "versus", "and", "the", "of", "ors", "anr", "others", "another", "etc", "in", "re"]);
const nameWords = (s) => String(s).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !STOP_WORDS.has(w));
const normCite = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

/* judgments.json rows: [year, path, title, decision date, S.C.R. citation, neutral citation] */
let judgmentIndex = [];
let indexPromise = null;
function loadIndex() {
  if (!indexPromise) {
    indexPromise = fetch("judgments.json")
      .then((r) => { if (!r.ok) throw new Error(); return r.json(); })
      .then((d) => {
        judgmentIndex = d.items.map(([year, path, title, date, citation, neutral]) => {
          const words = nameWords(title);
          return { year, path, title, date, citation: citation || "", neutral: neutral || "", words, set: new Set(words) };
        });
        return judgmentIndex;
      })
      .catch(() => { indexPromise = null; judgmentIndex = []; return judgmentIndex; });
  }
  return indexPromise;
}

const hasWord = (j, w) => j.set.has(w) || (w.length >= 5 && j.words.some((x) => x.startsWith(w)));
const sameCite = (j, c) => c && (normCite(j.citation) === c || normCite(j.neutral) === c);

/* Edit distance, used only when an exact search finds nothing (so "shabano" can find "Shah Bano"). */
function lev(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let k = 1; k <= b.length; k++) cur[k] = Math.min(prev[k] + 1, cur[k - 1] + 1, prev[k - 1] + (a[i - 1] === b[k - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
function fuzzyHas(j, w) {
  if (hasWord(j, w)) return true;
  if (w.length < 5) return false;
  const tol = w.length >= 9 ? 2 : 1;
  const ws = j.words;
  for (let i = 0; i < ws.length; i++) {
    if (Math.abs(ws[i].length - w.length) <= tol && lev(ws[i], w) <= tol) return true;
    // two words written as one, e.g. "shabano" for "Shah Bano"
    if (i + 1 < ws.length) {
      const joined = ws[i] + ws[i + 1];
      if (Math.abs(joined.length - w.length) <= tol && lev(joined, w) <= tol) return true;
    }
  }
  return false;
}

function searchIndex(query, year, fuzzy = false) {
  const pool = year ? judgmentIndex.filter((j) => String(j.date).endsWith(year) || String(j.year) === year) : judgmentIndex;
  const cite = normCite(query);
  if (/\d/.test(query) && /scr|insc/.test(cite)) return { exact: true, results: pool.filter((j) => sameCite(j, cite)).slice(0, 30) };
  const words = nameWords(query);
  if (!words.length) return { exact: false, results: [] };
  const scored = [];
  const has = fuzzy ? fuzzyHas : hasWord;
  for (const j of pool) {
    const hits = words.filter((w) => has(j, w)).length;
    if (hits / words.length >= 0.75) scored.push([hits === words.length ? 1 : 0, hits * 10 - j.words.length * 0.1, j]);
  }
  scored.sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2].year - a[2].year);
  const full = scored.filter((x) => x[0]);
  return { exact: full.length > 0, results: (full.length ? full : scored).slice(0, 30).map((x) => x[2]) };
}

/* Check one case named by the AI. A match shows the case exists; it says nothing about what was held. */
function verifyCase({ name, court, year, citation }) {
  const words = nameWords(name);
  const cite = /scr|insc/.test(normCite(citation)) ? normCite(citation) : "";
  const share = (j) => (words.length ? words.filter((w) => hasWord(j, w)).length / words.length : 0);
  if (cite) {
    const hit = judgmentIndex.find((j) => sameCite(j, cite) && share(j) >= 0.6);
    if (hit) return { status: "VERIFIED", note: "Name and citation match the Supreme Court record.", match: hit };
  }
  const y = Number(year) || 0;
  if (words.length >= 2 && y) {
    const hit = judgmentIndex.find((j) => share(j) === 1 && Math.abs(Number(String(j.date).slice(-4) || j.year) - y) <= 1);
    if (hit) return { status: "PARTIALLY VERIFIED", note: cite ? "Name and year match, but the citation given does not." : "Name and year match the record; the citation is not confirmed.", match: hit };
  }
  if (!judgmentIndex.length) return { status: "UNVERIFIED", note: "The judgment list is not available, so this was not checked." };
  if (/supreme|^sc$/i.test(court || "")) return { status: "SOURCE NOT FOUND", note: "No matching Supreme Court record was found. Do not cite it unless you locate the judgment." };
  return { status: "UNVERIFIED", note: "Only Supreme Court judgments can be checked automatically." };
}

const badge = (status) => el("span", { class: "badge" + (status === "VERIFIED" ? " found" : status === "PARTIALLY VERIFIED" ? "" : " none") }, status);

/* "CASE: name | court | year | citation" lines are removed from the text and collected. */
function takeCases(text, into) {
  return String(text).split("\n").filter((line) => {
    const m = line.match(/^[\s>*-]*\**\s*CASE\s*:\**\s*(.+)$/i);
    if (!m) return true;
    const [name, court = "", year = "", citation = ""] = m[1].replace(/\*/g, "").split("|").map((x) => x.trim().replace(/^-$/, ""));
    const key = nameWords(name).join(" ");
    if (key && !into.has(key)) into.set(key, { name, court, year, citation });
    return false;
  }).join("\n").trim();
}

function checkedList(cases) {
  const rows = [...cases.values()].map((c) => ({ ...c, ...verifyCase(c) }));
  return {
    rows,
    node: rows.length ? el("div", {}, el("h2", {}, "Cases named: check status"),
      el("p", { class: "hint" }, "A match shows that the case exists in the record. It does not confirm what the answer says the court held: read the judgment before citing it."),
      el("ul", { class: "list" }, ...rows.map((r) => el("li", {},
        el("div", { class: "grow" }, badge(r.status), el("div", {}, el("strong", {}, r.name)),
          el("small", {}, [r.court, r.year, r.match ? r.match.citation : r.citation].filter(Boolean).join(" · ")),
          el("small", {}, r.note)),
        el("button", { class: "btn light", type: "button", onclick: () => (r.match ? openJudgment(r.match) : searchFor(r.name, r.year)) }, r.match ? "Read judgment" : "Search"))))) : null,
    markdown: rows.length ? "## Cases named: check status\n\n" + rows.map((r) => `- ${r.status}: ${r.name}${r.year ? " (" + r.year + ")" : ""}${r.match && r.match.citation ? ", " + r.match.citation : ""} - ${r.note}`).join("\n") : "",
  };
}

function searchFor(name, year) {
  $("cQuery").value = name;
  $("cYear").value = /^\d{4}$/.test(year || "") ? year : "";
  go("citations");
  $("citeForm").requestSubmit();
}

/* ---------- search results ---------- */
let compare = [];
function judgmentItem(j) {
  return el("li", {},
    el("div", { class: "grow" }, el("span", { class: "badge found" }, "SUPREME COURT RECORD"), el("div", {}, el("strong", {}, j.title)),
      el("small", {}, [j.citation, j.neutral, j.date ? "Decided " + j.date : ""].filter(Boolean).join(" · "))),
    el("button", { class: "btn", type: "button", onclick: () => openJudgment(j) }, "Read judgment"),
    el("button", { class: "btn light", type: "button", onclick: () => addCompare(j) }, "Compare"));
}

function addCompare(j) {
  compare = [...compare.filter((x) => x.path !== j.path), j].slice(-2);
  const box = $("compareOut");
  box.replaceChildren(el("div", { class: "panel" },
    el("h2", {}, "Compare judgments"),
    el("p", { class: "hint" }, compare.length < 2 ? "Choose one more judgment with its Compare button." : "Two judgments selected."),
    el("div", { class: "cols compare" }, ...compare.map((x) => {
      const out = el("div");
      return el("div", {}, el("h3", {}, x.title), el("p", { class: "hint" }, [x.citation, x.date].filter(Boolean).join(" · ")),
        el("div", { class: "row" },
          el("button", { class: "btn light", type: "button", onclick: () => openJudgment(x) }, "Read"),
          el("button", { class: "btn light", type: "button", onclick: (e) => briefJudgment(x, out, e.target) }, "Summary")),
        out);
    })),
    el("div", { class: "row" }, el("button", { class: "btn light", type: "button", onclick: () => { compare = []; box.replaceChildren(); } }, "Clear"))));
  box.scrollIntoView({ block: "nearest" });
}

async function briefJudgment(j, out, button) {
  await busy(button, out, async () => {
    const data = await api("/api/judgment/brief", { year: j.year, path: j.path, language: $("language").value });
    showAnswer(out, "Case note - " + j.title, data.answer, "AI SUMMARY OF THIS JUDGMENT · CHECK IT AGAINST THE PDF");
    if (data.truncated) out.prepend(el("p", { class: "banner" }, "The summary reached the length limit."));
  });
}

/* ---------- reader ---------- */
let openCase = null; // text judgments from the High Court database
let openRecord = null;
let pdfRun = 0;

function resetReader(title, source) {
  pdfRun++;
  openCase = null;
  openRecord = null;
  $("readerTitle").textContent = title;
  $("readerSource").textContent = source;
  $("readerText").textContent = "";
  $("readerPages").replaceChildren();
  $("summaryOut").replaceChildren();
  $("caseStatus").textContent = "";
  $("reader").hidden = false;
}

async function openJudgment(j) {
  if (location.hash !== "#citations") go("citations");
  resetReader(j.title, [j.citation, j.neutral, j.date ? "Decided " + j.date : ""].filter(Boolean).join(" · "));
  openRecord = j;
  const run = pdfRun;
  $("pdfLink").href = pdfUrl(j);
  $("pdfLink").hidden = false;
  $("caseSave").hidden = true;
  $("casePrint").hidden = true;
  const pages = $("readerPages");
  pages.replaceChildren(skeleton("Opening the judgment…"), el("p", { class: "hint" }, CREDIT));
  setTimeout(() => $("reader").scrollIntoView(), 0);
  try {
    const lib = await import(PDFJS + "pdf.min.mjs");
    lib.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.mjs";
    const res = await fetch(`${API_BASE}/api/judgment/pdf?year=${j.year}&path=${encodeURIComponent(j.path)}`);
    if (!res.ok) throw new Error(res.status === 404 ? "The PDF for this record was not found." : "The PDF could not be fetched.");
    const doc = await lib.getDocument({ data: await res.arrayBuffer() }).promise;
    if (run !== pdfRun) return;
    const more = el("button", { class: "btn light", type: "button" }, "Show more pages");
    let next = 1;
    pages.replaceChildren(el("p", { class: "hint" }, `${doc.numPages} page${doc.numPages === 1 ? "" : "s"}. ${CREDIT}`), more);
    const show = async () => {
      more.disabled = true;
      for (let n = 0; n < 5 && next <= doc.numPages; n++, next++) {
        const page = await doc.getPage(next);
        if (run !== pdfRun) return;
        const width = Math.min(pages.clientWidth || 340, 800);
        const view = page.getViewport({ scale: (width / page.getViewport({ scale: 1 }).width) * Math.min(window.devicePixelRatio || 1, 2) });
        const canvas = el("canvas", { class: "pdf-page", role: "img", "aria-label": "Judgment page " + next });
        canvas.width = view.width;
        canvas.height = view.height;
        pages.insertBefore(canvas, more);
        await page.render({ canvas, canvasContext: canvas.getContext("2d"), viewport: view }).promise;
      }
      more.disabled = false;
      more.hidden = next > doc.numPages;
    };
    more.addEventListener("click", show);
    await show();
  } catch (e) {
    if (run !== pdfRun) return;
    pages.replaceChildren(el("p", { class: "panel error" }, "The judgment could not be shown inside the app. Use “Open PDF” above."), el("p", { class: "hint" }, CREDIT));
  }
}

function showCase(title, text, source) {
  resetReader(title, "Source: " + source);
  openCase = { title, text, source };
  $("readerText").textContent = text;
  $("pdfLink").hidden = true;
  $("caseSave").hidden = false;
  $("casePrint").hidden = false;
  $("reader").scrollIntoView();
}
const caseHtml = () => "<h1>" + esc(openCase.title) + "</h1><p><i>Source: " + esc(openCase.source) + "</i></p>" + openCase.text.split(/\n{2,}/).map((p) => "<p>" + esc(p).replace(/\n/g, "<br>") + "</p>").join("");

async function summariseCase() {
  if (openRecord) return briefJudgment(openRecord, $("summaryOut"), $("caseSummary"));
  const current = openCase;
  if (!current) return;
  let text = current.text;
  const long = text.length > PROMPT_MAX;
  if (long) text = text.slice(0, 18000) + "\n\n[... middle portion left out ...]\n\n" + text.slice(-11000);
  const prompt = `Summarise this judgment for an Indian advocate using ONLY the text below. Do not add anything from memory. Headings: Court and parties; Facts; Issues; Arguments; Held; Ratio decidendi; Sections and cases referred to in this text; How it may be used. If something is not in the text, write "Not found in the supplied text".\n\n${text}`;
  await busy($("caseSummary"), $("summaryOut"), async () => {
    const answer = await askAI("Case Summary", prompt, "", $("language").value, { quality: "high" });
    if (current !== openCase) return;
    showAnswer($("summaryOut"), "Case summary - " + current.title, answer);
    if (long) $("summaryOut").prepend(el("p", { class: "banner" }, "The judgment is long, so the middle part was not sent. Read the full text before relying on this."));
  });
}

/* ---------- search ---------- */
const STATUS_CLASS = (s) => (s.startsWith("FOUND") ? "badge found" : s.startsWith("NOT") ? "badge none" : "badge");

function caseItem(r) {
  const open = el("button", { class: "btn", type: "button" }, "Open in app");
  open.addEventListener("click", () => fetchCase(r, open));
  return el("li", {},
    el("div", { class: "grow" },
      el("span", { class: STATUS_CLASS(r.status) }, r.status),
      el("div", {}, el("strong", {}, r.title)),
      el("small", {}, [r.court, r.date, r.citation].filter(Boolean).join(" · ")),
      el("div", {}, r.snippet || "")),
    open, extLink(r.url, "Source"));
}

async function fetchCase(r, button) {
  button.disabled = true;
  button.textContent = "Opening…";
  try {
    const data = await api("/api/case", { id: r.id });
    if (location.hash !== "#citations") go("citations");
    showCase(r.title, data.text + (data.truncated ? "\n\n[Text cut here. Open the source for the rest.]" : ""), `Indian Kanoon (secondary source). Powered by IKanoon. ${r.url}`);
  } catch (e) {
    $("caseStatus").textContent = e.message;
  } finally {
    button.disabled = false;
    button.textContent = "Open in app";
  }
}

const VERIFY_LINKS = [
  ["Supreme Court Reports", "https://digiscr.sci.gov.in/"],
  ["High Court judgments (eCourts)", "https://judgments.ecourts.gov.in/"],
  ["H.P. High Court", "https://highcourt.hp.gov.in/"],
  ["District court orders", "https://districts.ecourts.gov.in/"],
];
const verifyPanel = () => el("details", { class: "panel" }, el("summary", {}, "Look on official court websites"),
  el("div", { class: "row" }, ...VERIFY_LINKS.map(([name, url]) => el("a", { class: "btn light", href: url, target: "_blank", rel: "noopener" }, name))));

async function explainCase(query, out, button) {
  const year = $("cYear").value.trim();
  const prompt = `An Indian advocate wants to understand this case: "${query}".${year ? " Year: " + year + "." : ""}
No court record was retrieved for it. Identify it only if you are confident. Use these headings: Case identified; Facts; Issues; Held; Ratio decidendi; Provisions involved; What to verify.
If you cannot identify it with confidence, say so plainly and do not describe an invented case. Never invent quotations, citations or paragraph numbers.`;
  await busy(button, out, async () => {
    const answer = await askAI("Citation Checker", prompt, "", $("language").value, { quality: "high" });
    showAnswer(out, query, answer, "AI ANSWER FROM MEMORY — NOT VERIFIED");
  });
}

async function findCase(event) {
  event.preventDefault();
  const query = $("cQuery").value.trim();
  const year = $("cYear").value.trim();
  const out = $("citeOut");
  const button = $("citeForm").querySelector("button");
  if (button.disabled) return;
  if (!query) return out.replaceChildren(el("p", { class: "panel error" }, "Type a case name or citation."));
  $("reader").hidden = true;
  $("caseStatus").textContent = "";
  button.disabled = true;
  out.replaceChildren(skeleton("Searching the judgment record…"));
  try {
    await loadIndex();
    const parts = [];
    const scr = query.match(/^\W*((?:19|20)\d{2})\W+(?:supp\W+)?\(?(\d{1,2})\)?\W*s\W?c\W?r\W*(\d{1,4})\W*$/i);
    let found = 0;
    if (judgmentIndex.length) {
      let { exact, results } = searchIndex(query, year);
      if (!results.length) ({ exact, results } = searchIndex(query, year, true));
      found = results.length;
      parts.push(el("div", { class: "panel" }, el("h2", {}, found ? `${found}${found === 30 ? "+" : ""} Supreme Court record(s)` : "Not found in the Supreme Court record"),
        found && !exact ? el("p", { class: "banner" }, "No record has all those words. These are near matches.") : null,
        found ? el("ul", { class: "list" }, ...results.map(judgmentItem))
          : el("p", { class: "hint" }, "Try fewer words, the first party's name, or remove the year. SCC and AIR are private reporters' citations and are not in this record. High Court and lower court cases are not in it either."),
        el("p", { class: "hint" }, CREDIT)));
    } else if (scr) {
      try {
        const data = await api("/api/judgment/lookup", { year: +scr[1], volume: +scr[2], page: +scr[3] });
        const results = data.results.map((r) => ({ ...r, title: query.toUpperCase(), citation: "", neutral: "", date: "" }));
        found = results.length;
        parts.push(el("div", { class: "panel" }, el("h2", {}, found ? "Judgment found by citation" : "No judgment at that S.C.R. citation"),
          el("ul", { class: "list" }, ...results.map(judgmentItem)), el("p", { class: "hint" }, CREDIT)));
      } catch (e) {
        parts.push(el("p", { class: "panel error" }, e.message));
      }
    } else {
      parts.push(el("p", { class: "banner" }, "The searchable list of judgments is not available right now, so names cannot be searched. An S.C.R. citation such as [2025] 5 SCR 275 can still be opened."));
    }
    if (features.judgmentSearch) {
      try {
        const data = await api("/api/citation/check", { title: query, year });
        parts.push(el("div", { class: "panel" }, el("h2", {}, "High Courts and other courts"), el("p", { class: "hint" }, "Secondary database. Powered by IKanoon."),
          el("ul", { class: "list" }, ...data.candidates.map(caseItem))));
      } catch (e) {
        parts.push(el("p", { class: "panel error" }, e.message));
      }
    }
    if (!found) {
      const ai = el("div");
      const ask = el("button", { class: "btn light", type: "button" }, "Ask AI about this case (not a source)");
      ask.addEventListener("click", () => explainCase(query, ai, ask));
      parts.push(el("div", { class: "row" }, ask), ai);
    }
    out.replaceChildren(...parts, verifyPanel());
  } finally {
    button.disabled = false;
  }
}
