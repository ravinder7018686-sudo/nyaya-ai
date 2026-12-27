"use strict";

const API_BASE = "https://mute-glade-dd87nyayaai-api.ravinder7018686.workers.dev";
const DOC_KEY = "nyayaai_docs"; // same key as the earlier version, so saved documents carry over
const CHAT_KEY = "nyayaai_chat";
const AI_TIMEOUT = 110000; // the server gives up after 90 seconds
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
    .replace(/\{\{\s*fn:\s*([^{}]+?)\s*\}\}/gi, "<sup>$1</sup>")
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
    if (!line || /^(-{3,}|\*{3,}|_{3,})$/.test(line)) { flush(); continue; }
    if (/^\[PAGE BREAK\]$/i.test(line)) { flush(); out.push("<hr>"); continue; }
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

const ALLOWED = new Set(["P", "DIV", "H1", "H2", "H3", "UL", "OL", "LI", "B", "STRONG", "I", "EM", "U", "BR", "HR", "SUP", "TABLE", "TBODY", "THEAD", "TR", "TD", "TH"]);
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
    if (name === "HR") return "\n[PAGE BREAK]\n\n";
    if (name === "SUP") return `{{fn: ${inner}}}`;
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

async function api(path, body, timeout = AI_TIMEOUT, signal) {
  const controller = new AbortController();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", () => controller.abort(), { once: true });
  }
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
    if (e.name === "AbortError") throw new Error(signal && signal.aborted ? "Cancelled." : "The request timed out. Try again with shorter input.");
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
  // An older server may ignore "context", so put it inside the prompt for it.
  if (context && !features.context) {
    prompt = `Earlier conversation:\n${context}\n\nCurrent request:\n${prompt}`;
    context = "";
  }
  if (prompt.length > PROMPT_MAX * 2) throw new Error("The text is too long. Shorten it or work on one part at a time.");
  const mask = maskOn() ? createMask() : null;
  const body = { task, language, prompt: mask ? mask.hide(prompt) : prompt, context: mask ? mask.hide(context) : context };
  if (options.quality) body.quality = options.quality;
  if (options.web) body.web = true;
  const data = await api("/api/ai", body, AI_TIMEOUT, options.signal);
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
  } catch {
    features = {};
  }
  $("chatWebWrap").hidden = !features.webSearch;
  $("webNote").textContent = features.webSearch
    ? "A final step searches the web for the latest position and lists the pages it used."
    : "Answers are written by AI and are not verified. Cases named are checked against the Supreme Court record; read the judgment before relying on any of them.";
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
      el("button", { class: "btn light", type: "button", onclick: () => printHtml(mdToHtml("# " + title + "\n\n" + text)) }, "Print / PDF"),
      el("button", { class: "btn light", type: "button", onclick: () => downloadDocx(title, mdToHtml("# " + title + "\n\n" + text)) }, "Word (.docx)"))));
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
const TITLES = Object.fromEntries([["home", "Home"], ...MODULES.map((m) => [m[0], m[2]]), ["editor", "Editor"], ["policies", "Legal Policies"], ["contact", "Contact Us"], ["privacy", "Privacy & Data Controls"], ["about", "About NyayaAI"], ["install", "Install the app"]]);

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
  if (name === "citations") loadIndex();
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
    const web = features.webSearch && $("chatWeb").checked;
    const data = await askAIData("Legal Assistant", `${prompt}\n\n(Give the direct answer first, then the legal basis with Act and section, the exceptions, and what should be checked. If something is uncertain or may have changed, say so. ${CASE_LINE})`, { context, quality: "high", web });
    if (run !== chatRun) return;
    const cases = new Map();
    let answer = takeCases(data.answer, cases);
    if (data.truncated) answer += "\n\n[Output reached the length limit. Ask for the remaining part.]";
    if (cases.size) {
      await loadIndex();
      answer += "\n\n" + checkedList(cases).markdown;
    }
    if (web && data.sources && data.sources.length) answer += "\n\n## Pages used by the web search\n\n" + data.sources.map((x) => `- ${x.title}`).join("\n");
    if (run !== chatRun) return;
    chat.push({ role: "user", text: prompt }, { role: "ai", text: answer });
    keepChat();
    renderChat();
    if (web) {
      const box = el("div");
      showWeb(box, data, "Web sources");
      $("messages").append(box);
      $("messages").scrollTop = $("messages").scrollHeight;
    }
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

