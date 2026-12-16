"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { modernizeSop, sopMetaHtml } from "@/lib/sop-layout";
import { tidyForSave } from "@/lib/sop-editor";
import SopEditor from "@/components/SopEditor";

type Kind = "sop" | "policy" | "handbook";
type SopRow = { id: string; title: string; revision: string; department_id: number | null; status: string; kind: Kind; for_everyone: boolean };
type Role = { id: number; name: string; department_id: number | null };
type Department = { id: number; name: string };
type Step = { html: string; imgs: string[] };
type Parsed = { title: string; desc: string; steps: Step[] };

const SOP_ID = /^SOP-[A-Z]{3}-\d{3}$/;

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const today = () => {
  const d = new Date();
  const z = (n: number) => String(n).padStart(2, "0");
  return `${z(d.getMonth() + 1)}-${z(d.getDate())}-${String(d.getFullYear()).slice(2)}`;
};

const nextRev = (rev: string) => String(Number(rev || "0") + 1).padStart(2, "0");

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

// Put the Scribe content into the Yancey SOP layout: the SOP's current
// version if it has one, otherwise the blank template. With content=false
// only the header, details table and revision history are refreshed, so
// edits typed into the preview are kept.
function buildSop(base: string, f: Fields, content = true): string {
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

  d.title = f.title;
  const ht = d.querySelector("h1.title");
  if (ht) ht.textContent = f.title;
  const tt = d.querySelector('[data-custom-style="Title"]');
  if (tt) tt.innerHTML = `<p>${esc(f.title)}</p>`;
  const meta = d.querySelector(".sopmeta");
  if (meta) meta.outerHTML = sopMetaHtml(f.dept, f.id, f.rev).replace("SOP ID:", f.idLabel);
  const owner = row(/Document owner/i);
  if (owner && /^\[/.test(owner.cells[1].textContent!.trim()) && f.by) owner.cells[1].textContent = f.by;
  const po = row(/Process owner/i);
  if (po && /^\[/.test(po.cells[1].textContent!.trim())) po.cells[1].textContent = f.dept;
  row(/Effective date/i, f.date);
  row(/Document status/i, f.status);
  row(/Supersedes/i, f.supersedes);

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
  if (tb) {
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

const KINDS: Record<Kind, { title: string; blurb: string; name: string; prefix: string; idLabel: string; template: string; why: string }> = {
  sop: { title: "SOP", blurb: "A step-by-step procedure: how to do a job, with numbered steps and screenshots.", name: "SOP", prefix: "SOP-", idLabel: "SOP ID:", template: "/sop-template.html", why: "Imported from Scribe" },
  policy: { title: "Policy", blurb: "A company rule people must follow and sign off on. Shows under Policies, not with SOPs.", name: "Policy", prefix: "SOP-POL-", idLabel: "Policy ID:", template: "/policy-template.html", why: "Imported from Word" },
  handbook: { title: "Handbook", blurb: "A section of the employee handbook: benefits, how we work. Everyone can read it.", name: "Handbook section", prefix: "SOP-HBK-", idLabel: "Document ID:", template: "/policy-template.html", why: "Imported from Word" },
};

// The next unused ID with this prefix, like SOP-POL-004.
function nextId(prefix: string, sops: SopRow[]): string {
  const n = sops.filter((s) => s.id.startsWith(prefix)).map((s) => Number(s.id.slice(-3)) || 0);
  return prefix + String(Math.max(0, ...n) + 1).padStart(3, "0");
}

export default function ImportForm({
  sops, roles, departments, sopRoles, me, initialKind = "sop",
}: {
  initialKind?: Kind;
  sops: SopRow[];
  roles: Role[];
  departments: Department[];
  sopRoles: { sop_id: string; role_id: number }[];
  me: string;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"create" | "import">("create");
  const [kind, setKind] = useState<Kind>(initialKind);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [wordBody, setWordBody] = useState<string | null>(null);
  const [target, setTarget] = useState(""); // existing SOP id, or "" for a new one
  const [newId, setNewId] = useState(initialKind === "sop" ? "" : nextId(KINDS[initialKind].prefix, sops));
  const [title, setTitle] = useState("");
  const [deptId, setDeptId] = useState<number | "">("");
  const [roleIds, setRoleIds] = useState<number[]>([]);
  const [everyone, setEveryone] = useState(initialKind === "handbook");
  const [rev, setRev] = useState("00");
  const [by, setBy] = useState(me);
  const [why, setWhy] = useState("Initial release");
  const [status, setStatus] = useState<"published" | "draft">("draft");
  const [doc, setDoc] = useState("");
  const [busy, setBusy] = useState("");
  const frame = useRef<HTMLIFrameElement>(null);
  const lastFile = useRef<File | null>(null);
  const [edited, setEdited] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const K = KINDS[kind];
  const kn = kind === "sop" ? "SOP" : K.name.toLowerCase();
  const choices = sops.filter((s) => (s.kind ?? "sop") === kind);
  const existing = choices.find((s) => s.id === target) ?? null;
  const id = existing ? existing.id : newId.trim().toUpperCase();
  const deptName = departments.find((d) => d.id === deptId)?.name ?? "";
  const roleNames = roles.filter((r) => roleIds.includes(r.id)).map((r) => r.name).join(", ");
  const hasContent = mode === "create" ? !!doc : kind === "sop" ? !!parsed : wordBody !== null;
  const missing = [
    !hasContent && (mode === "create" ? "start a document" : "upload the Word file"),
    !SOP_ID.test(id) && `enter an ID like ${kind === "sop" ? "SOP-PRD-003" : nextId(K.prefix, sops)}`,
    !title.trim() && "add a title",
    deptId === "" && kind === "sop" && "choose a department",
  ].filter(Boolean) as string[];
  const ready = missing.length === 0;

  const fields = useMemo<Fields>(() => ({
    id: id || "[SOP-XXX]", title: title.trim() || parsed?.title || `[${K.name} Title]`, rev, date: today(), by, why,
    status: status === "published" ? "Published" : "Draft",
    dept: [deptName || (everyone ? "Company-wide" : ""), roleNames].filter(Boolean).join(" · "),
    supersedes: existing ? `${existing.id} Rev ${existing.revision}` : "N/A",
    desc: parsed?.desc ?? "", steps: parsed?.steps ?? [], idLabel: K.idLabel,
  }), [parsed, id, title, rev, by, why, status, deptName, roleNames, existing, everyone, K]);

  const okToDrop = () => !edited || window.confirm("Your typed changes in the editor will be lost. Carry on?");

  async function fetchBase(k: Kind, s: SopRow | null): Promise<string> {
    if (s) {
      const res = await fetch(`/sops/${s.id}/doc`);
      if (res.ok) return res.text();
    }
    return (await fetch(KINDS[k].template)).text();
  }

  function resetDoc() {
    lastFile.current = null;
    setDoc("");
    setEdited(false);
    setParsed(null);
    setWordBody(null);
  }

  // A blank template (or the chosen document's current version) in the editor.
  async function startEditing(k: Kind, s: SopRow | null) {
    setBusy("Opening the template…");
    setMessage(null);
    const base = await fetchBase(k, s);
    const html = s ? modernizeSop(base) : buildSop(base, { ...fields, id: newId || "[SOP-XXX]", idLabel: KINDS[k].idLabel }, false);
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
    setNewId(k === "sop" ? "" : nextId(KINDS[k].prefix, sops));
    setEveryone(k === "handbook");
    resetDoc();
    if (mode === "import") setWhy(KINDS[k].why);
  }

  async function onFile(file: File | undefined, s: SopRow | null = existing, ask = true) {
    if (!file) return;
    if (ask && !okToDrop()) return;
    lastFile.current = file;
    setMessage(null);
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
    setTarget(value);
    const s = choices.find((x) => x.id === value) ?? null;
    if (!s) {
      setRev("00");
      setWhy(mode === "create" ? "Initial release" : K.why);
      setTitle("");
      if (mode === "create") resetDoc();
      else if (lastFile.current) await onFile(lastFile.current, null, false);
      return;
    }
    setTitle(s.title);
    setDeptId(s.department_id ?? "");
    setRoleIds(sopRoles.filter((r) => r.sop_id === s.id).map((r) => r.role_id));
    setEveryone(s.for_everyone);
    setRev(nextRev(s.revision));
    setWhy(mode === "create" ? "Updated in the editor" : kind === "sop" ? "Updated from Scribe export" : "Updated from Word");
    if (mode === "create") await startEditing(kind, s);
    // Re-read the Word file into this document's current version.
    else if (lastFile.current) await onFile(lastFile.current, s, false);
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

  async function publish() {
    if (!ready) return;
    setMessage(null);
    setBusy(status === "published" ? "Publishing…" : "Saving…");
    const supabase = createClient();
    const oldHtml = existing ? await fetchBase(kind, existing) : "";
    const typed = editorHtml();
    if (!typed) { setBusy(""); return; }
    const html = buildSop(typed, fields, false);
    const docs = supabase.storage.from("sop-docs");
    const asHtml = (s: string) => new Blob([s], { type: "text/html" });

    try {
      if (!existing && sops.some((s) => s.id === id)) throw new Error(`${id} is already used. Pick another ID.`);
      if (existing && oldHtml) {
        const { error } = await docs.upload(`archive/${existing.id}-rev${existing.revision}-${Date.now()}.html`, asHtml(oldHtml));
        if (error) throw error;
      }
      const up = await docs.upload(`${id}.html`, asHtml(html), { upsert: true });
      if (up.error) throw up.error;

      const { error: sopError } = await supabase.from("sops").upsert({
        id, title: title.trim(), revision: rev, department_id: deptId === "" ? null : deptId, status,
        kind, for_everyone: everyone, updated_at: new Date().toISOString(),
      });
      if (sopError) throw sopError;
      await supabase.from("sop_roles").delete().eq("sop_id", id);
      if (roleIds.length) {
        const { error } = await supabase.from("sop_roles").insert(roleIds.map((role_id) => ({ sop_id: id, role_id })));
        if (error) throw error;
      }
      setDoc(html);
      setEdited(false);
      setMessage({ ok: true, text: `${id} Rev ${rev} is ${status === "published" ? "published" : "saved as a draft"}.` });
      router.refresh();
    } catch (e) {
      setMessage({ ok: false, text: `Didn't save: ${(e as Error).message}` });
    } finally {
      setBusy("");
    }
  }

  const tab = (on: boolean) =>
    `h-10 flex-1 rounded-md text-sm font-semibold ${on ? "bg-btn text-white" : "text-muted hover:text-ink"}`;

  return (
    <div className="flex flex-col gap-6">
    <div role="radiogroup" aria-label="What are you writing?" className="grid gap-3 sm:grid-cols-3">
      {(["sop", "policy", "handbook"] as Kind[]).map((k) => {
        const on = k === kind;
        return (
          <button key={k} type="button" role="radio" aria-checked={on} onClick={() => switchKind(k)}
            className={`flex flex-col items-start gap-1 rounded-xl border-2 p-4 text-left transition ${
              on ? "border-accent bg-accent/10 shadow-[var(--shadow)]" : "border-line bg-surface hover:border-accent/50"}`}>
            <span className="flex w-full items-center justify-between">
              <span className={`font-display text-xl font-bold ${on ? "text-accent" : ""}`}>{KINDS[k].title}</span>
              <span aria-hidden className={`size-4 rounded-full border-2 ${on ? "border-accent bg-accent" : "border-line"}`} />
            </span>
            <span className="text-sm text-muted">{KINDS[k].blurb}</span>
          </button>
        );
      })}
    </div>
    <div className="grid gap-6 lg:grid-cols-[360px_minmax(0,1fr)]">
      <div className="flex flex-col gap-4 self-start rounded-xl border border-line bg-surface p-5">
        <div role="tablist" aria-label="Import or create" className="flex gap-1 rounded-lg bg-surface-2 p-1 ring-1 ring-line">
          <button role="tab" aria-selected={mode === "create"} type="button" className={tab(mode === "create")} onClick={() => switchMode("create")}>
            Create
          </button>
          <button role="tab" aria-selected={mode === "import"} type="button" className={tab(mode === "import")} onClick={() => switchMode("import")}>
            Import Word file
          </button>
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="target" className={label}>1. New, or {mode === "create" ? "edit" : "replace"} one you have?</label>
          <select id="target" className={input} value={target} onChange={(e) => chooseTarget(e.target.value)}>
            <option value="">A new {kn}</option>
            {choices.map((s) => (
              <option key={s.id} value={s.id}>{mode === "create" ? "Edit" : "Replace"} {s.id} · {s.title} (Rev {s.revision})</option>
            ))}
          </select>
          {!existing && (
            <input aria-label="New ID" placeholder={kind === "sop" ? "New SOP ID, like SOP-PRD-003" : `New ID, like ${nextId(K.prefix, sops)}`}
              className={input} value={newId} onChange={(e) => setNewId(e.target.value)} />
          )}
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
              {kind === "sop" ? "2. Scribe Word export (.docx)" : "2. Word file (.docx)"}
            </label>
            <input id="file" type="file" accept=".docx" onChange={(e) => onFile(e.target.files?.[0])} />
            {parsed && kind === "sop" && <p className="text-sm text-muted">Found {parsed.steps.length} steps.</p>}
          </div>
        )}

        <div className="flex flex-col gap-1">
          <label htmlFor="title" className={label}>Title</label>
          <input id="title" className={input} value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="dept" className={label}>Department{kind !== "sop" && " (optional)"}</label>
            <select id="dept" className={input} value={deptId} onChange={(e) => setDeptId(e.target.value ? Number(e.target.value) : "")}>
              <option value="">{kind === "sop" ? "Choose…" : "None"}</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="rev" className={label}>Revision</label>
            <input id="rev" className={input} value={rev} onChange={(e) => setRev(e.target.value)} />
          </div>
        </div>

        <fieldset className="flex flex-col gap-1">
          <legend className={label}>Who is it for?</legend>
          <label className="flex items-center gap-2 pt-1 text-sm font-semibold">
            <input type="checkbox" checked={everyone} onChange={(e) => setEveryone(e.target.checked)} />
            Everyone in the company
          </label>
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
        <div className="flex flex-col gap-1">
          <label htmlFor="why" className={label}>What changed</label>
          <input id="why" className={input} value={why} onChange={(e) => setWhy(e.target.value)} />
        </div>

        <button type="button" disabled={!ready || !!busy} onClick={publish}
          className="h-11 rounded-lg bg-btn font-semibold text-white disabled:opacity-40">
          {status === "published" ? `Publish ${kn}` : `Save ${kn} as draft`}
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
            note={`Writing a${kind === "sop" ? "n SOP" : ` ${kn}`}. Click anywhere in the document to type. The title, ID, department and revision come from the boxes on the left when you save.${edited ? " (edited)" : ""}`}
          />
        ) : (
          <div className="flex h-full min-h-[70vh] flex-col items-center justify-center gap-3 p-8 text-center text-muted">
            {mode === "create" ? (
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
