"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { idPrefix, nextDocId, SOP_ID_PATTERN } from "@/lib/docId";
import { modernizeSop, sopMetaHtml } from "@/lib/sop-layout";
import { tidyForSave } from "@/lib/sop-editor";
import DocPreview from "@/components/DocPreview";
import SopEditor from "@/components/SopEditor";

type Kind = "sop" | "policy" | "handbook";
type SopRow = { id: string; title: string; revision: string; department_id: number | null; status: string; kind: Kind; for_everyone: boolean };
type Role = { id: number; name: string; department_id: number | null };
type Department = { id: number; name: string };
type Step = { html: string; imgs: string[] };
type Parsed = { title: string; desc: string; steps: Step[] };

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const today = () => {
  const d = new Date();
  const z = (n: number) => String(n).padStart(2, "0");
  return `${z(d.getMonth() + 1)}-${z(d.getDate())}-${String(d.getFullYear()).slice(2)}`;
};

// "00" → "01". A revision that isn't a plain number is left for the admin to type.
const nextRev = (rev: string) => (/^\d*$/.test(rev) ? String(Number(rev || "0") + 1).padStart(2, "0") : rev);

// Shrink screenshots so a 30-step SOP stays a few MB.
function shrink(src: string): Promise<string> {
  return new Promise((resolve) => {
    const im = new Image();
    im.onload = () => {
      const k = Math.min(1, 1400 / im.naturalWidth);
      const c = document.createElement("canvas");
      c.width = Math.round(im.naturalWidth * k);
      c.height = Math.round(im.naturalHeight * k);
      const g = c.getContext("2d")!;
      g.fillStyle = "#fff";
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(im, 0, 0, c.width, c.height);
      resolve(c.toDataURL("image/jpeg", 0.82));
    };
    im.onerror = () => resolve(src);
    im.src = src;
  });
}

// Scribe layout: heading 1 = title, heading 2 = description, then numbered
// steps, each followed by its screenshot.
async function parseScribe(buf: ArrayBuffer): Promise<Parsed> {
  const mammoth = (await import("mammoth")).default;
  const out = await mammoth.convertToHtml({ arrayBuffer: buf });
  const d = new DOMParser().parseFromString(out.value, "text/html");
  const junk = (t: string) => /scribehow\.com|made with scribe|never miss a step/i.test(t);
  let title = "";
  let desc = "";
  const steps: Step[] = [];

  for (const n of Array.from(d.body.children)) {
    const txt = (n.textContent ?? "").trim();
    if (/^H[1-6]$/.test(n.tagName) && !title) { title = txt; continue; }
    if (/^H[1-6]$/.test(n.tagName) && !desc && !steps.length) { desc = txt; continue; }
    if (n.tagName === "OL" || n.tagName === "UL") {
      for (const li of Array.from(n.querySelectorAll(":scope > li"))) {
        const imgs = Array.from(li.querySelectorAll("img")).map((i) => i.src);
        li.querySelectorAll("img").forEach((i) => i.remove());
        steps.push({ html: li.innerHTML.trim(), imgs });
      }
      continue;
    }
    const imgs = Array.from(n.querySelectorAll("img")).map((i) => i.src);
    if (imgs.length) {
      if (steps.length) steps[steps.length - 1].imgs.push(...imgs);
      continue;
    }
    if (!txt || junk(txt)) continue;
    if (!steps.length && !desc) { desc = txt; continue; }
    if (steps.length) steps[steps.length - 1].html += "<br>" + n.innerHTML;
    else desc += " " + txt;
  }
  for (const st of steps) st.imgs = await Promise.all(st.imgs.map(shrink));
  return { title, desc, steps };
}

// Any other Word file (a policy or handbook section): keep its headings,
// paragraphs, lists, tables and pictures as they are.
async function parseWord(buf: ArrayBuffer): Promise<{ title: string; html: string }> {
  const mammoth = (await import("mammoth")).default;
  const out = await mammoth.convertToHtml({ arrayBuffer: buf });
  const d = new DOMParser().parseFromString(out.value, "text/html");
  let title = "";
  const first = d.body.firstElementChild;
  if (first && /^H[1-6]$/.test(first.tagName)) { title = (first.textContent ?? "").trim(); first.remove(); }
  for (const img of Array.from(d.querySelectorAll("img"))) {
    img.src = await shrink(img.src);
    const p = img.closest("p");
    if (p && p.parentElement === d.body && !(p.textContent ?? "").trim()) p.outerHTML = `<blockquote>${p.outerHTML}</blockquote>`;
  }
  d.querySelectorAll("table").forEach((t) => { if (!t.tHead && t.rows[0]) {
    const th = d.createElement("thead"); th.appendChild(t.rows[0]); t.insertBefore(th, t.firstChild);
    Array.from(th.rows[0].cells).forEach((c) => { const h = d.createElement("th"); h.innerHTML = c.innerHTML; c.replaceWith(h); });
  } });
  return { title, html: d.body.innerHTML };
}

