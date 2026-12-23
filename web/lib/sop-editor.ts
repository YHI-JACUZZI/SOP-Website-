// Editing helpers for an SOP or policy page open in the in-browser editor
// (an iframe in design mode). They work on the page's own document so the
// result keeps the Yancey template's look and structure.

const STEP = 'div[data-custom-style="List Paragraph"]';

// The title and the Department / ID / Revision lines at the top of the page.
export const HEADER_BLOCKS = '[data-custom-style="Title"], .sopmeta';

// Parts of the page that fill themselves in, so they can't be typed over.
export const LOCKED_BLOCKS = `${HEADER_BLOCKS}, nav.toc`;

const slug = (s: string) =>
  s.toLowerCase().replace(/^\s*\d+\.\s*/, "").replace(/&/g, " ").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "section";

function frag(doc: Document, html: string): Element[] {
  const t = doc.createElement("template");
  t.innerHTML = html.trim();
  return Array.from(t.content.children);
}

// The top-level block (a direct child of <body>) the cursor is in.
export function currentBlock(doc: Document): Element | null {
  let n: Node | null = doc.getSelection()?.anchorNode ?? null;
  while (n && n.parentNode && n.parentNode !== doc.body) n = n.parentNode;
  // The Table of Contents isn't a place to put things: it lists the headings.
  return n && n.nodeType === 1 && n.parentNode === doc.body && !(n as Element).matches("nav.toc") ? (n as Element) : null;
}

function procedureHeading(doc: Document): Element | null {
  return Array.from(doc.querySelectorAll("h1")).find((h) => /Procedure|Policy Statement/i.test(h.textContent ?? "")) ?? null;
}

// The last block of the section a heading starts (before the next <h1>).
function sectionEnd(h: Element): Element {
  let last = h;
  let n = h.nextElementSibling;
  while (n && n.tagName !== "H1" && !n.classList.contains("runfoot")) {
    last = n;
    n = n.nextElementSibling;
  }
  return last;
}

function inSection(h: Element, el: Element): boolean {
  if (el === h) return true;
  if (!(h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)) return false;
  const end = sectionEnd(h);
  return end === el || !!(el.compareDocumentPosition(end) & Node.DOCUMENT_POSITION_FOLLOWING);
}

// Skip past a step's screenshots so new things go after them.
function afterPictures(el: Element): Element {
  let n = el;
  while (n.nextElementSibling?.tagName === "BLOCKQUOTE") n = n.nextElementSibling;
  return n;
}

// Where to put a new block: after the block the cursor is in, or at the end
// of the Procedure section when the cursor isn't anywhere useful.
function insertionPoint(doc: Document, preferProcedure: boolean): Element | null {
  const cur = currentBlock(doc);
  const proc = procedureHeading(doc);
  if (cur && (!preferProcedure || !proc || inSection(proc, cur))) return afterPictures(cur);
  return proc ? sectionEnd(proc) : cur;
}

function selectText(doc: Document, el: Node) {
  const r = doc.createRange();
  r.selectNodeContents(el);
  const sel = doc.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(r);
}

// Number every step in order: 1., 2., 3. …
export function renumberSteps(doc: Document) {
  let i = 0;
  doc.querySelectorAll(STEP).forEach((div) => {
    const p = div.querySelector("p");
    if (!p) return;
    let b = p.firstElementChild;
    if (!b || b.tagName !== "STRONG" || !/^\s*\d+\.\s*$/.test(b.textContent ?? "") || p.firstChild !== b) {
      b = doc.createElement("strong");
      p.insertBefore(doc.createTextNode(" "), p.firstChild);
      p.insertBefore(b, p.firstChild);
    }
    const t = `${++i}.`;
    if (b.textContent !== t) b.textContent = t;
  });
}

export function addStep(doc: Document) {
  const at = insertionPoint(doc, true);
  if (!at) return;
  const [div] = frag(doc, `<div data-custom-style="List Paragraph"><p><strong>0.</strong> <span>Describe the step</span></p></div>`);
  at.after(div);
  renumberSteps(doc);
  selectText(doc, div.querySelector("span")!);
}

export function addPicture(doc: Document, src: string) {
  const at = insertionPoint(doc, true);
  if (!at) return;
  const [bq] = frag(doc, `<blockquote><p><img src="${src}" style="width:5.6in" alt="Screenshot"></p></blockquote>`);
  afterPictures(at).after(bq);
}

