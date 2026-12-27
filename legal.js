"use strict";
/* Legal research, full case analysis and moot court. Every stage shown is a real request or check. */

/* ---------- staged jobs: start, pause, resume, cancel, retry ---------- */
function createJob(box, steps, onStop) {
  const items = [];
  const stages = el("ol", { class: "stages" });
  const sync = () => { while (items.length < steps.length) { items.push(el("li", {}, steps[items.length][0])); stages.append(items[items.length - 1]); } };
  sync();
  const state = el("p", { class: "status", role: "status" });
  const pause = el("button", { class: "btn light", type: "button" }, "Pause");
  const resume = el("button", { class: "btn", type: "button", hidden: "" }, "Resume");
  const retry = el("button", { class: "btn", type: "button", hidden: "" }, "Retry this step");
  const cancel = el("button", { class: "btn danger", type: "button" }, "Cancel");
  box.replaceChildren(el("div", { class: "panel" }, el("h2", {}, "Progress"), stages, state, el("div", { class: "row" }, pause, resume, retry, cancel)));
  let at = 0, paused = false, cancelled = false, running = false, controller = null;
  const stop = () => { if (onStop) onStop({ done: at, complete: at === steps.length, cancelled }); };
  async function loop() {
    if (running) return;
    running = true;
    retry.hidden = true;
    state.className = "status";
    while (at < steps.length && !paused && !cancelled) {
      items[at].className = "now";
      state.textContent = `Step ${at + 1} of ${steps.length}. Keep this page open.`;
      controller = new AbortController();
      try {
        await steps[at][1](controller.signal);
        sync();
        if (cancelled) break;
        items[at].className = "done";
        at++;
      } catch (e) {
        if (cancelled) break;
        items[at].className = "failed";
        state.className = "status error";
        state.textContent = `Step ${at + 1} failed: ${e.message}`;
        retry.hidden = false;
        running = false;
        stop();
        return;
      }
    }
    running = false;
    if (cancelled) state.textContent = "Cancelled.";
    else if (at === steps.length) state.textContent = "Complete.";
    else state.textContent = "Paused.";
    pause.hidden = paused || cancelled || at === steps.length;
    resume.hidden = !paused || cancelled || at === steps.length;
    cancel.hidden = cancelled || at === steps.length;
    stop();
  }
  pause.addEventListener("click", () => { paused = true; pause.hidden = true; resume.hidden = false; state.textContent = "Will pause after the current step."; });
  resume.addEventListener("click", () => { paused = false; resume.hidden = true; pause.hidden = false; loop(); });
  retry.addEventListener("click", loop);
  cancel.addEventListener("click", () => {
    cancelled = true;
    if (controller) controller.abort();
    if (items[at]) items[at].className = "failed";
    pause.hidden = resume.hidden = retry.hidden = cancel.hidden = true;
    state.textContent = "Cancelled.";
    if (!running) stop();
  });
  loop();
  return { isActive: () => !cancelled && at < steps.length, cancel: () => cancel.click() };
}
const activeJobs = {};
function canStart(key) {
  const job = activeJobs[key];
  if (!job || !job.isActive()) return true;
  if (!confirm("A report is still in progress. Cancel it and start again?")) return false;
  job.cancel();
  return true;
}

const CASE_LINE = 'For every case you name, add at the very end a separate line exactly in this form: CASE: case name | court | year | S.C.R. or INSC citation (write - for anything you are not certain of).';
const RULES = "Be specific to these facts, not general notes. Never invent facts, evidence, statutes, sections, cases, citations, quotations or paragraph numbers; if you are not sure a case exists or what it held, leave it out. State the contrary view and the weak points honestly. BNS, BNSS and BSA apply from 1 July 2024; say where IPC, CrPC or the Evidence Act still apply because of the date of the events. Do not repeat earlier parts or the part heading. No URLs. " + CASE_LINE;

async function aiPart(title, prompt, signal, cases, language) {
  const data = await askAIData(title, prompt, { quality: "high", signal, language });
  return takeCases(data.answer + (data.truncated ? "\n\n[This part reached the length limit.]" : ""), cases);
}