// Put a whole Word document's content in place of the template's body
// sections (everything between the Table of Contents and Revision History).
function insertBody(base: string, html: string): string {
  const d = new DOMParser().parseFromString(modernizeSop(base), "text/html");
  const toc = d.querySelector("nav.toc");
  const rh = d.getElementById("revision-history");
  if (!toc || !rh) return base;
  while (toc.nextElementSibling && toc.nextElementSibling !== rh) toc.nextElementSibling.remove();
  const t = d.createElement("template");
  t.innerHTML = html;
  rh.before(t.content);
  tidyForSave(d); // ids and numbers for the Word file's headings, so they show in the contents
  return modernizeSop("<!doctype html>\n" + d.documentElement.outerHTML);
}

type Fields = {
  id: string; title: string; dept: string; rev: string; date: string; by: string;
  why: string; status: string; supersedes: string; desc: string; steps: Step[]; idLabel: string;
};

// The title, department, ID and revision at the top of the page.
function fillHeader(d: Document, f: Fields) {
  d.title = f.title;
  const ht = d.querySelector("h1.title");
  if (ht) ht.textContent = f.title;
  const tt = d.querySelector('[data-custom-style="Title"]');
  if (tt) tt.innerHTML = `<p>${esc(f.title)}</p>`;
  const meta = d.querySelector(".sopmeta");
  const t = d.createElement("template");
  t.innerHTML = sopMetaHtml(f.dept || "[Department]", f.id, f.rev).replace("SOP ID:", f.idLabel);
  // Only the text inside changes, so the editor's lock on the block stays.
  if (meta) meta.replaceChildren(...Array.from(t.content.firstElementChild!.childNodes));
  else tt?.after(t.content); // put back if it was deleted in the editor
}

