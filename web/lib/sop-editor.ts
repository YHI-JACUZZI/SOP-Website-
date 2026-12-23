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
  return n && n.nodeType === 1 && n.parentNode === doc.body ? (n as Element) : null;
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

// Keep the Table of Contents in step with the headings while typing. Saving
// rebuilds it the same way (modernizeSop), with links to each section.
export function refreshContents(doc: Document) {
  const nav = doc.querySelector("nav.toc");
  if (!nav) return;
  let n = 0;
  const items = sectionHeadings(doc)
    .map((h) => ({ id: h.id, text: (h.textContent ?? "").replace(NUMBER, "").replace(/\s+/g, " ").trim() }))
    .filter((x) => x.text)
    .map((x) => (x.id === "approval-sign-off" ? x.text : `${++n}. ${x.text}`));
  const now = Array.from(nav.children).map((a) => a.textContent);
  if (now.length === items.length && now.every((t, i) => t === items[i])) return;
  nav.replaceChildren(...items.map((text) => {
    const a = doc.createElement("a");
    a.textContent = text;
    return a;
  }));
}

// Turn the line the cursor is in into a section heading, which lists it in
// the Table of Contents. False when the cursor isn't on a line that can be one.
export function addToContents(doc: Document): boolean {
  const cur = currentBlock(doc);
  const toc = doc.getElementById("table-of-contents");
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
  let past = false;
  doc.querySelectorAll("h1").forEach((h) => {
    if (h.classList.contains("title")) return;
    if (h.id === "table-of-contents") past = true;
    if (!past) return;
    const txt = (h.textContent ?? "").trim();
    if (!txt) { h.remove(); return; }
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
    if (h.id !== "approval-sign-off" && !/^\d+\.\s/.test(txt)) h.textContent = `0. ${txt}`;
  });
  doc.querySelectorAll("img").forEach((img) => {
    if (!img.getAttribute("style")) img.setAttribute("style", "width:5.6in");
  });
}