/* Buttons under a finished (or stopped) report. */
function reportActions(title, markdown) {
  const copy = el("button", { class: "btn light", type: "button" }, "Copy");
  copy.addEventListener("click", () => copyText(markdown(), copy));
  return el("div", { class: "row" },
    el("button", { class: "btn", type: "button", onclick: () => openNewDoc(title, mdToHtml(markdown())) }, "Save and open in editor"),
    copy,
    el("button", { class: "btn light", type: "button", onclick: () => printHtml(mdToHtml("# " + title + "\n\n" + markdown())) }, "Print / PDF"),
    el("button", { class: "btn light", type: "button", onclick: () => downloadDocx(title, mdToHtml("# " + title + "\n\n" + markdown())) }, "Word (.docx)"));
}

/* Run a multi-part report into `out`. parts: [heading, instruction]. */
function runReport({ key, out, title, brief, parts, webTask, language, onComplete }) {
  const progress = el("div");
  const body = el("div", { class: "prose answer" });
  const checks = el("div");
  const actions = el("div");
  const live = el("div");
  const article = el("article", { class: "output", hidden: "" }, el("p", {}, el("span", { class: "badge" }, "AI-GENERATED · NOT VERIFIED")), body, checks, actions);
  out.replaceChildren(progress, article, live);
  const done = [];
  const cases = new Map();
  let list = null;
  const full = () => done.join("\n\n") + (list && list.markdown ? "\n\n" + list.markdown : "");
  const steps = parts.map(([heading, task]) => [heading, async (signal) => {
    const earlier = done.join("\n\n").slice(-12000);
    const text = await aiPart(title, `${brief}\n\n${earlier ? "Earlier parts of this report (do not repeat them):\n" + earlier + "\n\n" : ""}Now write ONLY this part, "${heading}":\n${task}\n\n${RULES}`, signal, cases, language);
    done.push(`# ${heading}\n\n${text}`);
    body.innerHTML = mdToHtml(done.join("\n\n"));
    article.hidden = false;
  }]);
  steps.push(["Checking the cases named against the Supreme Court record", async () => {
    await loadIndex();
    list = checkedList(cases);
    checks.replaceChildren(list.node || "");
  }]);
  if (webTask && features.webSearch) steps.push(["Searching the web for the latest position", async (signal) => {
    showWeb(live, await askAIData(title, `${brief}\n\n${webTask}`, { web: true, quality: "high", signal, language }), "Latest position from the web");
  }]);
  activeJobs[key] = createJob(progress, steps, ({ complete }) => {
    actions.replaceChildren(done.length ? reportActions(title, full) : "");
    if (complete && onComplete) onComplete(full());
  });
}