// "Process owner / department" in Document control. The Roles table has a
// "Process owner" row of its own, which this must not match.
function processOwnerCell(d: Document): HTMLTableCellElement | null {
  const tr = Array.from(d.querySelectorAll("tr")).find((r) => r.cells.length > 1 && /Process owner\s*\/\s*department/i.test(r.cells[0].textContent ?? ""));
  return tr?.cells[1] ?? null;
}
const isBlank = (cell: Element) => /^(\[|$)/.test((cell.textContent ?? "").trim());

// Put the Scribe content into the Yancey SOP layout: the SOP's current
// version if it has one, otherwise the blank template. With content=false
// only the header, details table and revision history are refreshed, so
// edits typed into the preview are kept. With newRevision=false (a small fix
// to a published document) the revision history and dates stay as they are.
function buildSop(base: string, f: Fields, content = true, newRevision = true): string {
  const d = new DOMParser().parseFromString(modernizeSop(base), "text/html");
  const H = (re: RegExp) => Array.from(d.querySelectorAll("h1")).find((h) => re.test(h.textContent ?? ""));
  const mk = (html: string) => {
    const t = d.createElement("template");
    t.innerHTML = html.trim();
    return Array.from(t.content.childNodes).filter((x): x is Element => x.nodeType === 1);
  };
  const setBody = (h: Element, nodes: Element[], keepFirst: boolean) => {
    let n = h.nextElementSibling;
    if (keepFirst && n && n.tagName === "P") n = n.nextElementSibling;
    while (n && n.tagName !== "H1" && !n.classList.contains("runfoot")) {
      const nx = n.nextElementSibling;
      n.remove();
      n = nx;
    }
    nodes.forEach((x) => h.parentNode!.insertBefore(x, n));
  };
  const row = (re: RegExp, v?: string) => {
    const tr = Array.from(d.querySelectorAll("tr")).find((r) => r.cells.length > 1 && re.test(r.cells[0].textContent ?? ""));
    if (tr && v) tr.cells[1].textContent = v;
    return tr;
  };

  fillHeader(d, f);
  const owner = row(/Document owner/i);
  if (owner && /^\[/.test(owner.cells[1].textContent!.trim()) && f.by) owner.cells[1].textContent = f.by;
  const po = processOwnerCell(d);
  if (po && isBlank(po) && f.dept) po.textContent = f.dept;
  if (newRevision) row(/Effective date/i, f.date);
  row(/Document status/i, f.status);
  if (newRevision) row(/Supersedes/i, f.supersedes);

  const hp = H(/Purpose/);
  if (content && hp && f.desc) setBody(hp, mk(`<p>${esc(f.desc)}</p>`), false);
  const hproc = H(/Procedure/);
  if (content && hproc) {
    setBody(
      hproc,
      f.steps.flatMap((st, i) =>
        mk(
          `<div data-custom-style="List Paragraph"><p><strong>${i + 1}.</strong> ${st.html}</p></div>` +
            st.imgs.map((src) => `<blockquote><p><img src="${src}" style="width:5.6in" alt="Step ${i + 1} screenshot"></p></blockquote>`).join(""),
        ),
      ),
      true,
    );
  }

  const hr = H(/Revision History/);
  const table = hr && Array.from(d.querySelectorAll("table")).find((t) => hr.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING);
  const tb = table?.tBodies[0];
  if (tb && newRevision) {
    let r =
      Array.from(tb.rows).find((x) => x.cells[0]?.textContent?.trim() === f.rev) ??
      Array.from(tb.rows).find((x) => /^\[|^$/.test(x.cells[1]?.textContent?.trim() ?? ""));
    if (!r) {
      r = tb.rows[tb.rows.length - 1].cloneNode(true) as HTMLTableRowElement;
      tb.appendChild(r);
    }
    [f.rev, f.date, f.why, f.by, ""].forEach((v, i) => { if (r!.cells[i]) r!.cells[i].textContent = v; });
  }
  return "<!doctype html>\n" + d.documentElement.outerHTML;
}

const label = "text-xs font-semibold uppercase tracking-wide text-muted";
const input = "h-10 rounded-lg border border-line bg-surface px-3";

const KINDS: Record<Kind, { name: string; idLabel: string; template: string; why: string }> = {
  sop: { name: "SOP", idLabel: "SOP ID:", template: "/sop-template.html", why: "Imported from Scribe" },
  policy: { name: "Policy", idLabel: "Policy ID:", template: "/policy-template.html", why: "Imported from Word" },
  handbook: { name: "Handbook section", idLabel: "Document ID:", template: "/policy-template.html", why: "Imported from Word" },
};

// The department box: a department's id, COMPANY for company-wide, or "" until one is picked.
const COMPANY = 0;
const COMPANY_NAME = "Company Wide";
type DeptChoice = number | "";

export default function ImportForm({
  sops, roles, departments, sopRoles, plannedIds, me, editId,
}: {
  sops: SopRow[];
  roles: Role[];
  departments: Department[];
  sopRoles: { sop_id: string; role_id: number }[];
  plannedIds: string[]; // IDs already on chart steps, whose documents may not be written yet
  me: string;
  editId?: string; // edit this existing document (the /sops/[id]/edit page)
}) {
  const router = useRouter();
  const editing = sops.find((s) => s.id === editId) ?? null;
  const [mode, setMode] = useState<"create" | "import">("create");
  const [kind, setKind] = useState<Kind>(editing?.kind ?? "sop");
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [wordBody, setWordBody] = useState<string | null>(null);
  const [target, setTarget] = useState(editing?.id ?? ""); // existing SOP id, or "" for a new one
  const [newId, setNewId] = useState(editing?.id ?? "");
  const [title, setTitle] = useState(editing?.title ?? "");
  const [deptId, setDeptId] = useState<DeptChoice>(editing ? editing.department_id ?? COMPANY : "");
  const [roleIds, setRoleIds] = useState<number[]>(editing ? sopRoles.filter((r) => r.sop_id === editing.id).map((r) => r.role_id) : []);
  const [everyone, setEveryone] = useState(editing?.for_everyone ?? false);
  const [rev, setRev] = useState(editing?.revision ?? "00");
  const [by, setBy] = useState(me);
  const [why, setWhy] = useState(editing ? "Updated in the editor" : "Initial release");
  const [status, setStatus] = useState<"published" | "draft">(editing?.status === "published" ? "published" : "draft");
  // When editing: a small fix keeps the revision, so nobody has to sign again.
  const [newRevision, setNewRevision] = useState(!editing);
  const [doc, setDoc] = useState("");
  const [busy, setBusy] = useState("");
  const frame = useRef<HTMLIFrameElement>(null);
  const lastFile = useRef<File | null>(null);
  const [edited, setEdited] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const K = KINDS[kind];
  const kn = kind === "sop" ? "SOP" : K.name.toLowerCase();
  const choices = sops.filter((s) => (s.kind ?? "sop") === kind);
  const existing = choices.find((s) => s.id === target) ?? null;
  const id = existing && !editing ? existing.id : newId.trim().toUpperCase();
  const renamed = !!editing && id !== editing.id;
  const deptName = deptId === COMPANY ? COMPANY_NAME : departments.find((d) => d.id === deptId)?.name ?? "";
  const prefixFor = (k: Kind, d: DeptChoice) =>
    d === "" && k !== "handbook" ? "" : idPrefix(k, departments.find((x) => x.id === d)?.name ?? null);
  // The next ID in order for this type and department. "" until a department is picked.
  const nextFor = (k: Kind, d: DeptChoice) => {
    const p = prefixFor(k, d);
    return p && nextDocId(p, [...sops.map((s) => s.id), ...plannedIds]);
  };
  const prefix = prefixFor(kind, deptId);
  const standard = !!prefix && id.startsWith(prefix) && SOP_ID_PATTERN.test(id);
  const roleNames = roles.filter((r) => roleIds.includes(r.id)).map((r) => r.name).join(", ");
  const hasContent = mode === "create" ? !!doc : kind === "sop" ? !!parsed : wordBody !== null;
  const missing = [
    !hasContent && (mode === "create" ? "start a document" : "upload the Word file"),
    // Documents that already have an older ID can keep it.
    prefix && !standard && !existing && "give the ID a three-digit number",
    prefix && !standard && renamed && `use an ID like ${nextFor(kind, deptId)}`,
    !title.trim() && "add a title",
    editing && newRevision && rev.trim() === editing.revision && "give the new revision a new number",
    deptId === "" && "choose a department",
  ].filter(Boolean) as string[];
  const ready = missing.length === 0;

  const fields = useMemo<Fields>(() => ({
    id: id || "[ID]", title: title.trim() || parsed?.title || `[${K.name} Title]`, rev, date: today(), by, why,
    status: status === "published" ? "Published" : "Draft",
    dept: [deptName, everyone ? "" : roleNames].filter(Boolean).join(" · "),
    supersedes: existing ? `${existing.id} Rev ${existing.revision}` : "N/A",
    desc: parsed?.desc ?? "", steps: parsed?.steps ?? [], idLabel: K.idLabel,
  }), [parsed, id, title, rev, by, why, status, deptName, everyone, roleNames, existing, K]);

  // Keep the open document in step with the boxes on the left. The process
  // owner is only replaced if it's blank, was filled in from the boxes, or the
  // document has just been made company-wide. An owner typed by hand stays.
  const filledOwner = useRef(fields.dept);
  function fillOpenDoc(justOpened: boolean) {
    const d = frame.current?.contentDocument;
    if (!doc || !d?.body) return;
    fillHeader(d, fields);
    const po = processOwnerCell(d);
    if (po && fields.dept) {
      const auto = (po.textContent ?? "").trim() === filledOwner.current;
      const madeCompanyWide = !justOpened && deptId === COMPANY && !filledOwner.current.startsWith(COMPANY_NAME);
      if (isBlank(po) || auto || madeCompanyWide) po.textContent = fields.dept;
    }
    if (fields.dept) filledOwner.current = fields.dept;
  }
  useEffect(() => {
    fillOpenDoc(false);
    // Only when a box that shows in the document changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fields.title, fields.id, fields.rev, fields.dept]);

  const okToDrop = () => !edited || window.confirm("Your typed changes in the editor will be lost. Carry on?");

  async function fetchBase(k: Kind, s: SopRow | null): Promise<string> {
    if (s) {
      const res = await fetch(`/sops/${s.id}/doc`);
      if (res.ok) return res.text();
    }
    return (await fetch(KINDS[k].template)).text();
  }

  // Open the document being edited in the editor.
  useEffect(() => {
    if (!editing) return;
    let here = true;
    setBusy("Opening the document…");
    fetch(`/sops/${editing.id}/doc`)
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error("not found"))))
      .then((html) => { if (here) setDoc(modernizeSop(html)); })
      .catch(() => { if (here) setMessage({ ok: false, text: "Couldn't open the document. Refresh the page to try again." }); })
      .finally(() => { if (here) setBusy(""); });
    return () => { here = false; };
    // Only when the page opens: later changes to the list mustn't reload the text being typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editId]);

  // Warn before closing the tab with unsaved typing.
  useEffect(() => {
    if (!edited) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [edited]);

  function resetDoc() {
    lastFile.current = null;
    setDoc("");
    setEdited(false);
    setParsed(null);
    setWordBody(null);
  }

  // After one document is saved, the next one gets the next number.
  function freshId() {
    if (!editing && sops.some((s) => s.id === newId)) setNewId(nextFor(kind, deptId));
  }

  // Company Wide and "Everyone in the company" go together: picking one sets the other.
  function changeDept(d: DeptChoice) {
    if (d === COMPANY) setEveryone(true);
    else if (deptId === COMPANY) setEveryone(false);
    setDeptId(d);
    if (!editing && !existing) setNewId(nextFor(kind, d));
  }

  const deptBefore = useRef<DeptChoice>("");
  function changeEveryone(on: boolean) {
    if (on && deptId !== COMPANY) {
      deptBefore.current = deptId;
      changeDept(COMPANY);
    } else if (!on && deptId === COMPANY && deptBefore.current !== "") {
      changeDept(deptBefore.current); // ticked by mistake: put the department back
    } else {
      setEveryone(on);
    }
  }

  // A blank template (or the chosen document's current version) in the editor.
  async function startEditing(k: Kind, s: SopRow | null) {
    setBusy("Opening the template…");
    setMessage(null);
    freshId();
    const base = await fetchBase(k, s);
    const html = s ? modernizeSop(base) : buildSop(base, { ...fields, id: newId || "[ID]", idLabel: KINDS[k].idLabel }, false);
    setDoc(s ? html : starterSteps(html, k));
    setEdited(false);
    setBusy("");
  }

  function switchMode(m: "create" | "import") {
    if (m === mode || !okToDrop()) return;
    setMode(m);
    resetDoc();
    setWhy(m === "create" ? (existing ? "Updated in the editor" : "Initial release") : existing ? "Updated from Word" : K.why);
  }

  function switchKind(k: Kind) {
    if (k === kind || !okToDrop()) return;
    setKind(k);
    setTarget("");
    // Policies and handbook sections are usually for the whole company.
    const d = k === "sop" ? "" : COMPANY;
    setDeptId(d);
    deptBefore.current = "";
    setNewId(nextFor(k, d));
    setEveryone(d === COMPANY);
    resetDoc();
    if (mode === "import") setWhy(KINDS[k].why);
  }

  async function onFile(file: File | undefined, s: SopRow | null = existing, ask = true) {
    if (!file) return;
    if (ask && !okToDrop()) return;
    lastFile.current = file;
    setMessage(null);
    if (!s) freshId();
    setBusy("Reading the Word file…");
    try {
      const buf = await file.arrayBuffer();
      let html: string;
      const base = await fetchBase(kind, s);
      if (kind === "sop") {
        const p = await parseScribe(buf);
        if (!p.steps.length) throw new Error("no steps");
        setParsed(p);
        const t = title || p.title;
        if (!title) setTitle(p.title);
        html = buildSop(base, { ...fields, title: t || fields.title, desc: p.desc, steps: p.steps });
      } else {
        const w = await parseWord(buf);
        if (!w.html.trim()) throw new Error("empty");
        setWordBody(w.html);
        const t = title || w.title || file.name.replace(/\.docx$/i, "");
        if (!title) setTitle(t);
        html = buildSop(insertBody(base, w.html), { ...fields, title: t }, false);
      }
      setDoc(html);
      setEdited(false);
    } catch {
      setMessage({
        ok: false,
        text: kind === "sop" ? "Couldn't read that file. Use the .docx export from Scribe." : "Couldn't read that file. Use a Word .docx file.",
      });
    } finally {
      setBusy("");
    }
  }

  async function chooseTarget(value: string) {
    if (!okToDrop()) return;
    // Editing has its own page, where the ID can be changed too.
    if (mode === "create" && value) { router.push(`/sops/${value}/edit`); return; }
    setTarget(value);
    const s = choices.find((x) => x.id === value) ?? null;
    if (!s) {
      setRev("00");
      setWhy(mode === "create" ? "Initial release" : K.why);
      setTitle("");
      setNewId(nextFor(kind, deptId));
      if (mode === "create") resetDoc();
      else if (lastFile.current) await onFile(lastFile.current, null, false);
      return;
    }
    setTitle(s.title);
    setDeptId(s.department_id ?? COMPANY);
    setRoleIds(sopRoles.filter((r) => r.sop_id === s.id).map((r) => r.role_id));
    setEveryone(s.for_everyone);
    setRev(nextRev(s.revision));
    setStatus(s.status === "published" ? "published" : "draft");
    setWhy(kind === "sop" ? "Updated from Scribe export" : "Updated from Word");
    // Re-read the Word file into this document's current version.
    if (lastFile.current) await onFile(lastFile.current, s, false);
  }

  // The document as it is in the editor, tidied up for saving.
  function editorHtml(): string | null {
    const d = frame.current?.contentDocument;
    if (!doc || !d?.documentElement) return null;
    const copy = d.implementation.createHTMLDocument("");
    copy.replaceChild(copy.importNode(d.documentElement, true), copy.documentElement);
    tidyForSave(copy);
    return "<!doctype html>\n" + copy.documentElement.outerHTML;
  }

  // The page exactly as saving would store it, without saving.
  function showPreview() {
    const typed = editorHtml();
    if (typed) setPreview(modernizeSop(buildSop(typed, fields, false, newRevision)));
  }

  async function publish() {
    if (!ready) return;
    setMessage(null);
    setBusy(status === "published" ? "Publishing…" : "Saving…");
    const supabase = createClient();
    const oldHtml = existing ? await fetchBase(kind, existing) : "";
    const typed = editorHtml();
    if (!typed) { setBusy(""); return; }
    const html = buildSop(typed, fields, false, newRevision);
    const docs = supabase.storage.from("sop-docs");
    const asHtml = (s: string) => new Blob([s], { type: "text/html" });

    let moved = false;
    try {
      if ((!existing || renamed) && sops.some((s) => s.id === id)) throw new Error(`${id} is already used. Pick another ID.`);
      if (existing && oldHtml) {
        const { error } = await docs.upload(`archive/${existing.id}-rev${existing.revision}-${Date.now()}.html`, asHtml(oldHtml));
        if (error) throw error;
      }
      if (!existing || renamed) {
        // Someone may have used the ID since this page was opened.
        const { data: taken } = await supabase.from("sops").select("id").eq("id", id).maybeSingle();
        if (taken) throw new Error(`${id} is already used. Pick another ID.`);
      }
      const up = await docs.upload(`${id}.html`, asHtml(html), { upsert: true });
      if (up.error) throw up.error;

      if (renamed) {
        // Moves sign-offs, assignments, quizzes and chart links to the new ID in one go.
        const { error } = await supabase.rpc("rename_document", { old_id: editing.id, new_id: id });
        if (error) {
          await docs.remove([`${id}.html`]);
          throw new Error(error.code === "PGRST202"
            ? "changing an ID needs a one-time database update first (0015_rename_document.sql). Put the old ID back to save your other changes."
            : error.message);
        }
        moved = true;
        await docs.remove([`${editing.id}.html`]);
      }

      const { error: sopError } = await supabase.from("sops").upsert({
        id, title: title.trim(), revision: rev, department_id: deptId || null, status,
        kind, for_everyone: everyone, updated_at: new Date().toISOString(),
      });
      if (sopError) throw sopError;
      await supabase.from("sop_roles").delete().eq("sop_id", id);
      if (roleIds.length) {
        const { error } = await supabase.from("sop_roles").insert(roleIds.map((role_id) => ({ sop_id: id, role_id })));
        if (error) throw error;
      }
      setEdited(false);
      if (editing) {
        router.push(`/admin/edit?saved=${id}`);
        router.refresh();
        return;
      }
      setDoc(html);
      setMessage({ ok: true, text: `${id} Rev ${rev} is ${status === "published" ? "published" : "saved as a draft"}.` });
      router.refresh();
    } catch (e) {
      setMessage({ ok: false, text: moved
        ? `The ID is now ${id} and the text is saved, but the title and details didn't save: ${(e as Error).message}. Open ${id} and save again.`
        : `Didn't save: ${(e as Error).message}` });
    } finally {
      setBusy("");
    }
  }

  const tab = (on: boolean) =>
    `h-10 flex-1 rounded-md text-sm font-semibold ${on ? "bg-btn text-white" : "text-muted hover:text-ink"}`;

  return (
    <div className="grid gap-6 lg:grid-cols-[360px_minmax(0,1fr)]">
      {preview !== null && <DocPreview html={preview} title={title.trim() || `New ${kn}`} onClose={() => setPreview(null)} />}
      <div className="flex flex-col gap-4 self-start rounded-xl border border-line bg-surface p-5">
        {editing ? (
          <div className="flex flex-col gap-1">
            <label htmlFor="doc-id" className={label}>{K.idLabel.replace(":", "")}</label>
            <input id="doc-id" className={`${input} font-mono`} value={newId} onChange={(e) => setNewId(e.target.value)} />
            <p className="text-xs text-muted">
              {renamed && SOP_ID_PATTERN.test(id)
                ? `Changes from ${editing.id} to ${id}. Sign-offs, assignments and chart links move with it. Old links to ${editing.id} will stop working.`
                : `Type, department, then a number, like ${nextFor(kind, deptId)}.`}
            </p>
            {prefix && !standard && (
              <button type="button" onClick={() => setNewId(nextFor(kind, deptId))}
                className="self-start text-sm font-semibold text-accent underline">
                Use the standard ID, {nextFor(kind, deptId)}
              </button>
            )}
          </div>
        ) : (
          <>
            <div role="tablist" aria-label="Import or create" className="flex gap-1 rounded-lg bg-surface-2 p-1 ring-1 ring-line">
              <button role="tab" aria-selected={mode === "create"} type="button" className={tab(mode === "create")} onClick={() => switchMode("create")}>
                Create
              </button>
              <button role="tab" aria-selected={mode === "import"} type="button" className={tab(mode === "import")} onClick={() => switchMode("import")}>
                Import Word file
              </button>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="kind" className={label}>1. What kind of document?</label>
              <select id="kind" className={input} value={kind} onChange={(e) => switchKind(e.target.value as Kind)}>
                <option value="sop">SOP (step-by-step procedure)</option>
                <option value="policy">Policy</option>
                <option value="handbook">Employee handbook section</option>
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="target" className={label}>2. New, or {mode === "create" ? "edit" : "replace"} one you have?</label>
              <select id="target" className={input} value={target} onChange={(e) => chooseTarget(e.target.value)}>
                <option value="">A new {kn}</option>
                {choices.map((s) => (
                  <option key={s.id} value={s.id}>{mode === "create" ? "Edit" : "Replace"} {s.id} · {s.title} (Rev {s.revision})</option>
                ))}
              </select>
              {existing && <p className="text-sm text-muted">The current version is kept in the archive.</p>}
            </div>

            {mode === "create" ? (
              !existing && (
                <button type="button" disabled={!!busy} onClick={() => okToDrop() && startEditing(kind, null)}
                  className="flex h-11 items-center justify-center gap-2 rounded-lg font-semibold text-accent ring-1 ring-accent disabled:opacity-40">
                  {doc ? `Start over from the ${kn} template` : `+ New ${kn} from template`}
                </button>
              )
            ) : (
              <div className="flex flex-col gap-1">
                <label htmlFor="file" className={label}>
                  {kind === "sop" ? "3. Scribe Word export (.docx)" : "3. Word file (.docx)"}
                </label>
                <input id="file" type="file" accept=".docx" onChange={(e) => onFile(e.target.files?.[0])} />
                {parsed && kind === "sop" && <p className="text-sm text-muted">Found {parsed.steps.length} steps.</p>}
              </div>
            )}
          </>
        )}

        <div className="flex flex-col gap-1">
          <label htmlFor="title" className={label}>Title</label>
          <input id="title" className={input} value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="dept" className={label}>Department</label>
            <select id="dept" className={input} value={deptId} onChange={(e) => changeDept(e.target.value ? Number(e.target.value) : "")}>
              {deptId === "" && <option value="">Choose…</option>}
              <option value={COMPANY}>{COMPANY_NAME}</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>
          {!editing && (
            <div className="flex flex-col gap-1">
              <label htmlFor="rev" className={label}>Revision</label>
              <input id="rev" className={input} value={rev} onChange={(e) => setRev(e.target.value)} />
            </div>
          )}
        </div>

        {!editing && !existing && (
          <div className="flex flex-col gap-1">
            <label htmlFor="new-number" className={label}>{K.idLabel.replace(":", "")}</label>
            {prefix ? (
              <>
                <div className="flex items-center gap-1 font-mono">
                  <span>{prefix}</span>
                  <input id="new-number" inputMode="numeric" maxLength={3} className={`${input} w-20`}
                    value={newId.slice(prefix.length)} onChange={(e) => setNewId(prefix + e.target.value.replace(/\D/g, ""))} />
                </div>
                <p className="text-xs text-muted">
                  {plannedIds.includes(id) && !sops.some((s) => s.id === id)
                    ? "A flowchart step already uses this ID. That step will open this document."
                    : "Filled in with the next number in order. Change it to match a flowchart step."}
                </p>
              </>
            ) : (
              <p className="text-sm text-muted">Choose a department and the next ID fills in here.</p>
            )}
          </div>
        )}

        <fieldset className="flex flex-col gap-1">
          <legend className={label}>Who is it for?</legend>
          <label className="flex items-center gap-2 pt-1 text-sm font-semibold">
            <input type="checkbox" checked={everyone} onChange={(e) => changeEveryone(e.target.checked)} />
            Everyone in the company
          </label>
          {everyone && deptId === COMPANY && (
            <p className="text-xs text-muted">Department and process owner are set to {COMPANY_NAME}.</p>
          )}
          {!everyone && (
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 pt-1 text-sm">
              {roles.filter((r) => r.department_id !== null).map((r) => (
                <label key={r.id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={roleIds.includes(r.id)}
                    onChange={(e) => setRoleIds(e.target.checked ? [...roleIds, r.id] : roleIds.filter((x) => x !== r.id))}
                  />
                  {r.name}
                </label>
              ))}
            </div>
          )}
          <p className="text-xs text-muted">Admins and the department&apos;s manager always see it.</p>
        </fieldset>

        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="by" className={label}>Revised by</label>
            <input id="by" className={input} value={by} onChange={(e) => setBy(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="status" className={label}>Status</label>
            <select id="status" className={input} value={status} onChange={(e) => setStatus(e.target.value as "published" | "draft")}>
              <option value="draft">Draft (admins only)</option>
              <option value="published">Published</option>
            </select>
          </div>
        </div>
        {editing && (
          <fieldset className="flex flex-col gap-2 text-sm">
            <legend className={label}>What kind of change is this?</legend>
            <label className="flex items-start gap-2 pt-1">
              <input type="radio" name="change" className="mt-1" checked={!newRevision}
                onChange={() => { setNewRevision(false); setRev(editing.revision); }} />
              <span><strong>Small fix.</strong> Stays Rev {editing.revision}. People who signed it don&apos;t sign again.</span>
            </label>
            <label className="flex items-start gap-2">
              <input type="radio" name="change" className="mt-1" checked={newRevision}
                onChange={() => { setNewRevision(true); setRev(nextRev(editing.revision)); }} />
              <span><strong>New revision.</strong> Everyone it applies to is asked to read and sign it again.</span>
            </label>
            {newRevision && (
              <div className="flex items-center gap-2">
                <label htmlFor="rev" className={label}>New revision number</label>
                <input id="rev" className={`${input} w-20`} value={rev} onChange={(e) => setRev(e.target.value)} />
              </div>
            )}
          </fieldset>
        )}
        {newRevision && (
          <div className="flex flex-col gap-1">
            <label htmlFor="why" className={label}>What changed</label>
            <input id="why" className={input} value={why} onChange={(e) => setWhy(e.target.value)} />
          </div>
        )}

        <button type="button" disabled={!ready || !!busy} onClick={publish}
          className="h-11 rounded-lg bg-btn font-semibold text-white disabled:opacity-40">
          {status !== "published" ? "Save draft" : editing?.status === "published" ? "Save changes" : "Publish"}
        </button>
        {!ready && !busy && <p className="text-sm text-muted">To save, {missing.join(", ")}.</p>}
        {busy && <p role="status" className="text-sm text-muted">{busy}</p>}
        {message && (
          <p role="status" className={`rounded-lg p-3 text-sm ${message.ok ? "bg-ok-bg text-ok" : "bg-danger-bg text-danger"}`}>
            {message.text}
          </p>
        )}
      </div>

      <div className="min-h-[70vh] overflow-hidden rounded-xl border border-line bg-white">
        {doc ? (
          <SopEditor
            html={doc}
            frame={frame}
            shrink={shrink}
            onEdited={() => setEdited(true)}
            onReady={() => fillOpenDoc(true)}
            onPreview={showPreview}
            onHeader={() => document.getElementById("title")?.focus()}
            note={`Click anywhere in the document to type. Change the title, ID and department in the boxes on the left.${edited ? " (edited)" : ""}`}
          />
        ) : (
          <div className="flex h-full min-h-[70vh] flex-col items-center justify-center gap-3 p-8 text-center text-muted">
            {editing ? (
              <p>{busy || "The document isn't open."}</p>
            ) : mode === "create" ? (
              <>
                <p>Start a new {kn} from the Yancey template, or pick one you have to edit it.</p>
                <button type="button" disabled={!!busy} onClick={() => startEditing(kind, null)}
                  className="h-11 rounded-lg bg-btn px-5 font-semibold text-white disabled:opacity-40">
                  + New {kn} from template
                </button>
              </>
            ) : (
              <p>Choose a Word file on the left. It opens here in the template, ready to edit.</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// A new SOP starts with three numbered steps to type over.
function starterSteps(html: string, k: Kind): string {
  if (k !== "sop") return html;
  const steps = [1, 2, 3]
    .map((i) => `<div data-custom-style="List Paragraph"><p><strong>${i}.</strong> Describe step ${i}: one action, who does it, and the result.</p></div>`)
    .join("\n");
  return html.replace(/(<h1 id="procedure">[\s\S]*?<\/h1>\s*<p>[\s\S]*?<\/p>)/, `$1\n${steps}`);
}
