"use client";

import { useRef, useState, type RefObject } from "react";
import { addPicture, addSection, addStep, addTable, addTableRow, addToContents, HEADER_BLOCKS, LOCKED_BLOCKS, refreshContents } from "@/lib/sop-editor";

// A Word-style editor for an SOP or policy page. The page shows in an iframe
// exactly as readers will see it, and the admin types straight into it.
// Scripts never run in it (the sandbox has no allow-scripts); same-origin
// only lets this page read the edited document back when saving.

const CONTENTS_HINT = "The Table of Contents lists your section headings. To add an item, click a line in the document and press + Contents item, or press + Section for a new one.";

type Btn = { label: string; title: string; run: (doc: Document) => void; className?: string };

const STYLES: [string, string][] = [
  ["p", "Normal text"],
  ["h1", "Section heading"],
  ["h2", "Sub-heading"],
  ["h3", "Small heading"],
];

export default function SopEditor({
  html, frame, onEdited, onReady, onHeader, onPreview, shrink, note,
}: {
  html: string;
  frame: RefObject<HTMLIFrameElement | null>;
  onEdited: () => void;
  onReady: () => void; // the document has loaded and can be filled in
  onHeader: () => void; // someone clicked the title or ID lines, which are set by the form
  onPreview: () => void;
  shrink: (src: string) => Promise<string>;
  note: string;
}) {
  const pick = useRef<HTMLInputElement>(null);
  const [hint, setHint] = useState("");

  const doc = () => frame.current?.contentDocument ?? null;
  const act = (fn: (d: Document) => void) => {
    const d = doc();
    if (!d) return;
    frame.current?.contentWindow?.focus();
    fn(d);
    refreshContents(d);
    onEdited();
  };
  const cmd = (name: string, value?: string) => act((d) => d.execCommand(name, false, value));

  function onLoad() {
    const d = doc();
    if (!d) return;
    d.designMode = "on";
    d.execCommand("defaultParagraphSeparator", false, "p");
    d.addEventListener("input", () => { refreshContents(d); onEdited(); });
    onReady();
    // The title, department, ID and revision come from the form when saving,
    // so typing over them here would be lost. A click goes to the form instead.
    d.querySelectorAll(LOCKED_BLOCKS).forEach((el) => el.setAttribute("contenteditable", "false"));
    d.querySelectorAll(HEADER_BLOCKS).forEach((el) => el.addEventListener("click", onHeader));
    // The Table of Contents fills itself in from the section headings.
    d.querySelector("nav.toc")?.addEventListener("click", () => setHint(CONTENTS_HINT));
    // Links in the Table of Contents shouldn't navigate while editing.
    d.addEventListener("click", (e) => {
      if ((e.target as Element).closest?.("a")) e.preventDefault();
    });
  }

  async function onPicture(file: File | undefined) {
    if (!file) return;
    const src = await new Promise<string>((res) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result));
      r.readAsDataURL(file);
    });
    const small = await shrink(src);
    act((d) => addPicture(d, small));
    if (pick.current) pick.current.value = "";
  }

  const groups: Btn[][] = [
    [
      { label: "↶", title: "Undo", run: (d) => d.execCommand("undo") },
      { label: "↷", title: "Redo", run: (d) => d.execCommand("redo") },
    ],
    [
      { label: "B", title: "Bold", run: (d) => d.execCommand("bold"), className: "font-bold" },
      { label: "I", title: "Italic", run: (d) => d.execCommand("italic"), className: "italic" },
      { label: "U", title: "Underline", run: (d) => d.execCommand("underline"), className: "underline" },
      { label: "Clear", title: "Clear formatting", run: (d) => d.execCommand("removeFormat") },
    ],
    [
      { label: "• List", title: "Bulleted list", run: (d) => d.execCommand("insertUnorderedList") },
      { label: "1. List", title: "Numbered list", run: (d) => d.execCommand("insertOrderedList") },
    ],
    [
      { label: "+ Step", title: "Add a numbered step after the one you're in (steps renumber themselves)", run: addStep },
      { label: "+ Section", title: "Add a new numbered section (it's added to the Table of Contents)", run: addSection },
      {
        label: "+ Contents item", title: "Make the line you're in a section heading and list it in the Table of Contents",
        run: (d) => { if (!addToContents(d)) setHint(CONTENTS_HINT); },
      },
      { label: "+ Table", title: "Add a table", run: addTable },
      {
        label: "+ Row", title: "Add a row under the table row you're in",
        run: (d) => { if (!addTableRow(d)) setHint("Click inside a table first, then + Row."); },
      },
    ],
  ];

  return (
    <div className="flex h-full min-h-[70vh] flex-col">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-line bg-surface px-3 py-2">
        <select
          aria-label="Text style"
          className="h-8 rounded-md border border-line bg-surface px-2 text-sm"
          defaultValue=""
          onChange={(e) => { if (e.target.value) cmd("formatBlock", `<${e.target.value}>`); e.target.value = ""; }}
        >
          <option value="" disabled>Text style…</option>
          {STYLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        {groups.map((g, i) => (
          <div key={i} className="flex overflow-hidden rounded-md border border-line">
            {g.map((b) => (
              <button
                key={b.title}
                type="button"
                title={b.title}
                aria-label={b.title}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => { setHint(""); act(b.run); }}
                className={`h-8 min-w-8 border-l border-line px-2 text-sm first:border-l-0 hover:bg-accent/10 ${b.className ?? ""}`}
              >
                {b.label}
              </button>
            ))}
          </div>
        ))}
        <button
          type="button"
          title="Add a picture or screenshot after the block you're in"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => pick.current?.click()}
          className="h-8 rounded-md border border-line px-2 text-sm hover:bg-accent/10"
        >
          + Picture
        </button>
        <button
          type="button"
          title="See the document the way your team will, with your unsaved changes"
          onClick={onPreview}
          className="ml-auto h-8 rounded-md px-3 text-sm font-semibold text-accent ring-1 ring-accent hover:bg-accent/10"
        >
          Preview
        </button>
        <input ref={pick} type="file" accept="image/*" hidden onChange={(e) => onPicture(e.target.files?.[0])} />
      </div>
      <p className="border-b border-line bg-caution-bg px-4 py-2 text-sm text-caution">
        {hint || note}
      </p>
      <iframe ref={frame} title="SOP editor" srcDoc={html} sandbox="allow-same-origin"
        onLoad={onLoad} className="min-h-[75vh] w-full flex-1 bg-white" />
    </div>
  );
}