/* ---------- research ---------- */
const ROLES = [
  ["Law Student", "student"], ["Advocate / Lawyer", "advocate"], ["Judge / Judicial Officer", "judge"], ["Judicial Aspirant", "student"],
  ["Legal Researcher / Academic", "academic"], ["Professor / Law Faculty", "academic"], ["Legal Intern / Trainee", "student"], ["Law Clerk / Research Assistant", "advocate"],
  ["Government Legal Officer", "government"], ["Public Prosecutor", "government"], ["Defence Lawyer", "advocate"], ["Corporate / In-House Lawyer", "corporate"],
  ["Legal Consultant", "advocate"], ["Police / Investigation", "government"], ["Arbitrator / Mediator", "judge"], ["NGO / Human Rights Researcher", "academic"],
  ["Legal Journalist", "public"], ["Independent Researcher", "academic"], ["General Public", "public"],
];
const ROLE_RULES = {
  student: "Student: explain provisions simply, define legal terms, separate ratio from obiter, give examples and moot or examination points, and end with further questions to read on.",
  advocate: "Advocate: litigation focus; strong and weak grounds, both sides, binding before persuasive authority, procedure, limitation, objections and reliefs.",
  judge: "Judicial: strictly neutral research note; separate questions of law and fact; examine every side equally; note bench strength and conflicting decisions; never predict or recommend an outcome.",
  academic: "Academic: doctrinal analysis, historical development, comparative view where useful, legislative intent, conflicting opinions and research gaps.",
  corporate: "Corporate: compliance duties, contracts and governance, regulatory and employment points, business risk and exposure.",
  government: "Government or prosecution: public and administrative law, notifications and rules, investigation and prosecution points together with the defence case.",
  public: "General public: plain language, rights and duties, the remedy and how to use it, and when a lawyer is needed.",
};
const PURPOSES = ["Learning / understanding law", "Case preparation", "Court / judicial analysis", "Assignment / moot court", "Research paper / dissertation", "Legal compliance", "Personal legal problem", "Legal drafting support"];
const RESEARCH_TYPES = ["Fact-based", "Issue-wise", "Section-wise", "Bare Act", "Judgment", "Precedent", "Citation verification", "Procedural", "Comparative judgment", "Historical law", "Latest amendment", "Constitutional validity", "Defence", "Prosecution", "Petitioner", "Respondent", "Appeal / revision / review", "Remedy and relief"];
const AREAS = ["Identify automatically", "Constitutional", "Criminal", "Criminal Procedure", "Evidence", "Civil Procedure", "Contract", "Property", "Family", "Company and Corporate", "Commercial", "Tax", "Cyber", "Labour and Employment", "Service", "Administrative", "Consumer", "Banking and Finance", "Cheque Bounce", "Arbitration", "Environmental", "Intellectual Property", "Human Rights", "Education", "Medical and Healthcare", "Motor Accident", "Competition", "Election", "Insolvency and Bankruptcy", "Immigration and Citizenship", "International", "Revenue and Land"];
const JURISDICTIONS = ["Identify automatically", "District courts - Himachal Pradesh", "Himachal Pradesh High Court", "Supreme Court of India", "Another High Court", "Tribunal / Commission", "All India"];
const DEPTHS = {
  quick: [["Answer, law and next steps", "Short direct answer first; the Acts and sections that apply; the two or three most relevant authorities with what each held; main arguments for and against; next steps; what is uncertain."]],
  deep: [
    ["Executive summary, facts and issues", "Executive summary; material facts (mark them as stated by the user, not proven); missing facts; each legal issue framed precisely as a question of law or of fact."],
    ["Statutes and precedents", "Applicable Acts, sections, rules and notifications with ingredients and any amendment, commencement or transition point. Then issue by issue: binding precedents first, then persuasive ones; for each, what was held, the bench strength if known, how it applies or is distinguished, and any overruling."],
    ["Arguments on both sides", "Arguments in favour; arguments against; counter-arguments and rebuttals; evidentiary gaps; procedural objections."],
    ["Procedure, remedies and conclusion", "Critical analysis; procedural options with limitation; reliefs and remedies; risks; reasoned conclusion with confidence level; research limitations; what to verify and in which official source."],
  ],
  exhaustive: [
    ["Executive summary, facts and issues", "Executive summary; material facts (stated by the user, not proven); facts for and against; missing and disputed facts; every legal issue and sub-issue, law and fact separated."],
    ["Statutory framework and amendments", "Constitutional provisions, Central and State Acts, sections, rules and notifications; ingredients in a table (ingredient | facts | gap); legislative history; amendments, commencement, repeal and saving provisions; which law governs on the relevant dates."],
    ["Binding and persuasive precedents", "Issue by issue: Constitution Bench and Supreme Court authority, the jurisdictional High Court, then others. Say which bind this forum and why; conflicting lines; larger and smaller benches; anything overruled, reversed or distinguished."],
    ["Judgment analysis", "For the three or four most important authorities: facts, procedural history, issues, arguments, reasoning, ratio, obiter, decision, provisions considered and later treatment. Leave out any point you are not sure of."],
    ["Arguments, counter-arguments and evidence", "Best case for each side; counter-arguments and rebuttals; likely questions from the court; evidence required, burden and admissibility; alternative interpretations."],
    ["Procedure, remedies and conclusion", "Forum and remedy options compared; procedural road map with limitation; interim relief; risks; reasoned conclusion with confidence level; research limitations; what to verify and in which official source."],
  ],
};
const FILTERS = [["fCourt", "Court"], ["fJudge", "Judge"], ["fFrom", "From year"], ["fTo", "To year"], ["fBench", "Bench strength"], ["fAct", "Act"], ["fSection", "Section"], ["fCitation", "Citation"], ["fTopic", "Legal topic"], ["fStatus", "Judgment status"], ["fSource", "Research source"]];