// The section headings the Table of Contents lists.
function sectionHeadings(doc: Document): HTMLElement[] {
  const toc = doc.getElementById("table-of-contents");
  if (!toc) return [];
  return Array.from(doc.querySelectorAll("h1")).filter((h) =>
    !h.classList.contains("title") && !!(toc.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING));
}

const NUMBER = /^\s*\d+\.\s*/;

// Number the section headings 1, 2, 3… in order.
function renumberSections(doc: Document) {
  let n = 0;
  sectionHeadings(doc).forEach((h) => {
    if (h.id === "approval-sign-off") return;
    n++;
    const walk = doc.createTreeWalker(h, NodeFilter.SHOW_TEXT);
    let t = walk.nextNode();
    while (t && !(t.nodeValue ?? "").trim()) t = walk.nextNode();
    if (!t) return;
    const v = `${n}. ${(t.nodeValue ?? "").replace(NUMBER, "")}`;
    if (t.nodeValue !== v) t.nodeValue = v;
  });
}

// While editing, a heading carries its own contents wording (LABEL) or the
// fact that it's left off the list (OFF). Saving moves both onto the nav,
// where modernizeSop reads them, because saved headings only keep their id.
const LABEL = "data-toc-label";
const OFF = "data-toc-off";

const oneLine = (s: string | null) => (s ?? "").replace(/\s+/g, " ").trim();
const headingText = (h: Element) => oneLine((h.textContent ?? "").replace(NUMBER, ""));

// The heading each line of the list stands for.
const lineHeading = new WeakMap<Element, HTMLElement>();

function giveId(doc: Document, h: HTMLElement) {
  if (h.id) return;
  const base = slug(h.textContent ?? "");
  let id = base;
  for (let k = 2; doc.getElementById(id); k++) id = `${base}-${k}`;
  h.id = id;
}

// Make the Table of Contents editable: each line's wording is a text box, with
// a button that takes the line off the list. (A text box, because in design
// mode selecting all in an editable line would select the whole document.)
export function setUpContents(doc: Document) {
  const nav = doc.querySelector("nav.toc");
  if (!nav) return;
  nav.querySelectorAll("a[data-own]").forEach((a) => {
    const h = doc.getElementById((a.getAttribute("href") ?? "").slice(1));
    if (h) h.setAttribute(LABEL, oneLine((a.textContent ?? "").replace(NUMBER, "")));
  });
  (nav.getAttribute("data-off") ?? "").split(" ").filter(Boolean)
    .forEach((id) => doc.getElementById(id)?.setAttribute(OFF, ""));
  nav.replaceChildren();
  const style = doc.createElement("style");
  style.setAttribute("data-editor-only", "");
  style.textContent = `.toc a { display: flex; align-items: baseline; gap: .3em; }
.toc a input { flex: 1; min-width: 2em; border: 0; margin: 0; padding: 0; background: none; color: inherit; font: inherit; text-overflow: ellipsis; outline: none; border-radius: 3px; }
.toc a input:hover { background: #FFF4EA; }
.toc a input:focus { box-shadow: 0 0 0 2px #F47C20; }
.toc a button { border: 0; background: none; color: #767676; font: inherit; line-height: 1; padding: 4px 8px; cursor: pointer; border-radius: 3px; }
.toc a button:hover, .toc a button:focus-visible { background: #FBE3E0; color: #A32014; }`;
  doc.head.append(style);
  refreshContents(doc);
}

// Keep the Table of Contents in step with the headings while typing. Saving
// rebuilds it the same way (modernizeSop), with links to each section.
export function refreshContents(doc: Document) {
  const toc = doc.getElementById("table-of-contents");
  if (!toc) return;
  let nav = doc.querySelector("nav.toc");
  if (!nav) { // deleted by accident
    nav = doc.createElement("nav");
    nav.className = "toc";
    nav.setAttribute("contenteditable", "false");
    toc.after(nav);
  }
  let n = 0;
  const seen = new Set<string>();
  const items: { h: HTMLElement; num: string; text: string }[] = [];
  sectionHeadings(doc).forEach((h) => {
    // A heading split in two copies its settings: they belong to the first half.
    if (h.id && seen.has(h.id)) { h.removeAttribute(LABEL); h.removeAttribute(OFF); }
    seen.add(h.id);
    const text = headingText(h);
    if (!text) return;
    const num = h.id === "approval-sign-off" ? "" : `${++n}.`;
    if (!h.hasAttribute(OFF)) items.push({ h, num, text: h.getAttribute(LABEL) || text });
  });
  while (nav.children.length > items.length) nav.lastElementChild!.remove();
  items.forEach(({ h, num, text }, i) => {
    let a = nav.children[i];
    if (!a) {
      [a] = frag(doc, `<a><b style="font-weight:inherit"></b><input type="text"><button type="button">×</button></a>`);
      nav.append(a);
    }
    const [number, label, remove] = Array.from(a.children) as [HTMLElement, HTMLInputElement, HTMLElement];
    lineHeading.set(a, h);
    number.hidden = !num;
    if (number.textContent !== num) number.textContent = num;
    // Leave the line being typed in alone, or the cursor would jump.
    if (label !== doc.activeElement && label.value !== text) label.value = text;
    label.setAttribute("aria-label", `Contents line for ${headingText(h)}`);
    remove.title = "Remove from the Table of Contents";
    remove.setAttribute("aria-label", `Remove ${text} from the Table of Contents`);
  });
}

