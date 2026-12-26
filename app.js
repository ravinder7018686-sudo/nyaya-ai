"use strict";

const API_BASE = "https://mute-glade-dd87nyayaai-api.ravinder7018686.workers.dev";
const DOC_KEY = "nyayaai_docs"; // same key as the earlier version, so saved documents carry over
const CHAT_KEY = "nyayaai_chat";
const AI_TIMEOUT = 110000; // the Worker gives up after 90 seconds
const MASK_KEY = "nyayaai_mask";
const BACKUP_KEY = "nyayaai_last_backup";
const PROMPT_MAX = 30000;

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
function el(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "onclick") node.addEventListener("click", v);
    else if (k === "class") node.className = v;
    else node.setAttribute(k, v);
  }
  node.append(...kids.filter((k) => k !== null && k !== undefined));
  return node;
}
const fill = (select, pairs) => select.replaceChildren(...pairs.map(([v, t]) => el("option", { value: v }, t)));
const extLink = (href, text) => el("a", { href, target: "_blank", rel: "noopener" }, text);

/* ---------- text <-> HTML ---------- */
function inline(s) {
  return esc(s)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>");
}

function mdToHtml(text) {
  const lines = String(text).replace(/\r/g, "").replace(/^```\w*$/gm, "").split("\n");
  const out = [];
  let para = [], list = null, table = [];
  const flush = () => {
    if (para.length) out.push("<p>" + para.map(inline).join("<br>") + "</p>");
    if (list) out.push(`<${list.tag}${list.start > 1 ? ` start="${list.start}"` : ""}>` + list.items.map((i) => "<li>" + inline(i) + "</li>").join("") + `</${list.tag}>`);
    if (table.length) {
      const rows = table.filter((r) => !/^\|?[\s:|-]+\|?$/.test(r)).map((r) => r.replace(/^\||\|$/g, "").split("|"));
      out.push('<div class="table-wrap"><table>' + rows.map((r, i) => "<tr>" + r.map((c) => `<${i ? "td" : "th"}>${inline(c.trim())}</${i ? "td" : "th"}>`).join("") + "</tr>").join("") + "</table></div>");
    }
    para = []; list = null; table = [];
  };
  for (const raw of lines) {
    const line = raw.trim();
    let m;
    if (!line) { flush(); continue; }
    if ((m = line.match(/^(#{1,6})\s+(.*)$/))) {
      flush();
      const level = Math.min(m[1].length, 3);
      out.push(`<h${level}>${inline(m[2])}</h${level}>`);
    } else if (/^\|.*\|$/.test(line)) {
      if (para.length || list) flush();
      table.push(line);
    } else if ((m = line.match(/^[-*•]\s+(.*)$/)) || (m = line.match(/^(\d{1,3})[.)]\s+(.*)$/))) {
      const tag = m.length === 3 ? "ol" : "ul";
      if (para.length || table.length || (list && list.tag !== tag)) flush();
      if (!list) list = { tag, start: tag === "ol" ? Number(m[1]) : 1, items: [] };
      list.items.push(m[m.length - 1]);
    } else {
      if (list || table.length) flush();
      para.push(line);
    }
  }
  flush();
  return out.join("");
}

const ALLOWED = new Set(["P", "DIV", "H1", "H2", "H3", "UL", "OL", "LI", "B", "STRONG", "I", "EM", "U", "BR", "TABLE", "TBODY", "THEAD", "TR", "TD", "TH"]);
function sanitize(html) {
  const doc = new DOMParser().parseFromString(String(html), "text/html");
  const walk = (node) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === 3) continue;
      if (child.nodeType !== 1 || ["SCRIPT", "STYLE", "IFRAME", "OBJECT", "TEMPLATE"].includes(child.nodeName)) { child.remove(); continue; }
      walk(child);
      if (!ALLOWED.has(child.nodeName)) { child.replaceWith(...child.childNodes); continue; }
      const align = child.style.textAlign;
      const start = child.nodeName === "OL" ? child.getAttribute("start") : null;
      [...child.attributes].forEach((a) => child.removeAttribute(a.name));
      if (["left", "center", "right", "justify"].includes(align)) child.style.textAlign = align;
      if (start && /^\d+$/.test(start)) child.setAttribute("start", start);
    }
  };
  walk(doc.body);
  return doc.body.innerHTML;
}

function htmlToText(html) {
  const box = new DOMParser().parseFromString(sanitize(html), "text/html").body;
  const walk = (node) => {
    if (node.nodeType === 3) return node.textContent;
    const inner = [...node.childNodes].map(walk).join("");
    const name = node.nodeName;
    if (name === "BR") return "\n";
    if (name === "H1") return `\n# ${inner}\n\n`;
    if (name === "H2" || name === "H3") return `\n## ${inner}\n\n`;
    if (name === "LI") {
      const p = node.parentNode;
      const n = p.nodeName === "OL" ? `${(Number(p.getAttribute("start")) || 1) + [...p.children].indexOf(node)}.` : "-";
      return `${n} ${inner}\n`;
    }
    if (["P", "DIV", "UL", "OL", "TABLE"].includes(name)) return inner + "\n\n";
    if (name === "TR") return `| ${inner.trim()}\n`;
    if (name === "TD" || name === "TH") return inner + " | ";
    return inner;
  };
  return walk(box).replace(/\n{3,}/g, "\n\n").trim();
}

/* ---------- API ---------- */
let features = {};