const RESEARCH_KEY = "nyayaai_research";
const RESEARCH_FIELDS = ["rProject", "rQuestion", "rFacts", "rArea", "rForum", "rCaseType", "rSide", "rRelief", "rDepth", "rLevel", "rLanguage", "rCustom", ...FILTERS.map((f) => f[0])];
const RESEARCH_GROUPS = ["rRoles", "rPurposes", "rTypes"];
function getResearch() {
  try {
    const list = JSON.parse(localStorage.getItem(RESEARCH_KEY) || "[]");
    return Array.isArray(list) ? list : [];
  } catch { return []; }
}
function setResearch(list) {
  try { localStorage.setItem(RESEARCH_KEY, JSON.stringify(list.slice(0, 50))); return true; }
  catch { alert("Could not save the research: browser storage is full. Delete older research or documents."); return false; }
}
const ticked = (id) => [...$(id).querySelectorAll("input:checked")].map((i) => i.value);
const researchInputs = () => ({
  ...Object.fromEntries(RESEARCH_FIELDS.map((id) => [id, $(id).value])),
  ...Object.fromEntries(RESEARCH_GROUPS.map((id) => [id, ticked(id)])),
});
function fillResearch(inputs) {
  for (const id of RESEARCH_FIELDS) if (inputs[id] !== undefined) $(id).value = inputs[id];
  for (const id of RESEARCH_GROUPS) $(id).querySelectorAll("input").forEach((i) => (i.checked = (inputs[id] || []).includes(i.value)));
}

function researchBrief() {
  const v = (id) => $(id).value.trim();
  const roles = ticked("rRoles");
  const modes = [...new Set(roles.map((r) => (ROLES.find((x) => x[0] === r) || [])[1]).filter(Boolean))];
  const filters = FILTERS.filter(([id]) => v(id)).map(([id, label]) => `${label}: ${v(id)}`);
  return [
    "Legal research under Indian law.",
    roles.length || v("rCustom") ? "Reader: " + [...roles, v("rCustom")].filter(Boolean).join(", ") : "",
    ...modes.map((m) => ROLE_RULES[m]),
    `Explanation level: ${v("rLevel")}.`,
    ticked("rPurposes").length ? "Purpose: " + ticked("rPurposes").join(", ") : "",
    ticked("rTypes").length ? "Research types wanted: " + ticked("rTypes").join(", ") : "",
    `Area of law: ${v("rArea")}\nCourt / jurisdiction: ${v("rForum")}\nCase type: ${v("rCaseType") || "identify it"}\nActing for: ${v("rSide")}\nRelief wanted: ${v("rRelief") || "not stated"}`,
    filters.length ? "Restrict the research to these filters, and say plainly where you cannot confirm that an authority meets one:\n" + filters.join("\n") : "",
    `Research question: ${v("rQuestion")}\nFacts stated by the user (not proven): ${v("rFacts") || "none"}`,
  ].filter(Boolean).join("\n");
}

function runResearch(event) {
  event.preventDefault();
  if (!$("rQuestion").value.trim() || !canStart("research")) return;
  const brief = researchBrief();
  const inputs = researchInputs();
  const id = newId();
  $("followUp").hidden = true;
  runReport({
    key: "research", out: $("researchOut"), title: "Legal research report", brief, parts: DEPTHS[$("rDepth").value], language: $("rLanguage").value,
    webTask: "Search the web for this research question. Prefer India Code, the e-Gazette, Supreme Court, High Court and eCourts websites. Report only what the pages show: current text or amendments, recent decisions (name, court, date, what was held) and anything overruled or changed. Say clearly if nothing reliable was found.",
    onComplete: (markdown) => {
      const entry = { id, project: inputs.rProject.trim(), title: inputs.rQuestion.trim().slice(0, 120), at: new Date().toISOString(), inputs, markdown };
      if (setResearch([entry, ...getResearch().filter((x) => x.id !== id)])) renderHistory();
      showFollowUp(entry);
    },
  });
}

let currentResearch = null;
function showFollowUp(entry) {
  currentResearch = entry;
  $("followUp").hidden = false;
  $("followOut").replaceChildren();
}
async function followUpResearch(event) {
  event.preventDefault();
  const question = $("followInput").value.trim();
  const entry = currentResearch;
  if (!question || !entry) return;
  await busy($("followForm").querySelector("button"), $("followOut"), async () => {
    const cases = new Map();
    const answer = await aiPart("Legal Research", `Continue this research. Earlier report:\n${entry.markdown.slice(-20000)}\n\nFollow-up question: ${question}\n\nAnswer only the follow-up.\n${RULES}`, undefined, cases, $("rLanguage").value);
    await loadIndex();
    const list = checkedList(cases);
    entry.markdown += `\n\n# Follow-up: ${question}\n\n${answer}${list.markdown ? "\n\n" + list.markdown : ""}`;
    entry.at = new Date().toISOString();
    setResearch([entry, ...getResearch().filter((x) => x.id !== entry.id)]);
    showAnswer($("followOut"), "Follow-up research", answer);
    if (list.node) $("followOut").append(list.node);
    $("followInput").value = "";
    renderHistory();
  });
}