/* ---------- moot practice ---------- */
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
  [/plaint|^suit|civil suit/i, ["Cause of action: date and place", "Valuation and court fee", "Why this court has jurisdiction", "Limitation"]],
  [/written statement|replication|^reply|rejoinder|counter|statement of defence/i, ["Case number", "Allegations to be answered", "Preliminary objections"]],
  [/appeal|revision/i, ["Impugned order: court, case number, date", "Date certified copy received", "Delay, if any"]],
  [/writ/i, ["Order or action challenged", "Right violated", "Alternative remedy"]],
  [/legal notice/i, ["Recipient name and address", "Amount or demand", "Time given to comply", "Date of notice being replied to"]],
  [/execution/i, ["Case number and decree date", "Amount due", "Mode of execution"]],
  [/complaint/i, ["Date, time and place of incident", "Sections", "Witnesses", "Police approached on"]],
  [/agreement|deed|contract|nda|lease/i, ["Duration", "Payment", "Termination", "Disputes and jurisdiction"]],
];
function setDetails() {
  const found = DETAIL_FIELDS.find(([re]) => re.test($("dType").value));
  const names = found ? found[1] : ["Case number", "Relevant order and date"];
  $("dDetails").replaceChildren(...names.map((n) => el("label", {}, n, el("input", { "data-detail": n }))));
}

const otherHighCourt = () => $("dCourt").value.startsWith("High Court: ");
/* Templates that belong to the chosen court level, and to no other. */
function forumTemplates(forumId) {
  return TEMPLATES.filter((t) => t.forums.includes(forumId) && !(otherHighCourt() && /H\.P\./.test(t.name)));
}
function grouped(list) {
  return categories().map((c) => [c, list.filter((t) => t.cat === c)]).filter((x) => x[1].length).map(([label, items]) => {
    const g = el("optgroup", { label });
    g.append(...items.map((t) => el("option", { value: t.name }, t.name)));
    return g;
  });
}
function setDocuments() {
  const list = forumTemplates($("dForum").value);
  const before = $("dType").value;
  $("dType").replaceChildren(...grouped(list));
  if (list.some((t) => t.name === before)) $("dType").value = before;
  $("dFormat").replaceChildren(...grouped(list), el("option", { value: "" }, "No fixed format - AI decides"));
  setType();
}
function setType() {
  $("dFormat").value = $("dType").value;
  setDetails();
}
function setCourt() {
  $("dCustomWrap").hidden = $("dCourt").value !== CUSTOM_COURT;
}
function setForum() {
  const forum = FORUMS.find((f) => f.id === $("dForum").value);
  $("dStep2").hidden = !forum;
  if (!forum) return;
  fill($("dCourt"), [...forum.courts, ...(forum.id === "sc" || forum.id === "private" ? [] : [CUSTOM_COURT])].map((c) => [c, c]));
  $("dPlace").hidden = !forum.place;
  setCourt();
  setDocuments();
}
function setDistrict() {
  const division = HP_STATIONS.find((d) => d[0] === $("dDistrict").value);
  const outside = $("dDistrict").value === "outside";
  $("dStationWrap").hidden = !division;
  $("dTownWrap").hidden = !outside;
  fill($("dStation"), division ? division[1].map((x) => [x, x]) : []);
}
const stationName = () => {
  const forum = FORUMS.find((f) => f.id === $("dForum").value);
  if (!forum || !forum.place) return "";
  if ($("dDistrict").value === "outside") return $("dTown").value.trim();
  return $("dDistrict").value ? $("dStation").value + ", Himachal Pradesh" : "";
};
const courtName = () => ($("dCourt").value === CUSTOM_COURT ? $("dCustom").value.trim() || "[NAME OF COURT]" : $("dCourt").value);
const courtLine = () => [courtName(), stationName()].filter(Boolean).join(", ");