// Someone typed in a line of the Table of Contents: keep that wording for the
// list only. Emptying the line goes back to the heading's own words.
export function contentsLineTyped(doc: Document, label: HTMLInputElement) {
  const h = lineHeading.get(label.closest("a")!);
  if (!h) return;
  const text = oneLine(label.value.replace(NUMBER, ""));
  if (!text || text === headingText(h)) { h.removeAttribute(LABEL); return; }
  giveId(doc, h);
  h.setAttribute(LABEL, text);
}

// Sections every document has. Taken off the list, they stay as headings.
const STANDARD = new Set([
  "approval-sign-off",
  "compliance-exceptions",
  "definitions",
  "definitions-acronyms",
  "exceptions-troubleshooting",
  "policy-statement",
  "procedure",
  "purpose",
  "records-documentation",
  "related-documents",
  "related-documents-references",
  "required-tools-systems-materials",
  "revision-history",
  "roles-responsibilities",
  "safety-quality-compliance",
  "scope",
]);

// Take a line off the Table of Contents. The document keeps its text: a
// standard section stays a heading, anything else goes back to a normal line.
// Returns what happened and how to put it back.
export function removeFromContents(doc: Document, line: Element): { name: string; stillHeading: boolean; undo: () => void } | null {
  const h = lineHeading.get(line);
  if (!h) return null;
  const name = h.getAttribute(LABEL) || headingText(h);
  if (STANDARD.has(h.id)) {
    h.setAttribute(OFF, "");
    refreshContents(doc);
    return { name, stillHeading: true, undo: () => { h.removeAttribute(OFF); refreshContents(doc); } };
  }
  const p = doc.createElement("p");
  p.append(...Array.from(h.childNodes));
  dropNumber(p);
  h.replaceWith(p);
  renumberSections(doc);
  refreshContents(doc);
  return {
    name, stillHeading: false,
    undo: () => {
      if (!p.isConnected) return;
      h.replaceChildren("0. ", ...Array.from(p.childNodes));
      p.replaceWith(h);
      renumberSections(doc);
      refreshContents(doc);
    },
  };
}

function dropNumber(el: Element) {
  const walk = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let t = walk.nextNode();
  while (t && !(t.nodeValue ?? "").trim()) t = walk.nextNode();
  if (t) t.nodeValue = (t.nodeValue ?? "").replace(NUMBER, "");
}

// Turn the line the cursor is in into a section heading, which lists it in
// the Table of Contents. False when the cursor isn't on a line that can be one.
export function addToContents(doc: Document): boolean {
  const cur = currentBlock(doc);
  const toc = doc.getElementById("table-of-contents");
  if (cur?.hasAttribute(OFF)) { cur.removeAttribute(OFF); return true; } // a section taken off the list
  if (!cur || !toc || !/^(P|H2|H3|H4|H5|H6)$/.test(cur.tagName) || !(cur.textContent ?? "").trim() || cur.querySelector("img")) return false;
  if (!(toc.compareDocumentPosition(cur) & Node.DOCUMENT_POSITION_FOLLOWING)) return false;
  const h = doc.createElement("h1");
  h.textContent = `0. ${(cur.textContent ?? "").replace(NUMBER, "").replace(/\s+/g, " ").trim()}`;
  cur.replaceWith(h);
  renumberSections(doc);
  doc.getSelection()?.collapse(h, h.childNodes.length);
  return true;
}