function renderHistory() {
  const list = getResearch().sort((a, b) => (a.project || "~").localeCompare(b.project || "~") || b.at.localeCompare(a.at));
  $("historyCount").textContent = list.length;
  $("historyList").replaceChildren(...(list.length ? list.map((r) => el("li", {},
    el("span", { class: "grow" }, r.title, el("small", {}, [r.project, new Date(r.at).toLocaleString()].filter(Boolean).join(" · "))),
    el("button", { class: "btn", type: "button", onclick: () => openResearch(r) }, "Open"),
    el("button", { class: "btn danger", type: "button", onclick: () => {
      if (!confirm("Delete this saved research?")) return;
      setResearch(getResearch().filter((x) => x.id !== r.id));
      renderHistory();
    } }, "Delete"))) : [el("li", {}, "Finished research is saved here on this device.")]));
}
function openResearch(entry) {
  if (!canStart("research")) return;
  fillResearch(entry.inputs || {});
  const body = el("div", { class: "prose answer" });
  body.innerHTML = mdToHtml(entry.markdown);
  $("researchOut").replaceChildren(el("article", { class: "output" }, el("p", {}, el("span", { class: "badge" }, "SAVED RESEARCH · AI-GENERATED · NOT VERIFIED")), body, reportActions("Legal research report", () => entry.markdown)));
  showFollowUp(entry);
  $("researchOut").scrollIntoView();
}

/* ---------- full case analysis: facts only ---------- */
const ANALYSIS_PARTS = [
  ["Part 1 - Case summary and facts", "Case summary; nature and type of case (civil, criminal, constitutional, family, property or other) and present stage if it can be told; parties and their legal positions; chronology as a table (date | event | proof | significance); admitted and disputed facts; missing facts and why each matters; contradictions and gaps."],
  ["Part 2 - Legal analysis", "Applicable Acts and sections; legal ingredients in a table (ingredient | facts | gap); issues for determination; possible causes of action; jurisdiction and proper court; maintainability; limitation; procedural requirements; relevant principles; relevant judgments with what each held."],
  ["Part 3 - Evidence analysis", "Evidence found in the facts; evidence required; burden of proof and presumptions; admissibility, including any certificate for electronic records; witnesses; strengths and weaknesses; missing documents; how to collect each item lawfully."],
  ["Part 4 - Arguments of both sides", "Best arguments for each party; likely objections; counter-arguments; precedents each side would use; likely questions from the court; witness examination strategy; interim applications open to either side."],
  ["Part 5 - Strategy and final opinion", "Best legal strategy; alternative remedies; reliefs; documents required; filing procedure; risks; recommended next steps; final preliminary opinion (strong / arguable / weak) with reasons and what further information could change it."],
];
function runAnalysis(event) {
  event.preventDefault();
  const facts = $("vFacts").value.trim();
  if (!facts || !canStart("analysis")) return;
  const brief = `Full case analysis under Indian law. The user has given only the facts. Identify for yourself the nature of the case, parties, forum, stage, area of law, provisions, issues, remedies, jurisdiction and limitation from those facts.
Do not invent any fact or evidence. Where information is missing, say what is missing and why it matters, go on with what is there, and label every assumption and conditional conclusion. Do not ask the user questions first.
If the user's side cannot be told from the facts, assess every side neutrally. Never support one party blindly. Do not give a percentage chance of success. Write so that a person without legal training can follow it.
Apply the old or new criminal law according to the dates of the events and the stage of proceedings; do not assume the new law applies.

FACTS (stated by the user, not proven):
${facts}`;
  runReport({ key: "analysis", out: $("analysisOut"), title: "Full case analysis", brief, parts: ANALYSIS_PARTS,
    webTask: "Search the web for the law on the points in issue in this case. Prefer India Code, the e-Gazette, Supreme Court, High Court and eCourts websites. Report only what the pages show: recent decisions (name, court, date, what was held) and any amendment or overruling that affects this case. Say clearly if nothing reliable was found." });
}