async function api(path, body, timeout = AI_TIMEOUT) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(API_BASE + path, body === undefined
      ? { signal: controller.signal }
      : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: controller.signal });
    let data;
    try { data = await res.json(); } catch { throw new Error(`The server returned an unreadable response (HTTP ${res.status}).`); }
    if (!res.ok || data.success === false)
      throw new Error((data.error || `Request failed (HTTP ${res.status}).`) + (res.status >= 500 && data.requestId ? ` (Ref: ${data.requestId})` : ""));
    return data;
  } catch (e) {
    if (e.name === "AbortError") throw new Error("The request timed out. Try again with shorter input.");
    if (e instanceof TypeError) throw new Error("Could not reach the server. Check your internet connection.");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/* ---------- hiding personal details before text is sent ---------- */
const maskOn = () => { try { return localStorage.getItem(MASK_KEY) !== "off"; } catch { return true; } };
/* [label, pattern, keepPrefix]. Order matters: phone numbers before the 12-digit Aadhaar pattern. */
const MASKS = [
  ["EMAIL", /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g],
  ["PAN", /\b[A-Z]{5}\d{4}[A-Z]\b/g],
  ["ACCOUNT", /(\b(?:a\/c|account|acct)\b\.?\s*(?:no\.?|number)?\s*[:#-]?\s*)(\d{9,18})\b/gi, true],
  ["PASSPORT", /(\bpassport\b\s*(?:no\.?|number)?\s*[:#-]?\s*)([A-Z]\d{7})\b/gi, true],
  ["PHONE", /(?<![\w/])(?:\+91[ -]?|0)?[6-9]\d{4}[ -]?\d{5}(?![\d/])/g],
  ["AADHAAR", /(?<![\d/])[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}(?![\d/])/g],
];
function createMask() {
  const values = new Map(); // token -> original, kept only in memory for this request
  const tokens = new Map();
  const counts = {};
  const tokenFor = (label, value) => {
    if (!tokens.has(value)) {
      counts[label] = (counts[label] || 0) + 1;
      const key = `${label}_${counts[label]}`;
      tokens.set(value, `[[${key}]]`);
      values.set(key, value);
    }
    return tokens.get(value);
  };
  return {
    hide: (text) => MASKS.reduce((out, [label, re, prefix]) => out.replace(re, prefix ? (m, lead, value) => lead + tokenFor(label, value) : (m) => tokenFor(label, m)), String(text)),
    show: (text) => String(text).replace(/\[{1,2}((?:EMAIL|PAN|ACCOUNT|PASSPORT|PHONE|AADHAAR)_\d+)\]{1,2}/g, (m, key) => (values.has(key) ? values.get(key) : m)),
  };
}

/* options: { context, language, quality: "high", web: true } */
async function askAIData(task, prompt, options = {}) {
  let { context = "", language = $("language").value } = options;
  // Workers before 10.0 may ignore "context", so put it inside the prompt for them.
  if (context && !features.context) {
    prompt = `Earlier conversation:\n${context}\n\nCurrent request:\n${prompt}`;
    context = "";
  }
  if (prompt.length > PROMPT_MAX * 2) throw new Error("The text is too long. Shorten it or work on one part at a time.");
  const mask = maskOn() ? createMask() : null;
  const body = { task, language, prompt: mask ? mask.hide(prompt) : prompt, context: mask ? mask.hide(context) : context };
  if (options.quality) body.quality = options.quality;
  if (options.web) body.web = true;
  const data = await api("/api/ai", body);
  if (typeof data.answer !== "string" || !data.answer.trim()) throw new Error("The server returned no answer.");
  if (mask) data.answer = mask.show(data.answer);
  return data;
}
async function askAI(task, prompt, context = "", language = $("language").value, options = {}) {
  const data = await askAIData(task, prompt, { ...options, context, language });
  return data.answer + (data.truncated ? "\n\n[Output reached the length limit. Ask for the remaining part.]" : "");
}

/* Placeholder lines shown while the AI is working. */
const skeleton = (label) => el("div", { class: "skeleton", role: "status" }, el("p", { class: "status" }, label), el("i"), el("i"), el("i"));

async function checkHealth() {
  try {
    const data = await api("/api/health", undefined, 15000);
    features = data.features || {};
    $("apiStatus").textContent = data.status === "online" ? `API online${data.version ? " · Worker " + data.version : ""}` : "API reports a problem";
  } catch {
    $("apiStatus").textContent = "API unavailable";
  }
  $("rKeywordsWrap").hidden = !features.judgmentSearch;
  $("webNote").textContent = features.webSearch
    ? "Live web search is on: a final part checks the latest position and lists the pages it used."
    : "Live web search is off, so answers come from the AI model and are not verified. Check them against the official sources below.";
}

/* Disable a form's submit button and show progress while an async job runs. */
async function busy(button, output, job) {
  if (button.disabled) return;
  button.disabled = true;
  output.replaceChildren(skeleton("Working… this can take up to a minute."));
  try {
    await job();
  } catch (e) {
    output.replaceChildren(el("p", { class: "panel error", role: "alert" }, e.message));
  } finally {
    button.disabled = false;
  }
}

function showAnswer(target, title, text, label = "AI-GENERATED · NOT VERIFIED") {
  const copy = el("button", { class: "btn light", type: "button" }, "Copy");
  copy.addEventListener("click", () => copyText(text, copy));
  const body = el("div", { class: "prose answer" });
  body.innerHTML = mdToHtml(text);
  target.replaceChildren(el("article", { class: "output" },
    el("p", {}, el("span", { class: "badge" }, label)),
    body,
    el("div", { class: "row" },
      el("button", { class: "btn", type: "button", onclick: () => openNewDoc(title, mdToHtml(text)) }, "Save and open in editor"),
      copy,
      el("button", { class: "btn light", type: "button", onclick: () => printHtml(mdToHtml("# " + title + "\n\n" + text)) }, "Print / PDF"))));
}

/* A grounded answer. Google requires its search suggestions to be shown with it. */
function showWeb(target, data, title) {
  const body = el("div", { class: "prose answer" });
  body.innerHTML = mdToHtml(data.answer);
  const sources = data.sources || [];
  const kids = [el("h2", {}, title), el("p", {}, el("span", { class: "badge" }, "LIVE WEB SEARCH · CHECK EACH SOURCE")), body];
  if (sources.length) kids.push(el("h3", {}, "Pages used by the search"), el("ul", { class: "list" }, ...sources.map((x) => el("li", {}, el("span", { class: "grow" }, x.title), extLink(x.url, "Open")))));
  else kids.push(el("p", { class: "hint" }, "The search returned no source links, so treat this as unverified AI text."));
  if (data.searchHtml) {
    const frame = el("iframe", { class: "suggest", sandbox: "allow-popups allow-popups-to-escape-sandbox", title: "Google Search suggestions" });
    frame.srcdoc = '<base target="_blank">' + data.searchHtml;
    kids.push(frame);
  }
  target.replaceChildren(el("div", { class: "panel" }, ...kids));
}

async function copyText(text, button) {
  try { await navigator.clipboard.writeText(text); button.textContent = "Copied"; }
  catch { button.textContent = "Copy not allowed"; }
  setTimeout(() => (button.textContent = "Copy"), 1500);
}

function printHtml(html) {
  $("printArea").innerHTML = sanitize(html);
  window.print();
}

/* ---------- navigation ---------- */
const TITLES = Object.fromEntries([["home", "Home"], ...MODULES.map((m) => [m[0], m[2]]), ["editor", "Editor"], ["policies", "Legal Policies"], ["contact", "Contact Us"], ["privacy", "Privacy & Data Controls"], ["about", "About NyayaAI"]]);

let depth = 0;
function goBack() {
  if (depth > 0) history.back();
  else go("home");
}

function route() {
  if (history.state && typeof history.state.depth === "number") depth = history.state.depth;
  else {
    depth = route.started ? depth + 1 : 0;
    history.replaceState({ depth }, "");
  }
  route.started = true;
  let name = location.hash.slice(1);
  if (!TITLES[name]) name = "home";
  flushSave();
  if (name === "editor" && !getDocs().some((d) => d.id === currentId)) {
    currentId = sessionStorage.getItem("nyayaai_open");
    if (!getDocs().some((d) => d.id === currentId)) { history.replaceState({ depth }, "", "#documents"); route(); return; }
    loadEditor(currentId);
  }
  document.querySelectorAll(".page").forEach((p) => (p.hidden = p.id !== "page-" + name));
  document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("active", a.dataset.nav === name));
  $("pageTitle").textContent = TITLES[name];
  $("backBtn").hidden = name === "home";
  setMenu(false);
  if (name === "documents") renderDocs();
  if (name === "privacy") renderDataSummary();
  window.scrollTo(0, 0);
}
function go(name) {
  if (location.hash === "#" + name) route();
  else location.hash = name;
}
function setMenu(open) {
  $("sidebar").classList.toggle("open", open);
  $("scrim").hidden = !open;
  $("menuBtn").setAttribute("aria-expanded", String(open));
}

/* ---------- documents storage ---------- */
let currentId = null;
let saveTimer = null;

function getDocs() {
  try {
    const docs = JSON.parse(localStorage.getItem(DOC_KEY) || "[]");
    return Array.isArray(docs) ? docs : [];
  } catch { return []; }
}
function setDocs(docs) {
  try {
    // Never silently replace a stored value that cannot be read.
    const raw = localStorage.getItem(DOC_KEY);
    if (raw) {
      try { if (!Array.isArray(JSON.parse(raw))) throw new Error(); }
      catch { localStorage.setItem(DOC_KEY + "_damaged_" + Date.now(), raw); }
    }
    localStorage.setItem(DOC_KEY, JSON.stringify(docs));
    return true;
  } catch {
    alert("Could not save: browser storage is full or blocked. Download a backup and delete old documents or versions.");
    return false;
  }
}
const docHtml = (d) => d.html !== undefined ? sanitize(d.html) : esc(d.content || "").split(/\n{2,}/).map((p) => "<p>" + p.replace(/\n/g, "<br>") + "</p>").join("");
const newId = () => "doc_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function createDoc(title, html, extra = {}) {
  const doc = { id: newId(), title: title || "Untitled document", html: sanitize(html), content: htmlToText(html), updated: new Date().toISOString(), versions: [], ...extra };
  return setDocs([doc, ...getDocs()]) ? doc.id : null;
}
function updateDoc(id, change) {
  const docs = getDocs();
  const doc = docs.find((d) => d.id === id);
  if (!doc) return false;
  change(doc);
  doc.updated = new Date().toISOString();
  return setDocs(docs);
}
function openNewDoc(title, html, extra) {
  const id = createDoc(title, html, extra);
  if (id) openDoc(id);
}
function openDoc(id) {
  flushSave();
  loadEditor(id);
  go("editor");
}

function loadEditor(id) {
  const doc = getDocs().find((d) => d.id === id);
  if (!doc) return;
  currentId = id;
  sessionStorage.setItem("nyayaai_open", id);
  $("docTitle").value = doc.title;
  $("editor").innerHTML = docHtml(doc) || "<p><br></p>";
  $("saveStatus").textContent = "";
  $("aiStatus").textContent = "";
  $("aiPreview").hidden = true;
  $("blanksPanel").hidden = true;
  pending = null;
  savedRange = null;
  const notes = [doc.checks ? "## Filing checks\n\n" + doc.checks : "", doc.review || ""].filter(Boolean).join("\n\n");
  $("draftNotes").hidden = !notes;
  $("draftNotesBody").innerHTML = mdToHtml(notes);
  renderVersions(doc);
}

function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!currentId) return;
  const ok = updateDoc(currentId, (d) => {
    d.title = $("docTitle").value.trim() || "Untitled document";
    d.html = sanitize($("editor").innerHTML);
    d.content = htmlToText(d.html);
  });
  $("saveStatus").textContent = ok ? "Saved on this device at " + new Date().toLocaleTimeString() : "Not saved";
}
function scheduleSave() {
  clearTimeout(saveTimer);
  $("saveStatus").textContent = "Editing…";
  saveTimer = setTimeout(saveNow, 800);
}
function flushSave() { if (saveTimer) saveNow(); }

function snapshot(label) {
  saveNow();
  updateDoc(currentId, (d) => {
    d.versions = [{ at: new Date().toISOString(), label, html: d.html }, ...(d.versions || [])].slice(0, 10);
  });
  renderVersions(getDocs().find((d) => d.id === currentId));
}
function renderVersions(doc) {
  const versions = (doc && doc.versions) || [];
  $("versionsPanel").hidden = !versions.length;
  $("versionList").replaceChildren(...versions.map((v) => el("li", {},
    el("span", { class: "grow" }, v.label, el("small", {}, new Date(v.at).toLocaleString())),
    el("button", { class: "btn light", type: "button", onclick: () => {
      if (!confirm("Restore this version? The current text is saved as a version first.")) return;
      snapshot("Before restore");
      $("editor").innerHTML = sanitize(v.html);
      saveNow();
    } }, "Restore"))));
}

const DOCS_PER_PAGE = 20;
let docsShown = DOCS_PER_PAGE;
function renderDocs() {
  const q = $("docSearch").value.trim().toLowerCase();
  const all = getDocs();
  const docs = all.filter((d) => !q || (d.title + " " + (d.content || "")).toLowerCase().includes(q))
    .sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
  let last = null;
  try { last = localStorage.getItem(BACKUP_KEY); } catch {}
  $("backupNote").textContent = all.length ? (last ? `Last backup: ${new Date(last).toLocaleDateString()}.` : "No backup downloaded yet.") : "";
  $("docMore").hidden = docs.length <= docsShown;
  if (!docs.length) return $("docList").replaceChildren(el("li", { class: "empty" }, el("span", { class: "grow" },
    q ? "No document matches. Try fewer words." : "No saved documents yet. Start from a template, a draft or a blank page.")));
  $("docList").replaceChildren(...docs.slice(0, docsShown).map((d) => el("li", {},
    el("span", { class: "grow" }, d.title, el("small", {}, new Date(d.updated).toLocaleString())),
    el("button", { class: "btn", type: "button", onclick: () => openDoc(d.id) }, "Open"),
    el("button", { class: "btn light", type: "button", onclick: () => {
      const name = prompt("New name", d.title);
      if (name && name.trim()) { updateDoc(d.id, (x) => (x.title = name.trim())); if (currentId === d.id) $("docTitle").value = name.trim(); renderDocs(); }
    } }, "Rename"),
    el("button", { class: "btn light", type: "button", onclick: () => printHtml(docHtml(d)) }, "Print / PDF"),
    el("button", { class: "btn danger", type: "button", onclick: () => {
      if (!confirm(`Delete "${d.title}" from this device?`)) return;
      if (currentId === d.id) { clearTimeout(saveTimer); saveTimer = null; currentId = null; }
      setDocs(getDocs().filter((x) => x.id !== d.id));
      renderDocs();
    } }, "Delete"))));
}

/* ---------- editor ---------- */
let savedRange = null;
let pending = null;

function rememberSelection() {
  const sel = window.getSelection();
  if (sel.rangeCount && $("editor").contains(sel.anchorNode) && $("editor").contains(sel.focusNode)) savedRange = sel.getRangeAt(0).cloneRange();
}
function restoreSelection() {
  $("editor").focus();
  if (savedRange && $("editor").contains(savedRange.commonAncestorContainer)) {
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(savedRange);
  }
}
function currentBlock() {
  let node = savedRange && savedRange.startContainer;
  while (node && node !== $("editor")) {
    if (node.nodeType === 1 && /^(P|DIV|H1|H2|H3|LI|TABLE)$/.test(node.nodeName)) return node;
    node = node.parentNode;
  }
  return null;
}

function toolbarAction(button) {
  restoreSelection();
  const { block, cmd, para } = button.dataset;
  if (block) document.execCommand("formatBlock", false, block);
  else if (cmd) document.execCommand(cmd, false, null);
  else if (para === "add") {
    const p = el("p", {}, el("br"));
    const at = currentBlock();
    if (!at) $("editor").append(p);
    else (at.nodeName === "LI" ? at.parentNode : at).after(p);
    const range = document.createRange();
    range.setStart(p, 0);
    range.collapse(true);
    savedRange = range;
    restoreSelection();
  } else if (para === "del") {
    const at = currentBlock();
    if (!at) { $("aiStatus").textContent = "Tap inside the paragraph you want to delete."; return; }
    if (at.textContent.trim() && !confirm("Delete this paragraph?")) return;
    snapshot("Before deleting a paragraph");
    at.remove();
    savedRange = null;
    if (!$("editor").textContent.trim() && !$("editor").children.length) $("editor").innerHTML = "<p><br></p>";
  }
  rememberSelection();
  scheduleSave();
}

async function editorAI(kind, button) {
  const selected = savedRange && !savedRange.collapsed && $("editor").contains(savedRange.commonAncestorContainer) ? savedRange.toString().trim() : "";
  const status = $("aiStatus");
  status.className = "status";
  if (kind === "rewrite" && !selected) { status.textContent = "Select the text to rewrite first."; return; }
  const source = selected || htmlToText($("editor").innerHTML);
  if (!source) { status.textContent = "The document is empty."; return; }
  if (source.length > PROMPT_MAX) { status.textContent = "Too long for one request. Select a smaller part."; return; }
  const target = $("translateTo").value;
  const instruction = {
    rewrite: "Rewrite the following passage of an Indian legal document clearly and formally.",
    improve: "Improve the legal language, grammar and clarity of the following text.",
    translate: `Translate the following text into ${target === "Hinglish" ? "Hinglish (Roman script)" : target}.`,
  }[kind];
  const prompt = `${instruction} Keep every fact, name, date, amount, section number, citation and [PLACEHOLDER] unchanged in meaning. Keep the headings and numbering. Return only the resulting text, with no preface or notes.\n\n<<<\n${source}\n>>>`;
  const docId = currentId;
  const range = selected ? savedRange.cloneRange() : null;
  const before = $("editor").innerHTML;
  button.disabled = true;
  status.textContent = "Working…";
  try {
    const answer = (await askAI("Legal Drafting", prompt, "", kind === "translate" ? target : $("language").value)).replace(/^\s*<<<|>>>\s*$/g, "").trim();
    if (docId !== currentId) return;
    pending = { docId, range, answer, before };
    $("aiPreviewBody").innerHTML = mdToHtml(answer);
    $("aiPreview").hidden = false;
    status.textContent = "Review the proposed change.";
    $("aiPreview").scrollIntoView({ block: "nearest" });
  } catch (e) {
    status.className = "status error";
    status.textContent = e.message;
  } finally {
    button.disabled = false;
  }
}

function acceptAI() {
  if (!pending || pending.docId !== currentId) return;
  if ($("editor").innerHTML !== pending.before) {
    $("aiStatus").textContent = "The document changed after the request, so nothing was replaced. Discard and run it again.";
    return;
  }
  snapshot("Before AI change");
  if (pending.range) {
    savedRange = pending.range;
    restoreSelection();
    const html = mdToHtml(pending.answer);
    const single = /^<p>[\s\S]*<\/p>$/.test(html) && html.indexOf("<p>", 1) === -1;
    document.execCommand("insertHTML", false, sanitize(single ? html.slice(3, -4) : html));
  } else {
    $("editor").innerHTML = sanitize(mdToHtml(pending.answer));
  }
  discardAI();
  saveNow();
  $("aiStatus").textContent = "Change applied. The earlier text is in Versions.";
}
function discardAI() {
  pending = null;
  savedRange = null;
  $("aiPreview").hidden = true;
  $("aiStatus").textContent = "";
}

/* ---------- assistant ---------- */
let chat = [];
let chatRun = 0;
function loadChat() {
  try { chat = JSON.parse(sessionStorage.getItem(CHAT_KEY) || "[]"); } catch { chat = []; }
  renderChat();
}
const keepChat = () => { try { sessionStorage.setItem(CHAT_KEY, JSON.stringify(chat.slice(-40))); } catch {} };

function bubble(role, text, actions) {
  const node = el("div", { class: "msg " + role });
  if (role === "user") node.textContent = text;
  else {
    const body = el("div", { class: "prose" });
    body.innerHTML = mdToHtml(text);
    node.append(body);
    if (actions) {
      const copy = el("button", { class: "btn light", type: "button" }, "Copy");
      copy.addEventListener("click", () => copyText(text, copy));
      node.append(el("div", { class: "row" }, copy, el("button", { class: "btn light", type: "button", onclick: () => openNewDoc("Assistant answer", mdToHtml(text)) }, "Save")));
    }
  }
  return node;
}
function renderChat() {
  $("messages").replaceChildren(
    bubble("ai", "Ask me about Indian law, a section, a case or a procedure.", false),
    ...chat.map((m) => bubble(m.role, m.text, m.role === "ai")));
  $("messages").scrollTop = $("messages").scrollHeight;
}
const historyText = (items, limit = 8000) => items.map((m) => (m.role === "user" ? "User: " : "Assistant: ") + m.text.slice(0, 2500)).join("\n").slice(-limit);

async function sendChat(event) {
  event.preventDefault();
  const prompt = $("chatInput").value.trim();
  if (!prompt || $("sendChat").disabled) return;
  const context = historyText(chat.slice(-8));
  const run = chatRun;
  $("chatInput").value = "";
  $("sendChat").disabled = true;
  const question = bubble("user", prompt);
  const waiting = bubble("ai", "Thinking…", false);
  waiting.classList.add("thinking");
  $("messages").append(question, waiting);
  $("messages").scrollTop = $("messages").scrollHeight;
  try {
    const answer = await askAI("Legal Assistant", prompt, context);
    if (run !== chatRun) return;
    chat.push({ role: "user", text: prompt }, { role: "ai", text: answer });
    keepChat();
    renderChat();
  } catch (e) {
    if (run !== chatRun) return;
    waiting.textContent = "Error: " + e.message;
    waiting.classList.remove("thinking");
    waiting.classList.add("error");
    if (!$("chatInput").value) $("chatInput").value = prompt;
  } finally {
    $("sendChat").disabled = false;
  }
}
function clearChat() {
  chatRun++;
  chat = [];
  keepChat();
  renderChat();
}

/* ---------- citation checker and case reader ---------- */
const STATUS_CLASS = (s) => (s.startsWith("FOUND") ? "badge found" : s.startsWith("NOT") ? "badge none" : "badge");
let openCase = null;

function citationFormat(c) {
  const formats = [
    [/^\(\d{4}\)\s*\d+\s*SCC(\s*\((Cri|L&S|Civ)\))?\s*\d+$/i, "SCC style"],
    [/^AIR\s*\d{4}\s*[A-Za-z&.]+\s*\d+$/i, "AIR style"],
    [/^\[?\(?\d{4}\)?\]?\s*(Supp\.?\s*)?(\(?\d+\)?\s*)?S\.?C\.?R\.?\s*\d+$/i, "SCR style"],
    [/^\d{4}\s*INSC\s*\d+$/i, "Supreme Court neutral citation style"],
    [/^\d{4}:[A-Z]+(-[A-Z]+)?:\d+(-[A-Z]+)?$/i, "High Court neutral citation style"],
  ];
  const hit = formats.find(([re]) => re.test(c.trim()));
  return hit ? hit[1] : "";
}

function caseItem(r) {
  const open = el("button", { class: "btn", type: "button" }, "Open in app");
  open.addEventListener("click", () => fetchCase(r, open));
  return el("li", {},
    el("div", { class: "grow" },
      el("span", { class: STATUS_CLASS(r.status) }, r.status),
      el("div", {}, el("strong", {}, r.title)),
      el("small", {}, [r.court, r.date, r.citation].filter(Boolean).join(" · ")),
      el("div", {}, r.snippet || ""),
      r.checks ? el("small", {}, Object.entries(r.checks).map(([k, v]) => `${k}: ${v}`).join(" | ")) : null),
    open, extLink(r.url, "Source"));
}

const VERIFY_LINKS = (q) => [
  ["Search Indian Kanoon", "https://indiankanoon.org/search/?formInput=" + encodeURIComponent(q)],
  ["Supreme Court Reports", "https://digiscr.sci.gov.in/"],
  ["eCourts judgments", "https://judgments.ecourts.gov.in/"],
  ["H.P. High Court", "https://highcourt.hp.gov.in/"],
];
const verifyPanel = (q) => el("div", { class: "panel" }, el("h2", {}, "Verify and read the judgment"),
  el("div", { class: "row" }, ...VERIFY_LINKS(q).map(([name, url]) => el("a", { class: "btn light", href: url, target: "_blank", rel: "noopener" }, name))));

const casePrompt = (query, court, year) => `An Indian advocate wants to understand this case: "${query}".${court ? " Court: " + court + "." : ""}${year ? " Year: " + year + "." : ""}
The name may be a popular short name or misspelt, or it may be a citation. Identify the case first.
Use these headings: Case identified (full name, court, year, bench if sure); Citation (only if certain, otherwise "to be checked"); Facts; Issues; Arguments; Held; Ratio decidendi; Provisions involved; Later developments and present status; How it can be used; What to verify.
If you cannot identify the case with confidence, say so plainly and do not describe an invented case: list possible matches by name only and say what detail would help. Never invent quotations, citations or paragraph numbers.`;

async function explainCase(query, out) {
  const court = $("cCourt").value ? $("cCourt").selectedOptions[0].textContent : "";
  const year = $("cYear").value.trim();
  const prompt = casePrompt(query, court, year);
  let note = "";
  if (features.webSearch) {
    out.replaceChildren(skeleton("Searching the web for this case…"));
    try {
      const data = await askAIData("Citation Checker", prompt + "\nSearch official court websites and reliable Indian legal sources.", { web: true, quality: "high" });
      const box = el("div");
      showWeb(box, data, query);
      out.replaceChildren(box, el("div", { class: "row" }, el("button", { class: "btn light", type: "button", onclick: () => openNewDoc(query, mdToHtml(data.answer)) }, "Save and open in editor")), verifyPanel(query));
      return;
    } catch (e) {
      note = "Web search failed: " + e.message + " Showing an answer from the AI model instead.";
    }
  }
  out.replaceChildren(skeleton("Preparing the case note…"));
  try {
    const answer = await askAI("Citation Checker", prompt, "", $("language").value, { quality: "high" });
    const box = el("div");
    showAnswer(box, query, answer, "AI ANSWER FROM MEMORY — NOT VERIFIED");
    out.replaceChildren(note ? el("p", { class: "banner" }, note) : "", box, verifyPanel(query));
  } catch (e) {
    out.replaceChildren(el("p", { class: "panel error", role: "alert" }, e.message), verifyPanel(query));
  }
}

async function findCase(event) {
  event.preventDefault();
  const query = $("cQuery").value.trim();
  const out = $("citeOut");
  const button = $("citeForm").querySelector("button");
  if (button.disabled) return;
  if (!query) return out.replaceChildren(el("p", { class: "panel error" }, "Type a case name or citation."));
  const format = citationFormat(query);
  const hint = format ? el("p", { class: "hint" }, `Citation format: ${format}. A recognised format does not show that the case exists.`) : "";
  $("reader").hidden = true;
  $("caseStatus").textContent = "";
  button.disabled = true;
  try {
    if (!features.judgmentSearch) {
      const box = el("div");
      out.replaceChildren(hint, box);
      await explainCase(query, box);
      return;
    }
    let court = $("cCourt").value;
    if (NO_DB_FILTER.includes(court)) court = "allhc";
    out.replaceChildren(skeleton("Searching the case database…"));
    try {
      const data = await api("/api/citation/check", { [format ? "citation" : "title"]: query, court, year: $("cYear").value.trim() });
      const ai = el("div");
      const explain = el("button", { class: "btn light", type: "button" }, "Explain this case (AI)");
      explain.addEventListener("click", async () => { explain.disabled = true; await explainCase(query, ai); explain.disabled = false; });
      out.replaceChildren(el("div", { class: "panel" },
        el("span", { class: STATUS_CLASS(data.status) }, data.status),
        el("p", { class: "hint" }, `${data.source}. Powered by IKanoon. Query: ${data.searched}. ${data.note}`),
        hint,
        el("ul", { class: "list" }, ...data.candidates.map(caseItem)),
        el("div", { class: "row" }, explain)), ai, verifyPanel(query));
    } catch (e) {
      out.replaceChildren(el("p", { class: "panel error", role: "alert" }, e.message), verifyPanel(query));
    }
  } finally {
    button.disabled = false;
  }
}

async function fetchCase(r, button) {
  button.disabled = true;
  button.textContent = "Opening…";
  try {
    const data = await api("/api/case", { id: r.id });
    showCase(r.title, data.text + (data.truncated ? "\n\n[Text cut here. Open the source for the rest.]" : ""), `Indian Kanoon (secondary source). Powered by IKanoon. ${r.url}`);
  } catch (e) {
    $("caseStatus").textContent = e.message;
    $("caseStatus").scrollIntoView({ block: "center" });
  } finally {
    button.disabled = false;
    button.textContent = "Open in app";
  }
}

function showCase(title, text, source) {
  openCase = { title, text, source };
  $("readerTitle").textContent = title;
  $("readerSource").textContent = "Source: " + source;
  $("readerText").textContent = text;
  $("summaryOut").replaceChildren();
  $("caseStatus").textContent = "";
  $("reader").hidden = false;
  $("reader").scrollIntoView();
}
const caseHtml = () => "<h1>" + esc(openCase.title) + "</h1><p><i>Source: " + esc(openCase.source) + "</i></p>" + openCase.text.split(/\n{2,}/).map((p) => "<p>" + esc(p).replace(/\n/g, "<br>") + "</p>").join("");

async function summariseCase() {
  const current = openCase;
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

/* ---------- reports prepared in parts ---------- */
const RULES = "Write as a Senior Advocate practising in the Supreme Court of India would advise a briefing counsel: precise, issue-wise and applied to these facts, not general notes. Consider the Constitution, Central and State statutes, rules and notifications, and Supreme Court and High Court authority. State the contrary view and the weak points honestly. Never invent facts, evidence, cases, citations or quotations; if you are not sure a case exists, leave it out. Give a citation only if certain. Mark every case UNVERIFIED. BNS, BNSS and BSA apply from 1 July 2024; say where IPC, CrPC or the Evidence Act still apply. No URLs. For every case you name, add at the very end a separate line: CASE: case name | year";

async function stagedReport(button, out, title, brief, parts, webTask) {
  if (button.disabled) return;
  const done = [];
  const cases = new Set();
  const body = el("div", { class: "prose answer" });
  const state = el("p", { class: "status" });
  const loader = el("div");
  const live = el("div");
  const extra = el("div");
  out.replaceChildren(el("article", { class: "output" }, el("p", {}, el("span", { class: "badge" }, "AI-GENERATED · NOT VERIFIED")), body, state, loader, extra), live);
  const run = async () => {
    button.disabled = true;
    extra.replaceChildren();
    state.className = "status";
    let error = null;
    while (done.length < parts.length) {
      const [heading, task] = parts[done.length];
      state.textContent = "";
      loader.replaceChildren(skeleton(`Preparing part ${done.length + 1} of ${parts.length}: ${heading}…`));
      const earlier = done.join("\n\n").slice(-12000);
      try {
        const answer = await askAI(title, `${brief}\n\n${earlier ? "Earlier parts of this report (do not repeat them):\n" + earlier + "\n\n" : ""}Now write ONLY this part, "${heading}":\n${task}\n\n${RULES}`, "", $("language").value, { quality: "high" });
        const text = answer.split("\n").filter((line) => {
          const m = line.match(/^[\s>*-]*\**CASE:\**\s*(.+)$/i);
          if (m) cases.add(m[1].replace(/\*/g, "").trim());
          return !m;
        }).join("\n").trim();
        done.push(`# ${heading}\n\n${text}`);
        body.innerHTML = mdToHtml(done.join("\n\n"));
      } catch (e) {
        error = e;
        break;
      }
    }
    loader.replaceChildren();
    button.disabled = false;
    state.textContent = error ? `Stopped at part ${done.length + 1}: ${error.message}` : "Report complete.";
    if (error) state.className = "status error";
    const full = () => done.join("\n\n") + (cases.size ? "\n\n## Cases to verify\n\n" + [...cases].map((c) => "- " + c.replace("|", ",") + " (UNVERIFIED)").join("\n") : "");
    const copy = el("button", { class: "btn light", type: "button" }, "Copy");
    copy.addEventListener("click", () => copyText(full(), copy));
    extra.replaceChildren(
      cases.size ? el("div", {}, el("h2", {}, "Cases to verify"), el("ul", { class: "list" }, ...[...cases].map((c) => {
        const [name, year] = c.split("|").map((x) => x.trim());
        return el("li", {}, el("span", { class: "grow" }, name, el("small", {}, (year || "") + " · unverified")),
          el("button", { class: "btn light", type: "button", onclick: () => { $("cQuery").value = name; $("cYear").value = /^\d{4}$/.test(year || "") ? year : ""; $("citeOut").replaceChildren(); go("citations"); $("citeForm").requestSubmit(); } }, "Check"));
      }))) : "",
      el("div", { class: "row" },
        error ? el("button", { class: "btn", type: "button", onclick: run }, "Retry remaining parts") : "",
        done.length ? el("button", { class: "btn", type: "button", onclick: () => openNewDoc(title, mdToHtml(full())) }, "Save and open in editor") : "",
        done.length ? copy : "",
        done.length ? el("button", { class: "btn light", type: "button", onclick: () => printHtml(mdToHtml("# " + title + "\n\n" + full())) }, "Print / PDF") : ""));
    // The live check is shown on its own; it is not saved or fed back into the report.
    if (!error && webTask && features.webSearch) {
      button.disabled = true;
      live.replaceChildren(skeleton("Checking the latest position on the web…"));
      try {
        showWeb(live, await askAIData(title, `${brief}\n\n${webTask}`, { web: true, quality: "high" }), "Latest position from the web");
      } catch (e) {
        live.replaceChildren(el("p", { class: "panel error" }, "Live web check failed: " + e.message));
      }
      button.disabled = false;
    }
  };
  await run();
}

/* ---------- research, case analysis, moot, drafting ---------- */
async function runResearch(event) {
  event.preventDefault();
  const question = $("rQuestion").value.trim();
  if (!question) return;
  const button = event.target.querySelector("button");
  if (button.disabled) return;
  const keywords = $("rKeywords").value.trim();
  $("researchDb").hidden = true;
  if (features.judgmentSearch && keywords) {
    api("/api/judgments/search", { keywords }).then((data) => {
      $("researchDb").hidden = false;
      $("researchDb").replaceChildren(el("h2", {}, "Database results"), el("p", { class: "hint" }, `${data.status}. Query: ${data.searched}. Relevance not assessed.`), el("ul", { class: "list" }, ...data.results.map(caseItem)));
    }).catch((e) => {
      $("researchDb").hidden = false;
      $("researchDb").replaceChildren(el("p", { class: "error" }, "Database search failed: " + e.message));
    });
  }
  const brief = `Legal research under Indian law.\nArea: ${$("rArea").value}\nForum: ${$("rForum").value}\nActing for: ${$("rSide").value}\nRelief wanted: ${$("rRelief").value.trim() || "NOT STATED"}\nResearch question: ${question}\nFacts: ${$("rFacts").value.trim() || "NONE GIVEN"}`;
  await stagedReport(button, $("researchOut"), "Legal research report", brief, [
    ["Issues and statutory framework", "Short answer first. Then: research question; material facts; assumptions; each legal issue framed precisely; constitutional provisions, Central and State Acts, rules and notifications that apply, with the ingredients of each provision in a table (ingredient | facts that satisfy it | gap); old and new law where dates matter; jurisdiction, maintainability and limitation."],
    ["Case law", "Issue by issue: Supreme Court authority first, Constitution Bench before smaller benches, then the jurisdictional High Court, then others. For each: what was decided, the ratio as distinct from passing remarks, whether it binds this forum, and how it applies or can be distinguished. Note conflicting lines of authority and any overruling or statutory change you know of."],
    ["Arguments and questions from the Bench", "For each issue: our strongest submissions in the order they should be made; the best case of the other side; our rebuttal; likely questions from the Bench with a short answer to each; concessions that can safely be made and those that must not."],
    ["Strategy and conclusion", "Remedy and forum options compared; procedural roadmap with limitation; interim relief; drafting points and prayers; evidence checklist; missing facts; risks; reasoned conclusion with confidence level (strong / arguable / weak) and why; an exact list of what to verify and in which official source."],
  ], "Search the web for this research question. Prefer India Code, the e-Gazette, Supreme Court, High Court and eCourts websites, then established legal reporting. Report only what the pages show: the current text or amendments of the provisions, recent Supreme Court and High Court decisions on these issues (name, court, date, what was held) and anything overruled or changed. Say clearly if nothing reliable was found.");
}

async function runAnalysis(event) {
  event.preventDefault();
  const facts = $("vFacts").value.trim();
  if (!facts) return;
  const brief = `Full case analysis under Indian law.\nType of case: ${$("vType").value}\nActing for: ${$("vSide").value}\nCourt: ${$("vForum").value.trim() || "NOT PROVIDED"}\nStage: ${$("vStage").value}\nFacts: ${facts}\nEvidence actually available: ${$("vEvidence").value.trim() || "NONE STATED"}\nOther side's version: ${$("vOpponent").value.trim() || "NOT KNOWN"}\nDo not assume any fact or evidence that is not stated. Do not give a percentage chance of success.`;
  await stagedReport(event.target.querySelector("button"), $("analysisOut"), "Full case analysis", brief, [
    ["Case summary and chronology", "Nature of the case; parties and their positions; chronology as a table (date | event | proof | significance); admitted and disputed facts; gaps and contradictions in the story."],
    ["Law, maintainability and limitation", "Points in issue; applicable provisions and the ingredients of each (table: ingredient | facts | proof | gap); leading authorities with what each held; jurisdiction, maintainability, limitation and preliminary objections; old or new criminal law as the dates require."],
    ["Evidence, strengths and weaknesses", "Burden of proof and presumptions; a table (fact to be proved | evidence available | evidence missing | how to obtain | admissibility); electronic evidence certificate if relevant; strengths; weaknesses, stated frankly."],
    ["Opponent's case and courtroom preparation", "The other side's best case; each likely objection with our reply; interim applications open to either side; witness-wise cross-examination questions; examination-in-chief points; likely questions from the court with answers."],
    ["Strategy and final opinion", "Recommended strategy with alternatives; step-by-step action plan with time limits to check; documents to draft; settlement options; worst case and how to limit it; final opinion (strong / arguable / weak) with reasons."],
  ], "Search the web for the law on the points in issue in this case. Prefer India Code, the e-Gazette, Supreme Court, High Court and eCourts websites. Report only what the pages show: recent decisions (name, court, date, what was held) and any amendment or overruling that affects this case. Say clearly if nothing reliable was found.");
}

async function runMoot(event) {
  event.preventDefault();
  const facts = $("mFacts").value.trim();
  if (!facts) return;
  const kind = $("mOutput").value;
  const prompt = `Moot court preparation under Indian law.\nSide: ${$("mSide").value}\nPrepare: ${kind}\n${kind === "Memorial draft" ? "Include cover page, statement of jurisdiction, statement of facts, issues raised, summary of arguments, arguments advanced and prayer. Return only the memorial.\n" : ""}Use only facts in the problem. Mark any authority "UNVERIFIED".\nMoot problem:\n${facts}`;
  await busy(event.target.querySelector("button"), $("mootOut"), async () => showAnswer($("mootOut"), "Moot - " + kind, await askAI("Moot Court", prompt)));
}

let practice = [];
let practiceRun = 0;
let practiceBusy = false;
async function practiceTurn(answer) {
  if (practiceBusy) return false;
  practiceBusy = true;
  const run = practiceRun;
  const log = $("practiceLog");
  const button = $("practiceForm").querySelector("button");
  button.disabled = true;
  if (answer) log.append(bubble("user", answer));
  const waiting = bubble("ai", "The bench is considering…", false);
  log.append(waiting);
  log.scrollTop = log.scrollHeight;
  const prompt = `You are a moot court judge. The student argues for: ${$("mSide").value}.\nMoot problem:\n${$("mFacts").value.trim().slice(0, 12000)}\n\n${answer ? `The student answered: ${answer}\nGive brief feedback (strength, gap, a better answer), then ask exactly ONE new question.` : "Ask exactly ONE opening question. Do not answer it."}`;
  try {
    const reply = await askAI("Moot Court", prompt, historyText(practice.slice(-8), 6000));
    if (run !== practiceRun) return false;
    if (answer) practice.push({ role: "user", text: answer });
    practice.push({ role: "ai", text: reply });
    waiting.replaceWith(bubble("ai", reply, false));
    return true;
  } catch (e) {
    waiting.textContent = "Error: " + e.message;
    waiting.classList.add("error");
    return false;
  } finally {
    if (run === practiceRun) { practiceBusy = false; button.disabled = false; log.scrollTop = log.scrollHeight; }
  }
}

const DETAIL_FIELDS = [
  [/bail/i, ["FIR number and date", "Police station and district", "Sections", "Date of arrest / apprehension", "Stage of investigation", "Earlier bail applications"]],
  [/plaint|civil suit/i, ["Cause of action: date and place", "Valuation and court fee", "Why this court has jurisdiction", "Limitation"]],
  [/written statement|replication|reply$|^reply|rejoinder|counter/i, ["Case number", "Allegations to be answered", "Preliminary objections"]],
  [/appeal|revision/i, ["Impugned order: court, case number, date", "Date certified copy received", "Delay, if any"]],
  [/writ/i, ["Order or action challenged", "Right violated", "Alternative remedy"]],
  [/legal notice/i, ["Recipient name and address", "Amount or demand", "Time given to comply", "Date of notice being replied to"]],
  [/execution/i, ["Suit number and decree date", "Amount due", "Mode of execution"]],
  [/complaint/i, ["Date, time and place of incident", "Sections", "Witnesses", "Police approached on"]],
  [/contract|agreement|nda/i, ["Duration", "Payment", "Termination", "Disputes and jurisdiction"]],
];
function setDetails() {
  const found = DETAIL_FIELDS.find(([re]) => re.test($("dType").value));
  const names = found ? found[1] : ["Case number", "Relevant order and date"];
  $("dDetails").replaceChildren(...names.map((n) => el("label", {}, n, el("input", { "data-detail": n }))));
}

function setForum() {
  const forum = FORUMS.find((f) => f.id === $("dForum").value);
  $("dStep2").hidden = !forum;
  if (!forum) return;
  fill($("dCourt"), forum.courts.map((c) => [c, c]));
  const group = (label, types) => {
    const g = el("optgroup", { label });
    g.append(...types.map((t) => el("option", { value: t }, t)));
    return g;
  };
  $("dType").replaceChildren(group("Common here", forum.first), group("All documents", ALL_DOC_TYPES.filter((t) => !forum.first.includes(t))));
  setDetails();
}

async function runDraft(event) {
  event.preventDefault();
  const facts = $("dFacts").value.trim();
  if (!facts || $("dGenerate").disabled) return;
  const type = $("dType").value;
  const court = $("dCourt").value;
  const language = $("dLanguage").value;
  const format = TEMPLATES.find((t) => t.name === $("dFormat").value);
  const details = [...$("dDetails").querySelectorAll("input")].filter((i) => i.value.trim()).map((i) => `${i.dataset.detail}: ${i.value.trim()}`).join("\n");
  const higher = /Supreme Court|High Court/i.test(court) && /petition|appeal|writ|revision|review/i.test(type);
  const brief = `Document: "${type}" for: ${court}.\nParties: ${$("dParties").value.trim() || "NOT PROVIDED"}\n${details}\nFacts and grounds: ${facts}\nRelief or terms: ${$("dRelief").value.trim() || "NOT PROVIDED"}`;
  const rules = `Rules: Use "# " for main headings and "## " for sub-headings. Use [BRACKETED PLACEHOLDERS] for anything not provided. Never invent facts, sections or cases. Do not cite case law inside the document unless the case is named in the facts above. Output only the document: no disclaimers, notes or commentary.`;
  const draftPrompt = `${brief}\n\nDraft the complete document as an experienced Supreme Court advocate would: correct court heading and case number line, cause title and memo of parties, the exact provision in the title, facts in numbered paragraphs in date order (one fact per paragraph), separate lettered grounds each developed with the legal rule and its application to these facts, jurisdiction, maintainability and limitation paragraphs where the document needs them, interim relief where justified, precise and complete prayers, place, date and signature block. For a deed, contract or notice use the proper clauses of that instrument instead of pleadings.${higher ? " Include a synopsis, a list of dates and events and the questions of law before the petition." : ""}${$("dAffidavit").checked ? " Add a supporting affidavit and verification after the main document." : ""}${$("dIndex").checked ? " Begin with an index and a list of dates and events." : ""}\n${format ? "Follow the structure of this format:\n" + format.body + "\n" : ""}\n${rules}`;
  const button = $("dGenerate");
  const status = $("draftStatus");
  const step = (text) => status.replaceChildren(skeleton(text));
  const options = { language, quality: "high" };
  const notes = [];
  button.disabled = true;
  try {
    step("Step 1 of 3: preparing the draft…");
    let draft = await askAIData("Legal Drafting", draftPrompt, options);
    step("Step 2 of 3: settling the draft as a Senior Advocate would…");
    try {
      const settled = await askAIData("Legal Drafting", `${brief}\n\nBelow is a junior's draft. Settle it as a Senior Advocate before filing: tighten the language, remove repetition, make every ground specific and persuasive, fix the order, add any missing part of the pleading and make the prayers complete. Keep every fact and [PLACEHOLDER]; add no new facts. Return the whole document in full, not a summary.\n\n<<<\n${draft.answer}\n>>>\n\n${rules}`, options);
      // A much shorter or cut-off second version would lose content, so keep the first one then.
      if (!settled.truncated && settled.answer.length > draft.answer.length * 0.7) draft = settled;
      else notes.push("The settling step returned an incomplete version, so this is the first draft.");
    } catch (e) {
      notes.push("The settling step failed (" + e.message + "), so this is the first draft.");
    }
    const body = draft.answer.replace(/^\s*<<<|>>>\s*$/g, "").trim();
    if (draft.truncated) notes.push("The draft reached the length limit, so its end may be missing.");
    step("Step 3 of 3: preparing review notes…");
    let review = "";
    try {
      review = (await askAIData("Legal Drafting", `${brief}\n\nReview the draft below as a Senior Advocate. Give, under short headings: missing information; weak points and likely objections; documents to attach; jurisdiction, limitation, court fee and filing points to verify; authorities that may support the grounds (mark each UNVERIFIED, leave out any you are unsure of).\n\n<<<\n${body.slice(0, 30000)}\n>>>`, options)).answer;
    } catch (e) {
      review = "The review could not be prepared: " + e.message;
    }
    status.replaceChildren();
    openNewDoc(`${type} - ${court}`, mdToHtml(body), { review: "## Review\n\n" + [...notes, review].join("\n\n") });
  } catch (e) {
    status.replaceChildren(el("p", { class: "panel error", role: "alert" }, e.message));
  } finally {
    button.disabled = false;
  }
}

/* ---------- fill blanks ---------- */
let blanks = [];
function showBlanks() {
  blanks = [];
  const walker = document.createTreeWalker($("editor"), NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    for (const m of node.textContent.matchAll(/\[[^\[\]\n]{1,80}\]/g)) blanks.push({ node, start: m.index, text: m[0] });
  }
  if (!blanks.length) { $("aiStatus").textContent = "No [blanks] left in this document."; return; }
  $("blanksList").replaceChildren(...blanks.map((b, i) => {
    const line = (b.node.parentElement.closest("p,li,h1,h2,h3,td,div") || b.node.parentElement).textContent;
    return el("label", {}, b.text.slice(1, -1), el("small", { class: "blank-context" }, line.slice(0, 90)), el("input", { "data-blank": i }));
  }));
  $("blanksPanel").hidden = false;
  $("blanksPanel").scrollIntoView({ block: "start" });
}
function applyBlanks(event) {
  event.preventDefault();
  const values = [...$("blanksList").querySelectorAll("input")].map((i) => i.value.trim());
  if (values.some(Boolean)) {
    snapshot("Before filling blanks");
    let skipped = 0;
    for (let i = blanks.length - 1; i >= 0; i--) { // from the end, so earlier positions stay valid
      const b = blanks[i];
      if (!values[i]) continue;
      if (b.node.isConnected && b.node.textContent.substr(b.start, b.text.length) === b.text) b.node.replaceData(b.start, b.text.length, values[i]);
      else skipped++;
    }
    saveNow();
    $("aiStatus").textContent = skipped ? `${skipped} blank(s) had changed and were not filled. Open Fill blanks again.` : "Blanks filled.";
  }
  $("blanksPanel").hidden = true;
}

/* ---------- templates ---------- */
const CATEGORY_ORDER = ["Supreme Court", "High Courts", "District Courts", "Civil Courts", "Criminal Courts", "Family Courts", "Consumer Forums", "Tribunals", "Company documents", "Contracts", "Agreements", "Property and deeds", "Legal Notices", "Affidavits", "Cheque bounce", "Claims and succession", "Courts (general)", "Other services"];
function categories() {
  const rank = (c) => (CATEGORY_ORDER.indexOf(c) + 1) || CATEGORY_ORDER.length + 1;
  return [...new Set(TEMPLATES.map((t) => t.cat))].sort((a, b) => rank(a) - rank(b));
}
function renderTemplates() {
  const cat = $("tCategory").value;
  $("templateGrid").replaceChildren(...categories().filter((c) => !cat || c === cat).flatMap((c) => [
    el("h2", { class: "group" }, c),
    el("div", { class: "grid" }, ...TEMPLATES.filter((t) => t.cat === c).map((t) => el("button", { class: "tile", type: "button", onclick: () => openNewDoc(t.name, mdToHtml(t.body), { checks: t.checks }) },
      el("strong", {}, t.name)))),
  ]));
}

/* ---------- Bare Acts: one official link for each Act ---------- */
function renderActs() {
  const q = $("actSearch").value.trim().toLowerCase();
  const list = ACTS.filter(([n]) => !q || n.toLowerCase().includes(q));
  $("actList").replaceChildren(...(list.length ? list.map(([name, url]) => el("li", {},
    el("span", { class: "grow" }, name), extLink(url, "Official page"))) : [el("li", {}, "No Act in this list matches.")]));
}

/* ---------- privacy and data ---------- */
function renderDataSummary() {
  $("dataSummary").textContent = `${getDocs().length} saved document(s) on this device.`;
  $("maskToggle").checked = maskOn();
}
function exportData() {
  flushSave();
  const blob = new Blob([JSON.stringify({ app: "NyayaAI", exported: new Date().toISOString(), documents: getDocs() }, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = el("a", { href: url, download: "nyayaai-backup.json" });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  try { localStorage.setItem(BACKUP_KEY, new Date().toISOString()); } catch {}
  $("dataStatus").textContent = "Backup download started.";
}
async function restoreData(event) {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data.documents)) throw new Error();
    const docs = getDocs();
    const have = new Set(docs.map((d) => d.id));
    const incoming = data.documents
      .filter((d) => d && typeof d.title === "string")
      .map((d) => ({ ...d, id: !d.id || have.has(d.id) ? newId() : String(d.id), html: docHtml(d), updated: d.updated || new Date().toISOString() }));
    if (setDocs([...docs, ...incoming])) $("dataStatus").textContent = `${incoming.length} document(s) restored as additional copies.`;
  } catch {
    $("dataStatus").textContent = "That is not a NyayaAI backup file.";
  }
  event.target.value = "";
  renderDataSummary();
}

/* ---------- start ---------- */
function start() {
  $("moduleGrid").replaceChildren(...MODULES.map(([id, icon, name, desc]) => el("a", { class: "tile", href: "#" + id }, el("span", { "aria-hidden": "true" }, icon), el("strong", {}, name), el("small", {}, desc))));
  const courts = [["", "All courts"], ["sc", "Supreme Court of India"], ["allhc", "All High Courts"], ...HIGH_COURTS.map(([id, n]) => [id, n + " High Court"])];
  fill($("cCourt"), courts);
  fill($("dForum"), [["", "Select…"], ...FORUMS.map((f) => [f.id, f.name])]);
  fill($("tCategory"), [["", "All categories"], ...categories().map((c) => [c, c])]);
  $("dFormat").replaceChildren(el("option", { value: "" }, "Standard court format"), ...categories().map((c) => {
    const group = el("optgroup", { label: c });
    group.append(...TEMPLATES.filter((t) => t.cat === c).map((t) => el("option", { value: t.name }, t.name)));
    return group;
  }));
  $("sourceList").replaceChildren(...SOURCES.map(([name, url]) => el("li", {}, el("span", { class: "grow" }, name), extLink(url, "Open"))));
  $("backBtn").addEventListener("click", goBack);
  $("policies").innerHTML = POLICIES;

  $("menuBtn").addEventListener("click", () => setMenu(!$("sidebar").classList.contains("open")));
  $("scrim").addEventListener("click", () => setMenu(false));
  $("sidebar").addEventListener("click", (e) => { if (e.target.closest("a")) setMenu(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") setMenu(false); });
  window.addEventListener("hashchange", route);
  window.addEventListener("pagehide", flushSave);

  $("chatForm").addEventListener("submit", sendChat);
  $("chatInput").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && matchMedia("(pointer:fine)").matches) { e.preventDefault(); $("chatForm").requestSubmit(); } });
  $("newChat").addEventListener("click", clearChat);

  $("researchForm").addEventListener("submit", runResearch);
  $("analysisForm").addEventListener("submit", runAnalysis);
  $("mootForm").addEventListener("submit", runMoot);
  $("practiceStart").addEventListener("click", () => {
    if (!$("mFacts").value.trim()) { $("mFacts").reportValidity(); return; }
    practiceRun++; practiceBusy = false; practice = [];
    $("practiceLog").replaceChildren();
    $("practice").hidden = false;
    $("practice").scrollIntoView();
    practiceTurn("");
  });
  $("practiceForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const answer = $("practiceInput").value.trim();
    if (!answer || practiceBusy) return;
    $("practiceInput").value = "";
    if (!(await practiceTurn(answer)) && !$("practiceInput").value) $("practiceInput").value = answer;
  });
  $("practiceEnd").addEventListener("click", () => { practiceRun++; practiceBusy = false; practice = []; $("practice").hidden = true; $("practiceForm").querySelector("button").disabled = false; });

  $("dForum").addEventListener("change", setForum);
  $("dType").addEventListener("change", setDetails);
  $("fillBlanks").addEventListener("click", showBlanks);
  $("blanksPanel").addEventListener("submit", applyBlanks);
  $("blanksClose").addEventListener("click", () => ($("blanksPanel").hidden = true));
  $("draftForm").addEventListener("submit", runDraft);
  $("dBlank").addEventListener("click", () => openNewDoc(`${$("dType").value} - ${$("dCourt").value}`, `<h1>${esc($("dCourt").value)}</h1><h2>${esc($("dType").value)}</h2><p><br></p>`));

  document.addEventListener("selectionchange", rememberSelection);
  $("toolbar").addEventListener("mousedown", (e) => e.preventDefault());
  $("toolbar").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) toolbarAction(b); });
  document.querySelectorAll("[data-ai]").forEach((b) => {
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", () => editorAI(b.dataset.ai, b));
  });
  $("aiAccept").addEventListener("click", acceptAI);
  $("aiDiscard").addEventListener("click", discardAI);
  $("editor").addEventListener("input", scheduleSave);
  $("editor").addEventListener("paste", (e) => { e.preventDefault(); document.execCommand("insertText", false, e.clipboardData.getData("text/plain")); });
  $("editor").addEventListener("drop", (e) => e.preventDefault());
  $("docTitle").addEventListener("input", scheduleSave);
  $("saveDoc").addEventListener("click", saveNow);
  $("saveVersion").addEventListener("click", () => { snapshot("Saved version"); $("saveStatus").textContent = "Version saved."; });
  $("printDoc").addEventListener("click", () => { saveNow(); printHtml($("editor").innerHTML); });
  $("reviewDoc").addEventListener("click", () => { saveNow(); $("vFacts").value = htmlToText($("editor").innerHTML); go("analysis"); });
  $("newDoc").addEventListener("click", () => openNewDoc("Untitled document", "<p><br></p>"));
  let searchTimer = null;
  $("docSearch").addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { docsShown = DOCS_PER_PAGE; renderDocs(); }, 200);
  });
  $("docMore").addEventListener("click", () => { docsShown += DOCS_PER_PAGE; renderDocs(); });

  $("citeForm").addEventListener("submit", findCase);
  $("caseSummary").addEventListener("click", summariseCase);
  $("caseSave").addEventListener("click", () => openNewDoc(openCase.title, caseHtml()));
  $("casePrint").addEventListener("click", () => printHtml(caseHtml()));
  $("caseClose").addEventListener("click", () => { openCase = null; $("reader").hidden = true; });

  $("actSearch").addEventListener("input", renderActs);
  $("tCategory").addEventListener("change", renderTemplates);

  $("exportData").addEventListener("click", exportData);
  $("importData").addEventListener("change", restoreData);
  $("wipeDocs").addEventListener("click", () => {
    if (!confirm("Delete ALL saved documents and versions on this device? This cannot be undone.")) return;
    clearTimeout(saveTimer); saveTimer = null; currentId = null;
    localStorage.removeItem(DOC_KEY);
    $("dataStatus").textContent = "All documents deleted.";
    renderDataSummary();
  });
  $("wipeChat").addEventListener("click", () => { clearChat(); $("dataStatus").textContent = "Chat cleared."; });
  $("maskToggle").addEventListener("change", () => {
    try { localStorage.setItem(MASK_KEY, $("maskToggle").checked ? "on" : "off"); } catch {}
    $("dataStatus").textContent = $("maskToggle").checked ? "Personal details will be hidden before sending." : "Personal details will be sent as typed.";
  });
  $("wipeAll").addEventListener("click", () => {
    if (!confirm("Delete ALL NyayaAI data on this device (documents, chat, settings)? This cannot be undone.")) return;
    clearTimeout(saveTimer); saveTimer = null; currentId = null;
    try {
      for (const key of Object.keys(localStorage).filter((k) => k.startsWith("nyayaai_"))) localStorage.removeItem(key);
      sessionStorage.removeItem("nyayaai_open");
    } catch {}
    try { indexedDB.deleteDatabase("nyayaai_acts"); } catch {} // Act text stored by an earlier version
    clearChat();
    renderDataSummary();
    $("dataStatus").textContent = "All NyayaAI data on this device was deleted.";
  });
  $("copyEmail").addEventListener("click", () => copyText("nyayaai.support@gmail.com", $("copyEmail")));

  renderTemplates();
  renderActs();
  loadChat();
  route();
  checkHealth();
}
start();
