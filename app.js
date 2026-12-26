"use strict";

const API_BASE = "https://mute-glade-dd87nyayaai-api.ravinder7018686.workers.dev";
const DOC_KEY = "nyayaai_docs"; // same key as the earlier version, so saved documents carry over
const CHAT_KEY = "nyayaai_chat";
const AI_TIMEOUT = 75000;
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
    if (!res.ok || data.success === false) throw new Error(data.error || `Request failed (HTTP ${res.status}).`);
    return data;
  } catch (e) {
    if (e.name === "AbortError") throw new Error("The request timed out. Try again with shorter input.");
    if (e instanceof TypeError) throw new Error("Could not reach the server. Check your internet connection.");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

async function askAI(task, prompt, context = "", language = $("language").value) {
  // Workers before 10.0 may ignore "context", so put it inside the prompt for them.
  if (context && !features.context) {
    prompt = `Earlier conversation:\n${context}\n\nCurrent request:\n${prompt}`;
    context = "";
  }
  if (prompt.length > PROMPT_MAX * 2) throw new Error("The text is too long. Shorten it or work on one part at a time.");
  const data = await api("/api/ai", { task, language, prompt, context });
  if (typeof data.answer !== "string" || !data.answer.trim()) throw new Error("The server returned no answer.");
  return data.answer + (data.truncated ? "\n\n[Output reached the length limit. Ask for the remaining part.]" : "");
}

async function checkHealth() {
  try {
    const data = await api("/api/health", undefined, 15000);
    features = data.features || {};
    $("apiStatus").textContent = data.status === "online" ? `API online${data.version ? " · Worker " + data.version : ""}` : "API reports a problem";
  } catch {
    $("apiStatus").textContent = "API unavailable";
  }
  $("rKeywordsWrap").hidden = !features.judgmentSearch;
}

/* Disable a form's submit button and show progress while an async job runs. */
async function busy(button, output, job) {
  if (button.disabled) return;
  button.disabled = true;
  output.replaceChildren(el("p", { class: "status" }, "Working… this can take up to a minute."));
  try {
    await job();
  } catch (e) {
    output.replaceChildren(el("p", { class: "panel error", role: "alert" }, e.message));
  } finally {
    button.disabled = false;
  }
}

function showAnswer(target, title, text) {
  const copy = el("button", { class: "btn light", type: "button" }, "Copy");
  copy.addEventListener("click", () => copyText(text, copy));
  const body = el("div", { class: "prose answer" });
  body.innerHTML = mdToHtml(text);
  target.replaceChildren(el("article", { class: "output" },
    el("p", {}, el("span", { class: "badge" }, "AI-GENERATED · NOT VERIFIED")),
    body,
    el("div", { class: "row" },
      el("button", { class: "btn", type: "button", onclick: () => openNewDoc(title, mdToHtml(text)) }, "Save and open in editor"),
      copy,
      el("button", { class: "btn light", type: "button", onclick: () => printHtml(mdToHtml("# " + title + "\n\n" + text)) }, "Print / PDF"))));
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

function renderDocs() {
  const q = $("docSearch").value.trim().toLowerCase();
  const docs = getDocs().filter((d) => !q || (d.title + " " + (d.content || "")).toLowerCase().includes(q))
    .sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
  if (!docs.length) return $("docList").replaceChildren(el("li", {}, q ? "No document matches." : "No saved documents yet."));
  $("docList").replaceChildren(...docs.map((d) => el("li", {},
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

async function findCase(event) {
  event.preventDefault();
  const query = $("cQuery").value.trim();
  const out = $("citeOut");
  if (!query) return out.replaceChildren(el("p", { class: "panel error" }, "Type a case name or citation."));
  const format = citationFormat(query);
  const hint = format ? el("p", { class: "hint" }, `Citation format: ${format}. A recognised format does not show that the case exists.`) : null;
  if (!features.judgmentSearch) {
    const q = [query, $("cYear").value.trim()].filter(Boolean).join(" ");
    return out.replaceChildren(el("div", { class: "panel" },
      el("span", { class: "badge none" }, "NOT SEARCHED — NO DATABASE CONNECTED"),
      el("p", {}, "To read this case here: open one of these sites, download the judgment PDF, then choose it below."),
      hint,
      el("div", { class: "row" },
        el("a", { class: "btn", href: "https://indiankanoon.org/search/?formInput=" + encodeURIComponent(q), target: "_blank", rel: "noopener" }, "Search Indian Kanoon"),
        el("a", { class: "btn light", href: "https://digiscr.sci.gov.in/", target: "_blank", rel: "noopener" }, "Supreme Court Reports"),
        el("a", { class: "btn light", href: "https://highcourt.hp.gov.in/", target: "_blank", rel: "noopener" }, "H.P. High Court"))));
  }
  let court = $("cCourt").value;
  if (NO_DB_FILTER.includes(court)) court = "allhc";
  await busy($("citeForm").querySelector("button"), out, async () => {
    const data = await api("/api/citation/check", { [format ? "citation" : "title"]: query, court, year: $("cYear").value.trim() });
    out.replaceChildren(el("div", { class: "panel" },
      el("span", { class: STATUS_CLASS(data.status) }, data.status),
      el("p", { class: "hint" }, `${data.source}. Powered by IKanoon. Query: ${data.searched}. ${data.note}`),
      hint,
      el("ul", { class: "list" }, ...data.candidates.map(caseItem))));
  });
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
    const answer = await askAI("Case Summary", prompt);
    if (current !== openCase) return;
    showAnswer($("summaryOut"), "Case summary - " + current.title, answer);
    if (long) $("summaryOut").prepend(el("p", { class: "banner" }, "The judgment is long, so the middle part was not sent. Read the full text before relying on this."));
  });
}

async function importCase(event) {
  event.preventDefault();
  const status = $("caseStatus");
  const file = $("caseFile").files[0];
  const pasted = $("casePaste").value.trim();
  if (!file && !pasted) { status.textContent = "Choose a file or paste the text."; return; }
  try {
    status.textContent = "Reading…";
    const text = file ? await readFile(file) : pasted;
    showCase(file ? file.name.replace(/\.(pdf|txt)$/i, "") : $("caseName").value.trim() || "Judgment", text.trim(), file ? "file added by you: " + file.name : "text pasted by you");
    $("caseImport").reset();
  } catch (e) {
    status.textContent = e.message;
  }
}

/* ---------- reading PDF and text files on the device ---------- */
const PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@5.4.530/legacy/build/";
let pdfLibrary = null;
async function readFile(file) {
  if (file.size > 25e6) throw new Error("The file is larger than 25 MB.");
  if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") return file.text();
  let lib;
  try {
    pdfLibrary = pdfLibrary || import(PDFJS + "pdf.min.mjs");
    lib = await pdfLibrary;
  } catch {
    pdfLibrary = null;
    throw new Error("Could not load the PDF reader. Check your internet connection, or paste the text instead.");
  }
  lib.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.mjs";
  let pdf;
  try { pdf = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise; }
  catch { throw new Error("This PDF could not be opened. It may be damaged or password protected."); }
  const pages = [];
  for (let i = 1; i <= Math.min(pdf.numPages, 800); i++) {
    const content = await (await pdf.getPage(i)).getTextContent();
    pages.push(content.items.map((item) => (item.str || "") + (item.hasEOL ? "\n" : "")).join(""));
  }
  const text = pages.join("\n\n");
  if (!text.trim()) throw new Error("This PDF is a scanned image with no readable text.");
  return text;
}

/* ---------- reports prepared in parts ---------- */
const RULES = "Write as a senior Indian advocate: precise, issue-wise, applying the law to these facts, not general notes. Never invent facts, evidence, cases, citations or quotations; if you are not sure a case exists, leave it out. Mark every case UNVERIFIED. BNS, BNSS and BSA apply from 1 July 2024; say where IPC, CrPC or the Evidence Act still apply. No URLs. For every case you name, add at the very end a separate line: CASE: case name | year";

async function stagedReport(button, out, title, brief, parts) {
  if (button.disabled) return;
  const done = [];
  const cases = new Set();
  const body = el("div", { class: "prose answer" });
  const state = el("p", { class: "status" });
  const extra = el("div");
  out.replaceChildren(el("article", { class: "output" }, el("p", {}, el("span", { class: "badge" }, "AI-GENERATED · NOT VERIFIED")), body, state, extra));
  const run = async () => {
    button.disabled = true;
    extra.replaceChildren();
    state.className = "status";
    let error = null;
    while (done.length < parts.length) {
      const [heading, task] = parts[done.length];
      state.textContent = `Preparing part ${done.length + 1} of ${parts.length}: ${heading}…`;
      const earlier = done.join("\n\n").slice(-7000);
      try {
        const answer = await askAI(title, `${brief}\n\n${earlier ? "Earlier parts of this report (do not repeat them):\n" + earlier + "\n\n" : ""}Now write ONLY this part, "${heading}":\n${task}\n\n${RULES}`);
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
    ["Issues and statutory framework", "Short answer first. Then: research question; material facts; assumptions; each legal issue framed precisely; applicable Acts and sections with the ingredients of each provision in a table (ingredient | facts that satisfy it | gap); jurisdiction, maintainability and limitation."],
    ["Case law and arguments", "Issue by issue: legal principle; leading authorities with what each held and how it applies or can be distinguished; strongest arguments for each side; counterarguments and replies."],
    ["Strategy and conclusion", "Procedural roadmap; drafting points and prayers; evidence checklist; missing facts; risks; research findings; reasoned conclusion with confidence level (strong / arguable / weak) and why; what must be verified before filing."],
  ]);
}

async function runAnalysis(event) {
  event.preventDefault();
  const facts = $("vFacts").value.trim();
  if (!facts) return;
  const brief = `Full case analysis under Indian law.\nType of case: ${$("vType").value}\nActing for: ${$("vSide").value}\nCourt: ${$("vForum").value.trim() || "NOT PROVIDED"}\nStage: ${$("vStage").value}\nFacts: ${facts}\nEvidence actually available: ${$("vEvidence").value.trim() || "NONE STATED"}\nOther side's version: ${$("vOpponent").value.trim() || "NOT KNOWN"}\nDo not assume any fact or evidence that is not stated. Do not give a percentage chance of success.`;
  await stagedReport(event.target.querySelector("button"), $("analysisOut"), "Full case analysis", brief, [
    ["Case summary and law", "Nature of the case; parties; chronology as a table (date | event); points in issue; applicable provisions and what each requires; jurisdiction, maintainability and limitation."],
    ["Strengths, weaknesses and evidence", "Strengths; weaknesses; burden of proof; a table (fact to be proved | evidence available | evidence missing | how to obtain); missing facts and missing documents; admissibility problems."],
    ["Opponent's case and procedure", "Likely arguments and objections of the other side with the reply to each; procedural issues; interim applications open to either side; cross-examination points for important witnesses."],
    ["Strategy and final opinion", "Recommended strategy; step-by-step next actions with timelines to check; documents to draft; settlement or alternative options; risks; suggested improvements; final review opinion (strong / arguable / weak) with reasons."],
  ]);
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
  if (!facts) return;
  const type = $("dType").value;
  const court = $("dCourt").value;
  const marker = "=====REVIEW=====";
  const format = TEMPLATES.find((t) => t.name === $("dFormat").value);
  const details = [...$("dDetails").querySelectorAll("input")].filter((i) => i.value.trim()).map((i) => `${i.dataset.detail}: ${i.value.trim()}`).join("\n");
  const prompt = `Draft a complete, detailed "${type}" for: ${court}.\nParties: ${$("dParties").value.trim() || "NOT PROVIDED"}\n${details}\nFacts and grounds: ${facts}\nRelief or terms: ${$("dRelief").value.trim() || "NOT PROVIDED"}\n\nDraft as an experienced Indian court lawyer: correct court heading and case number line, cause title, the exact provision in the title, facts in numbered paragraphs in date order, separate lettered grounds, jurisdiction and limitation paragraphs where the document needs them, precise prayer, place, date and signature block.${$("dAffidavit").checked ? " Add a supporting affidavit and verification after the main document." : ""}${$("dIndex").checked ? " Begin with an index and a list of dates and events." : ""}\n${format ? "Follow the structure of this format:\n" + format.body + "\n" : ""}\nOutput the document first, using "# " for main headings and "## " for sub-headings. Use [BRACKETED PLACEHOLDERS] for anything not provided. Never invent facts, sections or cases. No disclaimers or notes inside the document.\nThen output a line containing only ${marker}\nAfter it, give a review: missing information, weaknesses, documents to attach, and jurisdiction, limitation and filing points to verify.`;
  await busy($("dGenerate"), $("draftStatus"), async () => {
    const answer = await askAI("Legal Drafting", prompt, "", $("dLanguage").value);
    const [body, ...rest] = answer.split(marker);
    const review = rest.join("\n").trim() || "The AI did not separate its review. Read the whole document and remove any notes before using it.";
    $("draftStatus").replaceChildren();
    openNewDoc(`${type} - ${court}`, mdToHtml(body.trim()), { review: "## Review\n\n" + review });
  });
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
function renderTemplates() {
  const q = $("tSearch").value.trim().toLowerCase();
  const cat = $("tCategory").value;
  const list = TEMPLATES.filter((t) => (!cat || t.cat === cat) && (!q || (t.name + " " + t.cat + " " + t.body).toLowerCase().includes(q)));
  $("templateGrid").replaceChildren(...(list.length ? list.map((t) => el("button", { class: "tile", type: "button", onclick: () => openNewDoc(t.name, mdToHtml(t.body), { checks: t.checks }) },
    el("strong", {}, t.name), el("small", {}, t.cat))) : [el("p", {}, "No template matches.")]));
}

/* ---------- Bare Acts ---------- */
function renderActs() {
  const q = $("actSearch").value.trim().toLowerCase();
  const list = ACTS.filter(([n]) => !q || n.toLowerCase().includes(q));
  $("actList").replaceChildren(...(list.length ? list.map(([name, url]) => el("li", {},
    el("span", { class: "grow" }, name),
    extLink(url, "Official page"),
    el("button", { class: "btn light", type: "button", onclick: () => { $("iName").value = name; $("importForm").scrollIntoView(); } }, "Add text"))) : [el("li", {}, "No Act in this list matches.")]));
}

function splitSections(text) {
  const clean = text.replace(/\r/g, "");
  const re = /^[ \t]*(?:\d{0,2}\[)?(?:(?:Section|Article)\s+)?(\d{1,3}[A-Z]{0,3})\.[ \t]*(?=[A-Z\[“"(\u0900-\u097F])/gm;
  const marks = [...clean.matchAll(re)];
  const best = new Map(); // keeps the longest passage per number, which skips the contents list
  marks.forEach((m, i) => {
    const body = clean.slice(m.index, i + 1 < marks.length ? marks[i + 1].index : clean.length).trim();
    if (!best.has(m[1]) || body.length > best.get(m[1]).length) best.set(m[1], body);
  });
  return [...best].map(([no, body]) => ({ no, body })).sort((a, b) => parseInt(a.no) - parseInt(b.no) || a.no.localeCompare(b.no));
}

function actStore(mode, run) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("nyayaai_acts", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("acts", { keyPath: "name" });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction("acts", mode);
      const request = run(tx.objectStore("acts"));
      tx.oncomplete = () => { db.close(); resolve(request.result); };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}
let myActs = [];
async function loadActs(select) {
  try { myActs = await actStore("readonly", (s) => s.getAll()); } catch { myActs = []; $("importStatus").textContent = "This browser does not allow storing Act text."; }
  fill($("readerAct"), myActs.length ? myActs.map((a) => [a.name, a.name]) : [["", "None added yet"]]);
  if (select) $("readerAct").value = select;
  renderSections();
}
function renderSections() {
  const act = myActs.find((a) => a.name === $("readerAct").value);
  $("removeAct").hidden = !act;
  $("readerMeta").textContent = act ? `Source: ${act.source} · Added: ${new Date(act.added).toLocaleDateString()} · ${act.sections.length} sections detected. Automatic splitting can be wrong: compare with the official text.` : "";
  if (!act) return $("sections").replaceChildren();
  const q = $("sectionSearch").value.trim().toLowerCase();
  const isNumber = /^\d+[a-z]*$/.test(q);
  const hits = act.sections.filter((s) => !q || (isNumber ? s.no.toLowerCase() === q : s.body.toLowerCase().includes(q)));
  $("sections").replaceChildren(
    el("p", { class: "hint" }, `${hits.length} match${hits.length === 1 ? "" : "es"}${hits.length > 40 ? ", first 40 shown" : ""}.`),
    ...hits.slice(0, 40).map((s) => {
      const d = el("details", { class: "panel" }, el("summary", {}, s.body.split("\n")[0].slice(0, 110)), el("div", { class: "section-text" }, s.body),
        el("button", { class: "btn light", type: "button", onclick: () => { $("chatInput").value = `Explain this provision of ${act.name} in simple language with an example:\n\n${s.body.slice(0, 6000)}`; go("assistant"); } }, "Ask the Assistant to explain"));
      if (hits.length === 1) d.open = true;
      return d;
    }));
}
async function importAct(event) {
  event.preventDefault();
  const status = $("importStatus");
  const file = $("iFile").files[0];
  try {
    status.textContent = "Reading…";
    const text = file ? await readFile(file) : $("iText").value;
    const sections = splitSections(text);
    if (!sections.length) throw new Error("No numbered sections were found. Check that the text has lines like “1. Short title”.");
    const name = $("iName").value.trim();
    if (myActs.some((a) => a.name === name) && !confirm(`Replace the stored text of ${name}?`)) return;
    await actStore("readwrite", (s) => s.put({ name, source: file ? file.name : "text pasted by you", added: new Date().toISOString(), sections }));
    $("importForm").reset();
    status.textContent = `${sections.length} sections added.`;
    await loadActs(name);
  } catch (e) {
    status.textContent = e.message || "Could not store the Act.";
  }
}

/* ---------- privacy and data ---------- */
function renderDataSummary() {
  $("dataSummary").textContent = `${getDocs().length} saved document(s), ${myActs.length} added Act(s).`;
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
  fill($("tCategory"), [["", "All categories"], ...[...new Set(TEMPLATES.map((t) => t.cat))].map((c) => [c, c])]);
  fill($("iName"), ACTS.map(([n]) => [n, n]));
  fill($("dFormat"), [["", "Standard court format"], ...TEMPLATES.map((t) => [t.name, t.name])]);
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
  $("docSearch").addEventListener("input", renderDocs);

  $("citeForm").addEventListener("submit", findCase);
  $("caseImport").addEventListener("submit", importCase);
  $("caseFile").addEventListener("change", () => { if ($("caseFile").files[0]) $("caseImport").requestSubmit(); });
  $("caseSummary").addEventListener("click", summariseCase);
  $("caseSave").addEventListener("click", () => openNewDoc(openCase.title, caseHtml()));
  $("casePrint").addEventListener("click", () => printHtml(caseHtml()));
  $("caseClose").addEventListener("click", () => { openCase = null; $("reader").hidden = true; });

  $("actSearch").addEventListener("input", renderActs);
  $("importForm").addEventListener("submit", importAct);
  $("readerAct").addEventListener("change", renderSections);
  $("sectionSearch").addEventListener("input", renderSections);
  $("removeAct").addEventListener("click", async () => {
    if (!confirm("Remove this Act's stored text?")) return;
    await actStore("readwrite", (s) => s.delete($("readerAct").value));
    await loadActs();
  });

  $("tSearch").addEventListener("input", renderTemplates);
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
  $("wipeActs").addEventListener("click", async () => {
    if (!confirm("Delete all added Act text?")) return;
    try { await actStore("readwrite", (s) => s.clear()); await loadActs(); $("dataStatus").textContent = "Added Acts deleted."; }
    catch { $("dataStatus").textContent = "Could not delete the Acts."; }
    renderDataSummary();
  });
  $("wipeChat").addEventListener("click", () => { clearChat(); $("dataStatus").textContent = "Chat cleared."; });

  renderTemplates();
  renderActs();
  loadActs();
  loadChat();
  route();
  checkHealth();
}
start();