/* ---------- moot court ---------- */
function runMoot(event) {
  event.preventDefault();
  const facts = $("mFacts").value.trim();
  if (!facts) return;
  const kind = $("mOutput").value;
  if (kind === "Memorial draft") return runMemorial(facts, $("mSide").value);
  const prompt = `Moot court preparation under Indian law.\nSide: ${$("mSide").value}\nPrepare: ${kind}\nUse only facts in the problem. Do not invent cases or citations.\n${CASE_LINE}\nMoot problem:\n${facts}`;
  return busy(event.target.querySelector("button"), $("mootOut"), async () => {
    const cases = new Map();
    const answer = await aiPart("Moot Court", prompt, undefined, cases, $("language").value);
    await loadIndex();
    const list = checkedList(cases);
    showAnswer($("mootOut"), "Moot - " + kind, answer);
    if (list.node) $("mootOut").firstChild.append(list.node);
  });
}

const LINE = (text, key) => [...String(text).matchAll(new RegExp("^[\\s>*-]*\\**" + key + "\\**\\s*:\\**\\s*(.+)$", "gim"))].map((m) => m[1].replace(/\*/g, "").trim());
/* Cut STATUTE:/BOOK:/JOURNAL:/OTHER: lines out of the text and collect them for the index of authorities. */
function takeAuthorities(text, into) {
  return text.split("\n").filter((line) => {
    const m = line.match(/^[\s>*-]*\**\s*(STATUTE|BOOK|JOURNAL|OTHER)\s*:\**\s*(.+)$/i);
    if (!m) return true;
    const item = m[2].replace(/\*/g, "").trim();
    if (item && item !== "-" && !/^(nil|none)$/i.test(item)) into[m[1].toUpperCase()].add(item);
    return false;
  }).join("\n").trim();
}
const section = (text, name) => {
  const m = String(text).match(new RegExp("@@" + name + "@@\\s*([\\s\\S]*?)(?=@@[A-Z]+@@|$)"));
  return m ? m[1].trim() : "";
};
const centre = (tag, text) => `<${tag} style="text-align:center">${esc(text)}</${tag}>`;
const BREAK = "<hr>";

/* Number paragraphs continuously through the memorial. */
function numberParagraphs(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  let n = 1;
  doc.body.querySelectorAll("ol").forEach((ol) => { ol.setAttribute("start", n); n += ol.children.length; });
  return doc.body.innerHTML;
}

function assembleMemorial(info, side, parts, issues, cases, auth) {
  const ON = `MEMORIAL ON BEHALF OF THE ${side.toUpperCase()}`;
  const cover = centre("p", "TEAM CODE: [TEAM CODE]") + centre("p", "[NAME OF THE MOOT COURT COMPETITION, YEAR]") + centre("h1", "BEFORE THE HON'BLE " + info.court.toUpperCase()) +
    centre("p", info.number) + centre("p", "IN THE MATTER OF:") + centre("h2", info.petitioner.toUpperCase()) + centre("p", "... PETITIONER / APPELLANT") + centre("p", "VERSUS") +
    centre("h2", info.respondent.toUpperCase()) + centre("p", "... RESPONDENT") + centre("h1", ON) + centre("p", "COUNSEL FOR THE " + side.toUpperCase());
  const heads = ["List of Abbreviations", "Index of Authorities", "Statement of Jurisdiction", "Statement of Facts", "Issues Raised", "Summary of Arguments", "Arguments Advanced", "Prayer"];
  const toc = centre("h1", "TABLE OF CONTENTS") + "<ol>" + heads.map((h) => "<li>" + esc(h) + (h === "Arguments Advanced" ? "<ul>" + issues.map((x, i) => `<li>Issue ${i + 1}: ${esc(x)}</li>`).join("") + "</ul>" : "") + "</li>").join("") + "</ol>";
  const table = (rows) => '<div class="table-wrap"><table>' + rows.map((r, i) => "<tr>" + r.map((c) => `<${i ? "td" : "th"}>${esc(c)}</${i ? "td" : "th"}>`).join("") + "</tr>").join("") + "</table></div>";
  const caseRows = [...cases.values()].sort((a, b) => a.name.localeCompare(b.name)).map((c) => {
    const v = verifyCase(c);
    const cite = v.status === "SOURCE NOT FOUND" ? "[NOT FOUND IN RECORD - CHECK OR DELETE]" : v.match && v.match.citation ? v.match.citation : c.citation || "[CITATION TO BE CONFIRMED]";
    return [c.name, cite, [c.court, c.year].filter(Boolean).join(", ")];
  });
  const plainList = (set) => (set.size ? "<ol>" + [...set].sort().map((x) => "<li>" + esc(x) + "</li>").join("") + "</ol>" : "<p>Nil.</p>");
  const index = centre("h1", "INDEX OF AUTHORITIES") + "<h2>Table of Cases</h2>" + (caseRows.length ? table([["Case", "Citation", "Court and year"], ...caseRows]) : "<p>Nil.</p>") +
    "<h2>Statutes and Bare Acts</h2>" + plainList(auth.STATUTE) + "<h2>Books</h2>" + plainList(auth.BOOK) + "<h2>Journals and Articles</h2>" + plainList(auth.JOURNAL) + "<h2>Other Legal Authorities</h2>" + plainList(auth.OTHER);
  const args = numberParagraphs(issues.map((x, i) => centre("h2", `ISSUE ${i + 1}`) + centre("p", x.toUpperCase()) + mdToHtml(parts.arguments[i] || "")).join(""));
  return [
    cover, toc,
    centre("h1", "LIST OF ABBREVIATIONS") + mdToHtml(parts.abbreviations),
    index,
    centre("h1", "STATEMENT OF JURISDICTION") + mdToHtml(parts.jurisdiction),
    centre("h1", "STATEMENT OF FACTS") + mdToHtml(parts.facts),
    centre("h1", "ISSUES RAISED") + issues.map((x, i) => `<h2>Issue ${i + 1}</h2><p>${esc(x)}</p>`).join(""),
    centre("h1", "SUMMARY OF ARGUMENTS") + mdToHtml(parts.summary),
    centre("h1", "ARGUMENTS ADVANCED") + args,
    centre("h1", "PRAYER") + mdToHtml(parts.prayer) + `<p style="text-align:right">Counsel for the ${esc(side)}</p>`,
  ].join(BREAK);
}

