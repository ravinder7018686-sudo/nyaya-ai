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

/* Links written by the AI are removed: only links the app builds from a real record are shown. */
const cleanLinks = (text) => String(text).replace(/\[([^\]]*)\]\(\s*[a-z]+:[^)]*\)/gi, "$1").replace(/<?https?:\/\/[^\s)>\]]+>?/g, "");
async function aiPart(title, prompt, signal, cases, language, files) {
  const data = await askAIData(title, prompt, { quality: "high", signal, language, files });
  return cleanLinks(takeCases(data.answer + (data.truncated ? "\n\n[This part reached the length limit.]" : ""), cases));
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

/* ---------- the research engine (research and full case analysis) ----------
   1 the AI frames the issues and names authorities
   2 each case named is looked for in the Supreme Court record
   3 the judgments found are opened and read, one by one
   4 the web is searched, where the server allows it
   5 the report is written from that checked material
   6 the verification table and source list are made by the app itself, not by the AI */
const DEPTHS = { standard: { reads: 2 }, deep: { reads: 4 }, comprehensive: { reads: 6 } };
const shortTitle = (t) => (t.length > 60 ? t.slice(0, 57) + "…" : t);
const cell = (s) => String(s || "-").replace(/\|/g, "/").replace(/\n/g, " ").trim() || "-";

/* The status of one authority. Each says only what was actually done. */
function authorityStatus(item) {
  if (item.read === "yes") return item.v.status === "VERIFIED" ? "Full Text Verified" : "Partially Verified";
  if (item.read === "offpoint") return "Citation Located - read, not on this point";
  if (item.v.match) return "Citation Located - full judgment not examined";
  if (item.v.status === "SOURCE NOT FOUND") return "Not Found";
  if (!judgmentIndex.length) return "Source Unavailable";
  return "Requires Manual Verification";
}

function verificationParts(state, items, web) {
  const rows = items.map((i) => `| ${cell(i.c.name)} | ${cell(i.c.court)} | ${cell(i.v.match && i.v.match.citation ? i.v.match.citation : i.c.citation)} | ${authorityStatus(i)} |`);
  const read = items.filter((i) => i.read === "yes" || i.read === "offpoint");
  const failed = items.filter((i) => i.read === "failed");
  const limits = [
    "# Part 11 - Research limitations and verification",
    "## Authorities and their status",
    rows.length ? "| Case | Court | Citation | Status |\n|---|---|---|---|\n" + rows.join("\n") : "No case was relied on.",
    "## What was actually checked",
    `- Supreme Court record of judgments: ${judgmentIndex.length ? judgmentIndex.length.toLocaleString("en-IN") + " entries searched by name and citation" : "could not be loaded, so no case was checked"}.`,
    `- Judgments whose full PDF was read by the AI: ${read.length ? read.map((i) => i.c.name).join("; ") : "none"}.`,
    failed.length ? `- Could not be read: ${failed.map((i) => `${i.c.name} (${i.why})`).join("; ")}.` : "",
    web && web.sources ? `- A web search was made; ${web.sources.length} page(s) are listed in Part 12.` : `- Web search: ${state.webNote || "not made"}.`,
    "- High Court, District Court and tribunal judgments: not checked. Check them on the court's own website.",
    "- Acts, sections, amendments and commencement dates: written by AI and NOT checked against the official text. Status of every provision: Requires Manual Verification.",
    "- Later treatment (whether a judgment was overruled or modified): not checked automatically.",
  ].filter(Boolean).join("\n");

  const link = (name, url) => `- [${name.replace(/[\[\]]/g, "")}](${url})`;
  const judgments = items.filter((i) => i.v.match).map((i) => link(`${i.v.match.title} - judgment PDF`, pdfUrl(i.v.match)));
  const pages = ((web && web.sources) || []).map((x) => link(x.title, x.url));
  const sources = [
    "# Part 12 - Sources and references",
    judgments.length ? "## Judgments (public record of the Supreme Court)\n\n" + [...new Set(judgments)].join("\n") + "\n\n" + CREDIT : "",
    pages.length ? "## Web pages used by the search (open and check each)\n\n" + pages.join("\n") : "",
    "## Official sources to check the Acts and provisions\n\n" + SOURCES.filter(([n]) => /India Code|Gazette|eCourts judgment|Digital Supreme|Himachal Pradesh$/.test(n)).map(([n, u]) => link(n, u)).join("\n"),
  ].filter(Boolean).join("\n\n");
  return limits + "\n\n" + sources;
}

const statusClass = (status) => "badge" + (status === "Full Text Verified" ? " found" : /^Not Found|Unavailable|Manual/.test(status) ? " none" : "");

/* parts: [heading, instruction]. `question` is what each judgment is read for. */
function runEngine({ key, out, title, brief, question, reads, parts, webTask, language, files = [], onComplete }) {
  const progress = el("div");
  const body = el("div", { class: "prose answer" });
  const checks = el("div");
  const actions = el("div");
  const live = el("div");
  const article = el("article", { class: "output", hidden: "" }, el("p", {}, el("span", { class: "badge" }, "AI-GENERATED · CHECK EVERY AUTHORITY BEFORE USE")), body, checks, actions);
  out.replaceChildren(progress, article, live);
  const done = [];
  const cases = new Map();
  const state = { plan: "", items: [], web: null, webNote: "", queued: false, rules: "" };
  let tail = "";
  const full = () => done.join("\n\n") + (tail ? "\n\n" + tail : "");
  const show = () => { body.innerHTML = mdToHtml(full()); article.hidden = !done.length; };
  const itemFor = (c) => {
    const v = verifyCase(c);
    return { c, v, read: "" };
  };
  /* Every case named anywhere, once each; a matched record is counted once however it was spelt. */
  const allItems = () => {
    const seen = new Set(state.items.map((i) => (i.v.match ? i.v.match.path : nameWords(i.c.name).join(" "))));
    for (const c of cases.values()) {
      const item = itemFor(c);
      const id = item.v.match ? item.v.match.path : nameWords(c.name).join(" ");
      if (!seen.has(id)) { seen.add(id); state.items.push(item); }
    }
    return state.items;
  };
  const material = () => {
    const list = allItems().map((i) => `- ${i.c.name}${i.v.match && i.v.match.citation ? ", " + i.v.match.citation : ""} (${i.c.court || "court not stated"}): ${authorityStatus(i)}`);
    const extracts = state.items.filter((i) => i.note).map((i) => `### ${i.c.name}${i.v.match.citation ? ", " + i.v.match.citation : ""}\n${i.note}`);
    return [
      "Plan of the research:\n" + state.plan.slice(0, 4000),
      "CASES AND THEIR CHECK STATUS:\n" + (list.join("\n") || "none"),
      extracts.length ? "EXTRACTS taken from the judgments themselves:\n" + extracts.join("\n\n") : "No judgment text could be read.",
      state.web ? "WEB SEARCH RESULTS:\n" + cleanLinks(state.web.answer).slice(0, 4000) : "",
    ].filter(Boolean).join("\n\n");
  };

  const steps = [
    ["Finding the legal issues and the law", async (signal) => {
      state.plan = await aiPart(title, `${brief}\n\nDo not write the report yet. Plan the research: list the precise legal issues; the Acts and sections that may apply; and up to ${reads * 2 + 2} real judgments that could decide these issues, both supporting and against, Supreme Court first. ${RULES}`, signal, cases, language, files);
    }],
    ["Checking the cases against the Supreme Court record", async () => {
      await loadIndex();
      allItems();
      if (state.queued) return;
      state.queued = true;
      const toRead = [];
      const found = state.items.filter((i) => i.v.match).sort((a, b) => (a.v.status === "VERIFIED" ? 0 : 1) - (b.v.status === "VERIFIED" ? 0 : 1));
      for (const item of found) if (toRead.length < reads && !toRead.some((x) => x.v.match.path === item.v.match.path)) toRead.push(item);
      for (const item of toRead) {
        steps.push([`Reading the judgment: ${shortTitle(item.v.match.title)}`, async (signal) => {
          try {
            const data = await api("/api/judgment/brief", { year: item.v.match.year, path: item.v.match.path, question: question.slice(0, 2000), language: language === "Auto" ? "English" : language }, AI_TIMEOUT, signal);
            if (/does not deal with the question/i.test(data.answer.slice(0, 250))) item.read = "offpoint";
            else { item.read = "yes"; item.note = cleanLinks(data.answer).slice(0, 3500); }
          } catch (e) {
            if (signal.aborted) throw e;
            item.read = "failed"; // the report goes on, and says this one was not read
            item.why = e.message;
          }
        }]);
      }
      if (webTask && features.webSearch) steps.push(["Searching the web for the latest position", async (signal) => {
        try {
          state.web = await askAIData(title, `${brief}\n\n${webTask}`, { web: true, signal, language });
          showWeb(live, state.web, "Latest position from the web");
        } catch (e) {
          if (signal.aborted) throw e;
          state.webNote = "could not be made (" + e.message + ")";
        }
      }]);
      else if (webTask) state.webNote = "not available on the server";
      for (const [heading, task] of parts) {
        steps.push(["Writing: " + heading.replace(/# /g, ""), async (signal) => {
          const earlier = done.join("\n\n").slice(-9000);
          const text = await aiPart(title, `${brief}\n\n${material()}\n\n${earlier ? "Earlier parts of this report (do not repeat them):\n" + earlier + "\n\n" : ""}Now write ONLY this: ${task}
Start each part with its heading as a line beginning "# " exactly as given. Say what a judgment held, and give paragraph numbers, only where an EXTRACT above shows it; for any other case say "holding not checked". Do not bring in a case that is not in the list above. Mark each case with its check status.\n\n${RULES}`, signal, cases, language, files);
          done.push(/^\s*#\s/.test(text) ? text : `# ${heading}\n\n${text}`);
          show();
        }]);
      }
      steps.push(["Preparing the verification table and sources", async () => {
        const items = allItems();
        tail = verificationParts(state, items, state.web);
        show();
        checks.replaceChildren(items.length ? el("div", {}, el("h2", {}, "Open the judgments"),
          el("ul", { class: "list" }, ...items.map((i) => el("li", {},
            el("div", { class: "grow" }, el("span", { class: statusClass(authorityStatus(i)) }, authorityStatus(i)), el("div", {}, el("strong", {}, i.c.name)),
              el("small", {}, [i.c.court, i.c.year, i.v.match ? i.v.match.citation : i.c.citation].filter(Boolean).join(" · "))),
            el("button", { class: "btn light", type: "button", onclick: () => (i.v.match ? openJudgment(i.v.match) : searchFor(i.c.name, i.c.year)) }, i.v.match ? "Read judgment" : "Search"))))) : "");
      }]);
    }],
  ];
  activeJobs[key] = createJob(progress, steps, ({ complete }) => {
    actions.replaceChildren(done.length ? reportActions(title, full) : "");
    if (complete && onComplete) onComplete(full());
  });
}

/* ---------- research ---------- */
const AREAS = ["Identify automatically", "Constitutional Law", "Criminal Law", "Civil Law", "Property Law", "Contract Law", "Family Law", "Company Law", "Labour and Employment Law", "Consumer Law", "Banking and Financial Law", "Taxation Law", "Administrative Law", "Environmental Law", "Intellectual Property Law", "Service Law", "Motor Accident Claims", "Revenue and Land Law"];
const JURISDICTIONS = ["Not sure - identify it", "Supreme Court of India", "Himachal Pradesh High Court", "Another High Court", "District Court", "Sessions Court", "Magistrate Court", "Family Court", "Consumer Commission", "Tribunal"];

/* The report layout is the same every time. */
const H = {
  1: "Part 1 - Executive summary", 2: "Part 2 - Facts and chronology", 3: "Part 3 - Issues for determination", 4: "Part 4 - Applicable statutes and provisions",
  5: "Part 5 - Relevant case laws", 6: "Part 6 - Issue-wise legal analysis", 7: "Part 7 - Arguments for both sides", 8: "Part 8 - Evidence and documents",
  9: "Part 9 - Procedure, limitation and remedies", 10: "Part 10 - Final legal opinion",
};
const PART_TASKS = {
  1: "nature of the dispute; main legal question; area of law; important facts; preliminary legal position; main risks.",
  2: "facts given; important dates and sequence (table: date | event); disputed facts; missing facts; assumptions. Keep what the user alleges apart from what is proved. If no facts were given, say so and treat it as a question of law.",
  3: "each legal issue separately, numbered, each marked as a question of law or of fact.",
  4: "for each provision: Act, section or article number, its title, essential ingredients, explanation, application, whether it is in force (with amendment, commencement, repeal and saving points), and which of old or new law applies on the relevant dates.",
  5: "group as A. Binding supporting; B. Binding contrary; C. Persuasive supporting; D. Persuasive contrary; E. Distinguishable or overruled. For each: name, court, date, citation, issue, what was held, ratio, paragraphs, relevance, and check status. Leave a group out if it is empty, and say so.",
  6: "for every issue: Issue; Applicable law; Judicial authorities (both ways); Legal principle; Application to facts; Arguments in favour; Arguments against; Evidence required; Reasoned finding.",
  7: "Side A: submissions, grounds, provisions, judgments, expected objections. Side B: objections, contrary provisions and judgments, rebuttals.",
  8: "documents and evidence available, missing and needed; why each matters; admissibility, electronic records and any certificate; burden and standard of proof; gaps. Use the evidence law that applies to the proceeding.",
  9: "territorial, pecuniary and subject-matter jurisdiction; maintainability; limitation with the Article or special provision, its starting point, exclusions and the facts still needed; court fee; procedure; interim relief; appeal, revision and review.",
  10: "strongest position; weakest position; main authorities; main risks; missing information; practical points; reasoned conclusion. No success percentage.",
};
const part = (...numbers) => [numbers.map((n) => H[n]).join(", "), numbers.map((n) => `the heading "# ${H[n]}" followed by ${PART_TASKS[n]}`).join(" Then ")];
const RESEARCH_PARTS = {
  standard: [part(1, 2, 3, 4), part(5, 6, 7), part(8, 9, 10)],
  deep: [part(1, 2, 3), part(4, 5), part(6, 7), part(8, 9, 10)],
  comprehensive: [part(1, 2, 3), part(4), part(5), part(6), part(7, 8), part(9, 10)],
};

const RESEARCH_KEY = "nyayaai_research";
const RESEARCH_FIELDS = ["rQuestion", "rFacts", "rArea", "rForum", "rSide", "rDepth", "rLanguage"];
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
const researchInputs = () => Object.fromEntries(RESEARCH_FIELDS.map((id) => [id, $(id).value]));
/* Saved research from the earlier form may hold choices that no longer exist; those are left as they are. */
function fillResearch(inputs) {
  for (const id of RESEARCH_FIELDS) {
    const node = $(id), value = inputs[id];
    if (value === undefined) continue;
    if (node.tagName !== "SELECT" || [...node.options].some((o) => o.value === value)) node.value = value;
  }
}

let researchFiles = null;
let analysisFiles = null;

function researchBrief(attached) {
  const v = (id) => $(id).value.trim();
  return [
    "Legal research under Indian law for a law student or advocate.",
    `Area of law: ${v("rArea")}\nCourt / jurisdiction: ${v("rForum")}\nSide: ${v("rSide")}`,
    `Research topic or question: ${v("rQuestion")}\nFacts stated by the user (not proven): ${v("rFacts") || "none given"}`,
    attached,
  ].filter(Boolean).join("\n");
}

function runResearch(event) {
  event.preventDefault();
  if (!$("rQuestion").value.trim()) return;
  if (researchFiles.busy()) { $("webNote").textContent = "Wait for the file to finish uploading."; return; }
  if (!canStart("research")) return;
  const depth = DEPTHS[$("rDepth").value] ? $("rDepth").value : "deep";
  const brief = researchBrief(researchFiles.text());
  const inputs = researchInputs();
  const id = newId();
  $("followUp").hidden = true;
  runEngine({
    key: "research", out: $("researchOut"), title: "Legal research report", brief, language: $("rLanguage").value, files: researchFiles.files(),
    question: `${inputs.rQuestion}\n${inputs.rFacts}`.trim(), reads: DEPTHS[depth].reads, parts: RESEARCH_PARTS[depth],
    webTask: "Search the web for this research question. Prefer India Code, the e-Gazette, Supreme Court, High Court and eCourts websites. Report only what the pages show: current text or amendments, recent decisions (name, court, date, what was held) and anything overruled or changed. Say clearly if nothing reliable was found.",
    onComplete: (markdown) => {
      const entry = { id, title: inputs.rQuestion.trim().slice(0, 120), at: new Date().toISOString(), inputs, markdown };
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
  ["1. Understanding the case", "heading \"# 1. Understanding the case\": nature of dispute and proceeding; parties and their relationship; cause of action; place and present stage; relief. A table of facts (fact | admitted, alleged, disputed or inferred | material or not). A chronology table (date | event | person | evidence | legal significance), writing \"Date not provided\" where there is none. Missing information (what; why it matters; who has it; how to get it lawfully; which issue it affects). Contradictions, only where the material shows one."],
  ["2. Law and jurisdiction", "heading \"# 2. Law and jurisdiction\": each applicable provision with Act, section, subsection, heading, ingredients and application; an ingredients table (ingredient | required by law | supporting facts | missing evidence | assessment); old or new law according to the dates; territorial, subject-matter and pecuniary jurisdiction; the proper court or forum; limitation."],
  ["3. Judgments", "heading \"# 3. Judgments\": a table (case | court | citation | principle | relevance | check status), then for each judgment with an EXTRACT: facts, issue, held, ratio, paragraphs, which party it helps and how it can be distinguished."],
  ["4. Issue-wise analysis and arguments", "heading \"# 4. Issue-wise analysis and arguments\": for every issue use ISSUE, RULE, APPLICATION, CONCLUSION; then the first party's argument, the second party's argument, counter-argument, evaluation and preliminary finding. Treat both sides with equal care."],
  ["5. Evidence and witnesses", "heading \"# 5. Evidence and witnesses\": an evidence table (evidence | supports | weakness | legal admissibility | further action); electronic evidence and any certificate under section 63 BSA where it applies; burden and standard of proof and presumptions; for each witness: role, relevance, questions in chief, in cross-examination and in re-examination, with the purpose of the important ones. Do not invent what a witness has said."],
  ["6. Remedies, strategy and final opinion", "heading \"# 6. Remedies, strategy and final opinion\": each available remedy with provision, forum, stage, limitation, documents, grounds and likely objections; strategy for each party; whether settlement, mediation or compounding is legally open; final opinion with one label - Strong, Moderately Strong, Arguable, Weak or Insufficient Information - with reasons, what could change it, and next steps."],
];
function runAnalysis(event) {
  event.preventDefault();
  const facts = $("vFacts").value.trim();
  if (!facts) return;
  if (analysisFiles.busy()) { $("aNote").textContent = "Wait for the file to finish uploading."; return; }
  if (!canStart("analysis")) return;
  const attached = analysisFiles.text();
  const brief = `Full case analysis under Indian law. The user has given only the facts. Identify for yourself the nature of the case, parties, forum, stage, area of law, provisions, issues, remedies, jurisdiction and limitation from those facts.
Do not invent any fact or evidence. Where information is missing, say what is missing and why it matters, go on with what is there, and label every assumption and conditional conclusion. Do not ask the user questions first.
If the user's side cannot be told from the facts, assess every side neutrally. Never support one party blindly. Do not give a percentage chance of success. Write so that a person without legal training can follow it.
Apply the old or new criminal law according to the dates of the events and the stage of proceedings; do not assume the new law applies.

FACTS (stated by the user, not proven):
${facts}${attached ? "\n\n" + attached : ""}`;
  runEngine({ key: "analysis", out: $("analysisOut"), title: "Full case analysis", brief, parts: ANALYSIS_PARTS, reads: 4, question: facts,
    language: $("aLanguage").value, files: analysisFiles.files(),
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
    const m = line.match(/^[\s>*-]*\**\s*(STATUTE|CONSTITUTION|RULE|BOOK|JOURNAL|OTHER)\s*:\**\s*(.+)$/i);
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
  const cover = centre("p", "TEAM CODE: " + (info.team || "[TEAM CODE]")) + centre("p", (info.competition || "[NAME OF THE MOOT COURT COMPETITION, YEAR]").toUpperCase()) + centre("h1", "BEFORE THE HON'BLE " + info.court.toUpperCase()) +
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
    "<h2>Statutes and Acts</h2>" + plainList(auth.STATUTE) + "<h2>Constitutional Provisions</h2>" + plainList(auth.CONSTITUTION) + "<h2>Rules and Regulations</h2>" + plainList(auth.RULE) + "<h2>Books and Commentaries</h2>" + plainList(auth.BOOK) + "<h2>Journals and Articles</h2>" + plainList(auth.JOURNAL) + "<h2>Other Legal Authorities</h2>" + plainList(auth.OTHER);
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
  const given = { competition: $("mCompetition").value.trim(), team: $("mTeam").value.trim(), number: $("mNumber").value.trim() };
  const info = { court: "[COURT]", number: "[CASE TYPE] NO. ______ OF 20__", petitioner: "[PETITIONER]", respondent: "[RESPONDENT]", provision: "", competition: given.competition, team: given.team };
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
    if (given.number) info.number = given.number.toUpperCase();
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
      const auth = { STATUTE: new Set(), CONSTITUTION: new Set(), RULE: new Set(), BOOK: new Set(), JOURNAL: new Set(), OTHER: new Set() };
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
After the text add, each on its own line: CASE: case name | court | year | citation or - for every case used; STATUTE: name of each Act relied on; CONSTITUTION: each Article relied on; RULE: each rule or regulation relied on; BOOK:, JOURNAL: or OTHER: only for a work you actually relied on and are certain exists.`, signal);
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