/* Put the chosen court into the heading of a format. Letters, deeds and affidavits keep their own heading. */
function withCourt(body) {
  if (!/^# (IN THE|BEFORE) /.test(body)) return body;
  const court = courtName().replace(/^High Court: (.*)$/, "High Court of $1");
  const lead = /^(Court of|Supreme Court|High Court)/.test(court) ? "IN THE " : "BEFORE THE ";
  const station = stationName() || (FORUMS.find((f) => f.id === $("dForum").value) || {}).place ? stationName() || "[PLACE]" : "";
  let out = body.replace(/^# .*/, "# " + lead + [court, station].filter(Boolean).join(", ").toUpperCase());
  if (otherHighCourt()) out = out.replace(/State of (H\.P\.|Himachal Pradesh)/gi, "State of [STATE]");
  return out;
}

function useFormat() {
  const format = TEMPLATES.find((t) => t.name === ($("dFormat").value || $("dType").value));
  if (!format) return;
  openNewDoc(`${format.name} - ${courtLine()}`.slice(0, 150), mdToHtml(withCourt(format.body)), { checks: format.checks });
}

async function runDraft(event) {
  event.preventDefault();
  const facts = $("dFacts").value.trim();
  if (!facts || $("dGenerate").disabled) return;
  const type = $("dType").value;
  const court = courtLine();
  const language = $("dLanguage").value;
  const format = TEMPLATES.find((t) => t.name === $("dFormat").value);
  const details = [...$("dDetails").querySelectorAll("input")].filter((i) => i.value.trim()).map((i) => `${i.dataset.detail}: ${i.value.trim()}`).join("\n");
  const higher = /Supreme Court|High Court/i.test(court) && /petition|appeal|writ|revision|review/i.test(type);
  const brief = `Document: "${type}" for: ${court}.\nParties: ${$("dParties").value.trim() || "NOT PROVIDED"}\n${details}\nFacts and grounds: ${facts}\nRelief or terms: ${$("dRelief").value.trim() || "NOT PROVIDED"}`;
  const rules = `Rules: Use "# " for main headings and "## " for sub-headings. Use [BRACKETED PLACEHOLDERS] for anything not provided. Never invent facts, sections or cases. Do not cite case law inside the document unless the case is named in the facts above. Output only the document: no disclaimers, notes or commentary.`;
  const draftPrompt = `${brief}\n\nDraft the complete document as an experienced advocate of this court would: correct court heading and case number line, cause title and memo of parties, the exact provision in the title, facts in numbered paragraphs in date order (one fact per paragraph), separate lettered grounds each developed with the legal rule and its application to these facts, jurisdiction, maintainability and limitation paragraphs where the document needs them, interim relief where justified, precise and complete prayers, place, date and signature block. For a deed, contract, notice or letter use the proper clauses of that instrument instead of pleadings.${higher ? " Include a synopsis, a list of dates and events and the questions of law before the petition." : ""}${$("dAffidavit").checked ? " Add a supporting affidavit and verification after the main document." : ""}${$("dIndex").checked ? " Begin with an index and a list of dates and events." : ""}\n${format ? "Follow the structure of this format:\n" + withCourt(format.body) + "\n" : ""}\n${rules}`;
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
    openNewDoc(`${type} - ${court}`.slice(0, 150), mdToHtml(body), { review: "## Review\n\n" + [...notes, review].join("\n\n") });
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
const CATEGORY_ORDER = ["Supreme Court", "High Courts", "District Courts", "Civil Courts", "Criminal Courts", "Family Courts", "Consumer Forums", "Revenue Courts", "Tribunals", "Lok Adalat and arbitration", "Police and authorities", "Legal Notices", "Affidavits", "Cheque bounce", "Claims and succession", "Property and deeds", "Agreements", "Contracts", "Company documents", "Courts (general)", "Other services"];
const CATEGORY_LABELS = { "Courts (general)": "All courts", "Other services": "Opinions, RTI and more" };
function categories() {
  const rank = (c) => (CATEGORY_ORDER.indexOf(c) + 1) || CATEGORY_ORDER.length + 1;
  return [...new Set(TEMPLATES.map((t) => t.cat))].sort((a, b) => rank(a) - rank(b));
}
const catLabel = (c) => CATEGORY_LABELS[c] || c;
function renderTemplates() {
  const cat = $("tCategory").value;
  const words = $("tSearch").value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = TEMPLATES.filter((t) => (!cat || t.cat === cat) && words.every((w) => (t.name + " " + t.cat).toLowerCase().includes(w)));
  $("tCount").textContent = `${TEMPLATES.length} templates in total${shown.length === TEMPLATES.length ? "" : " · showing " + shown.length}`;
  $("templateGrid").replaceChildren(...categories().flatMap((c) => {
    const items = shown.filter((t) => t.cat === c);
    if (!items.length) return [];
    return [
      el("h2", { class: "group" }, `${catLabel(c)} (${items.length})`),
      el("div", { class: "grid" }, ...items.map((t) => el("button", { class: "tile", type: "button", onclick: () => openNewDoc(t.name, mdToHtml(t.body), { checks: t.checks }) },
        el("strong", {}, t.name)))),
    ];
  }));
  if (!shown.length) $("templateGrid").replaceChildren(el("p", { class: "panel" }, "No template matches. Try fewer words or choose All categories."));
}

/* ---------- privacy and data ---------- */
function renderDataSummary() {
  $("dataSummary").textContent = `${getDocs().length} saved document(s) and ${getResearch().length} saved research on this device.`;
  $("maskToggle").checked = maskOn();
}
function exportData() {
  flushSave();
  const blob = new Blob([JSON.stringify({ app: "NyayaAI", exported: new Date().toISOString(), documents: getDocs(), research: getResearch() }, null, 2)], { type: "application/json" });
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
    const research = getResearch();
    const known = new Set(research.map((r) => r.id));
    const older = (Array.isArray(data.research) ? data.research : []).filter((r) => r && typeof r.title === "string" && typeof r.markdown === "string" && !known.has(r.id));
    if (older.length) { setResearch([...research, ...older]); renderHistory(); }
    if (setDocs([...docs, ...incoming])) $("dataStatus").textContent = `${incoming.length} document(s) restored as additional copies${older.length ? ", and " + older.length + " saved research" : ""}.`;
  } catch {
    $("dataStatus").textContent = "That is not a NyayaAI backup file.";
  }
  event.target.value = "";
  renderDataSummary();
}

/* ---------- installing as an app ---------- */
let installPrompt = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installPrompt = e;
  $("installBtn").hidden = false;
});
window.addEventListener("appinstalled", () => { installPrompt = null; $("installBtn").hidden = true; $("installNote").textContent = "NyayaAI is installed."; });
async function installApp() {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  $("installBtn").hidden = true;
}