const MEMO_RULES = "Formal Indian legal English. Use only facts stated in the proposition; invent none. No AI notices, verification notes or disclaimers in the text. No URLs. Never fabricate a case, citation, holding, statute, book or article: omit anything you are not sure of, and write [CITATION TO BE CONFIRMED] for a citation you are not certain of.";

function runMemorial(facts, chosen) {
  if (!canStart("moot")) return;
  const sides = chosen === "Both sides" ? ["Petitioner", "Respondent"] : [chosen === "Respondent" ? "Respondent" : "Petitioner"];
  const out = $("mootOut");
  const progress = el("div");
  const results = el("div");
  out.replaceChildren(progress, results);
  const info = { court: "[COURT]", number: "[CASE TYPE] NO. ______ OF 20__", petitioner: "[PETITIONER]", respondent: "[RESPONDENT]", provision: "" };
  let issues = [];
  const language = "English";
  const base = () => `Moot proposition:\n${facts}\n\nCourt: ${info.court}\nPetitioner / Appellant: ${info.petitioner}\nRespondent: ${info.respondent}\nIssues:\n${issues.map((x, i) => `${i + 1}. ${x}`).join("\n")}`;
  const ask = async (prompt, signal) => {
    const data = await askAIData("Moot Court Memorial", prompt, { quality: "high", signal, language });
    if (data.truncated) throw new Error("This section reached the length limit. Retry this step.");
    return data.answer;
  };

  const steps = [["Analysing the moot proposition and framing the issues", async (signal) => {
    const text = await ask(`Analyse this Indian moot proposition completely. Reply with these lines only, one item per line:
COURT: the court before which it is argued
NUMBER: type of proceeding and number line, e.g. WRIT PETITION (CIVIL) NO. ____ OF 2026
PETITIONER: name
RESPONDENT: name
ISSUE: each issue as a question beginning "Whether" (2 to 4 lines; use the issues given in the proposition if it gives them)

${facts}`, signal);
    for (const [key, field] of [["COURT", "court"], ["NUMBER", "number"], ["PETITIONER", "petitioner"], ["RESPONDENT", "respondent"]]) info[field] = LINE(text, key)[0] || info[field];
    info.court = info.court.replace(/^(before )?(the )?(hon'?ble )?/i, "");
    issues = LINE(text, "ISSUE").slice(0, 4);
    if (!issues.length) throw new Error("No issues could be framed. Add more detail to the problem and retry.");
    addSideSteps();
  }]];

  function addSideSteps() {
    // The job reads `steps` as it goes, so each side's steps are added once the issues are known.
    if (steps.length > 1) return;
    for (const side of sides) {
      const parts = { arguments: [] };
      const cases = new Map();
      const auth = { STATUTE: new Set(), BOOK: new Set(), JOURNAL: new Set(), OTHER: new Set() };
      const role = `You are drafting ONLY for the ${side}. Analyse this side's position independently and argue it as strongly as the law allows.`;
      steps.push([`${side}: jurisdiction and statement of facts`, async (signal) => {
        const text = await ask(`${base()}\n\n${role}\nWrite two sections, each starting with its marker line exactly.
@@JURISDICTION@@
Statement of Jurisdiction: the exact provision under which the court is approached${side === "Respondent" ? " (the Respondent may reserve the right to contest maintainability)" : ""}.
@@FACTS@@
Statement of Facts: neutral, chronological, numbered paragraphs, only facts in the proposition, original names and dates.
${MEMO_RULES}`, signal);
        parts.jurisdiction = section(text, "JURISDICTION");
        parts.facts = section(text, "FACTS");
        if (!parts.facts) throw new Error("The section came back incomplete. Retry this step.");
      }]);
      issues.forEach((issue, i) => steps.push([`${side}: arguments on issue ${i + 1}`, async (signal) => {
        const text = await ask(`${base()}\n\n${role}\nWrite "Arguments Advanced" for Issue ${i + 1} only: ${issue}
Use these sub-headings, each starting with "## ": A. Legal Proposition; B. Applicable Law; C. Relevant Judicial Precedents; D. Judicial Interpretation; E. Application to the Present Facts; F. Counter-arguments and Response; G. Conclusion.
Write detailed numbered paragraphs ("1. ..."), submissions beginning "It is humbly submitted that" where apt. Put each citation as a footnote in this form: {{fn: Case name, citation}}.
Under C, include only judgments directly on this point (with any strong contrary judgment, distinguished), each in this form, one line per label:
**Case Name:** ...
**Citation:** ...
**Court and Year:** ...
**Relevant Legal Principle:** ...
**Held:** ...
**Relevance to the Present Case:** ...
**Application:** ...
Say whether it is binding or persuasive. ${MEMO_RULES}
After the text add, each on its own line: CASE: case name | court | year | citation or - for every case used; STATUTE: name of each Act or Constitution provision relied on; BOOK:, JOURNAL: or OTHER: only for a work you actually relied on and are certain exists.`, signal);
        parts.arguments[i] = takeAuthorities(takeCases(text, cases), auth);
      }]));
      steps.push([`${side}: summary, prayer and assembling the memorial`, async (signal) => {
        const text = await ask(`${base()}\n\nThe ${side}'s detailed arguments:\n${parts.arguments.join("\n\n").slice(0, 38000)}\n\nWrite three sections, each starting with its marker line exactly.
@@ABBREVIATIONS@@
A table of the abbreviations used (| Abbreviation | Full form |).
@@SUMMARY@@
Summary of Arguments: for each issue a "## Issue n" heading and a concise paragraph that matches the detailed arguments and adds nothing new.
@@PRAYER@@
Prayer: "Wherefore, in light of the issues raised, arguments advanced and authorities cited, it is most humbly prayed that this Hon'ble Court may be pleased to:" followed by numbered reliefs for the ${side}, consistent with the arguments.
${MEMO_RULES}`, signal);
        parts.abbreviations = section(text, "ABBREVIATIONS");
        parts.summary = section(text, "SUMMARY");
        parts.prayer = section(text, "PRAYER");
        if (!parts.summary || !parts.prayer) throw new Error("The section came back incomplete. Retry this step.");
        await loadIndex();
        const html = sanitize(assembleMemorial(info, side, parts, issues, cases, auth));
        const list = checkedList(cases);
        const title = `Memorial for the ${side} - ${info.petitioner} v. ${info.respondent}`.slice(0, 150);
        const id = createDoc(title, html, { review: "## Before filing\n\nCheck every case, holding, citation and provision against the source. Add the team code, competition name and any rule-specific sections and limits.\n\n" + list.markdown });
        results.append(el("div", { class: "panel" }, el("h2", {}, `${side} memorial ready`),
          el("p", { class: "hint" }, id ? "Saved in My Documents as a separate document." : "It could not be saved on this device."),
          el("div", { class: "row" },
            id ? el("button", { class: "btn", type: "button", onclick: () => openDoc(id) }, "Open in editor") : "",
            el("button", { class: "btn light", type: "button", onclick: () => downloadDocx(title, html) }, "Word (.docx)"),
            el("button", { class: "btn light", type: "button", onclick: () => printHtml(html) }, "PDF (print)")),
          list.node || ""));
      }]);
    }
  }

  activeJobs.moot = createJob(progress, steps);
}