export function addSection(doc: Document) {
  const cur = currentBlock(doc);
  const rh = doc.getElementById("revision-history");
  let h = cur;
  while (h && h.tagName !== "H1") h = h.previousElementSibling;
  // Never inside the TOC or the end matter; default to just before Revision History.
  const ok = h && h.id !== "table-of-contents" && h.id !== "revision-history" && h.id !== "approval-sign-off" && rh &&
    !!(h.compareDocumentPosition(rh) & Node.DOCUMENT_POSITION_FOLLOWING);
  const [nh, np] = frag(doc, `<h1>0. New section</h1><p>Write this section here.</p>`);
  if (ok) sectionEnd(h!).after(nh, np);
  else if (rh) rh.before(nh, np);
  else return;
  renumberSections(doc);
  selectText(doc, nh);
}

export function addTable(doc: Document) {
  const at = insertionPoint(doc, false);
  if (!at) return;
  const [t] = frag(doc, `<table><thead><tr class="header"><th><strong>Heading</strong></th><th><strong>Heading</strong></th></tr></thead>
<tbody><tr><td>&nbsp;</td><td>&nbsp;</td></tr><tr><td>&nbsp;</td><td>&nbsp;</td></tr></tbody></table>`);
  at.after(t);
  selectText(doc, t.querySelector("th strong")!);
}

export function addTableRow(doc: Document): boolean {
  let n: Node | null = doc.getSelection()?.anchorNode ?? null;
  while (n && (n as Element).tagName !== "TR") n = n.parentNode;
  const tr = n as HTMLTableRowElement | null;
  if (!tr) return false;
  const row = doc.createElement("tr");
  for (let i = 0; i < tr.cells.length; i++) {
    const td = doc.createElement("td");
    td.innerHTML = "&nbsp;";
    row.appendChild(td);
  }
  if (tr.parentElement?.tagName === "THEAD") {
    const table = tr.closest("table")!;
    const tb = table.tBodies[0] ?? table.appendChild(doc.createElement("tbody"));
    tb.insertBefore(row, tb.firstChild);
  } else tr.after(row);
  selectText(doc, row.cells[0]);
  return true;
}

// Tidy the edited page before it's saved: drop empty steps, renumber them,
// and give new section headings an id (the Table of Contents links to it)
// and a number (so the sections are numbered in order).
export function tidyForSave(doc: Document) {
  doc.querySelectorAll(LOCKED_BLOCKS).forEach((el) => el.removeAttribute("contenteditable"));
  doc.querySelectorAll(STEP).forEach((d) => {
    if (!(d.textContent ?? "").replace(/^\s*\d+\.\s*/, "").trim() && !d.querySelector("img")) d.remove();
  });
  renumberSteps(doc);
  const used = new Set(Array.from(doc.querySelectorAll("[id]")).map((e) => e.id));
  const seen = new Set<string>();
  const labels: [string, string][] = [];
  const off: string[] = [];
  let past = false;
  doc.querySelectorAll("h1").forEach((h) => {
    if (h.classList.contains("title")) return;
    if (h.id === "table-of-contents") past = true;
    if (!past) return;
    const txt = (h.textContent ?? "").trim();
    if (!txt) { h.remove(); return; }
    const label = h.getAttribute(LABEL);
    const isOff = h.hasAttribute(OFF);
    // Only the id stays on a heading: the contents list looks for exactly that.
    Array.from(h.attributes).forEach((a) => { if (a.name !== "id") h.removeAttribute(a.name); });
    if (h.id === "table-of-contents") return;
    if (seen.has(h.id)) h.id = ""; // a heading split in two keeps the same id on both
    if (!h.id) {
      let id = slug(txt);
      for (let k = 2; used.has(id); k++) id = `${slug(txt)}-${k}`;
      used.add(id);
      h.id = id;
    }
    seen.add(h.id);
    if (isOff) off.push(h.id);
    else if (label) labels.push([h.id, label]);
    if (h.id !== "approval-sign-off" && !/^\d+\.\s/.test(txt)) h.textContent = `0. ${txt}`;
  });
  // Swap the editable list for plain links; modernizeSop fills in the rest.
  const ui = doc.querySelectorAll("[data-editor-only]");
  const nav = doc.querySelector("nav.toc");
  if (ui.length && nav) {
    nav.replaceChildren(...labels.map(([id, label]) => {
      const a = doc.createElement("a");
      a.setAttribute("href", `#${id}`);
      a.setAttribute("data-own", "");
      a.textContent = label;
      return a;
    }));
    if (off.length) nav.setAttribute("data-off", off.join(" "));
    else nav.removeAttribute("data-off");
  }
  ui.forEach((el) => el.remove());
  doc.querySelectorAll("img").forEach((img) => {
    if (!img.getAttribute("style")) img.setAttribute("style", "width:5.6in");
  });
}