/* ---------- start ---------- */
const checkboxes = (values) => values.map((v) => el("label", { class: "chip" }, el("input", { type: "checkbox", value: v }), v));
function start() {
  $("moduleGrid").replaceChildren(...MODULES.map(([id, icon, name, desc]) => el("a", { class: "tile", href: "#" + id }, el("span", { "aria-hidden": "true" }, icon), el("strong", {}, name), el("small", {}, desc))));
  fill($("dForum"), [["", "Select…"], ...FORUMS.map((f) => [f.id, f.name])]);
  fill($("dDistrict"), [["", "Select district"], ...HP_STATIONS.map((d) => [d[0], d[0]]), ["outside", "Outside Himachal Pradesh"]]);
  fill($("tCategory"), [["", "All categories"], ...categories().map((c) => [c, catLabel(c)])]);
  fill($("rArea"), AREAS.map((a) => [a, a]));
  fill($("rForum"), JURISDICTIONS.map((a) => [a, a]));
  $("rRoles").replaceChildren(...checkboxes(ROLES.map((r) => r[0])));
  $("rPurposes").replaceChildren(...checkboxes(PURPOSES));
  $("rTypes").replaceChildren(...checkboxes(RESEARCH_TYPES));
  $("rFilters").replaceChildren(...FILTERS.map(([id, label]) => el("label", {}, label, el("input", { id }))));
  $("sourceList").replaceChildren(...SOURCES.map(([name, url]) => el("li", {}, el("span", { class: "grow" }, name), extLink(url, "Open"))));
  $("backBtn").addEventListener("click", goBack);
  $("policies").innerHTML = POLICIES;
  $("rLanguage").value = $("language").value;
  $("language").addEventListener("change", () => ($("rLanguage").value = $("language").value));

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
  $("dType").addEventListener("change", setType);
  $("dCourt").addEventListener("change", () => { setCourt(); setDocuments(); });
  $("dDistrict").addEventListener("change", setDistrict);
  $("dUseFormat").addEventListener("click", useFormat);
  $("fillBlanks").addEventListener("click", showBlanks);
  $("blanksPanel").addEventListener("submit", applyBlanks);
  $("blanksClose").addEventListener("click", () => ($("blanksPanel").hidden = true));
  $("draftForm").addEventListener("submit", runDraft);
  $("dBlank").addEventListener("click", () => openNewDoc(`${$("dType").value} - ${courtLine()}`.slice(0, 150), `<h1>${esc(courtLine())}</h1><h2>${esc($("dType").value)}</h2><p><br></p>`));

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
  $("wordDoc").addEventListener("click", () => { saveNow(); downloadDocx($("docTitle").value, $("editor").innerHTML); });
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
  $("caseClose").addEventListener("click", () => { openCase = openRecord = null; pdfRun++; $("readerPages").replaceChildren(); $("reader").hidden = true; });

  $("tCategory").addEventListener("change", renderTemplates);
  $("tSearch").addEventListener("input", renderTemplates);
  $("followForm").addEventListener("submit", followUpResearch);
  $("clearFilters").addEventListener("click", () => FILTERS.forEach(([id]) => ($(id).value = "")));
  $("installBtn").addEventListener("click", installApp);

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
  renderHistory();
  loadChat();
  route();
  checkHealth();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  if (matchMedia("(display-mode: standalone)").matches) $("installNote").textContent = "You are using the installed app.";
}
start();
