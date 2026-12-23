"use client";

import { useRef, useState, type RefObject } from "react";
import { addPicture, addSection, addStep, addTable, addTableRow, addToContents, contentsLineTyped, HEADER_BLOCKS, LOCKED_BLOCKS, refreshContents, removeFromContents, setUpContents } from "@/lib/sop-editor";

// A Word-style editor for an SOP or policy page. The page shows in an iframe
// exactly as readers will see it, and the admin types straight into it.
// Scripts never run in it (the sandbox has no allow-scripts); same-origin
// only lets this page read the edited document back when saving.

const CONTENTS_HINT = "The Table of Contents lists your section headings. Click a line to change its wording, or press × to take it off. To add an item, click a line in the document and press + Contents item, or press + Section for a new one.";
const CONTENTS_LINE_HINT = "This changes the wording in the Table of Contents only. The section heading stays as it is, and the link still works. Clear the line to go back to the heading's wording.";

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
  const [putBack, setPutBack] = useState<{ run: () => void } | null>(null);
  const say = (text: string, undo?: () => void) => { setHint(text); setPutBack(undo ? { run: undo } : null); };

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
    setUpContents(d);
    const contentsLine = (e: Event) => (e.target as Element).closest?.<HTMLInputElement>("nav.toc input") ?? null;
    d.addEventListener("input", (e) => {
      const line = contentsLine(e);
      if (line) contentsLineTyped(d, line);
      refreshContents(d);
      onEdited();
    });
    onReady();
    // The title, department, ID and revision come from the form when saving,
    // so typing over them here would be lost. A click goes to the form instead.
    d.querySelectorAll(LOCKED_BLOCKS).forEach((el) => el.setAttribute("contenteditable", "false"));
    d.querySelectorAll(HEADER_BLOCKS).forEach((el) => el.addEventListener("click", onHeader));
    // The Table of Contents fills itself in from the section headings. Each
    // line's wording can be changed there, or the line taken off.
    d.addEventListener("focusin", (e) => { if (contentsLine(e)) say(CONTENTS_LINE_HINT); });
    d.addEventListener("focusout", (e) => { if (contentsLine(e)) setTimeout(() => refreshContents(d)); });
    d.addEventListener("keydown", (e) => {
      const line = contentsLine(e);
      if (line && (e.key === "Enter" || e.key === "Escape")) { e.preventDefault(); line.blur(); }
    });
    // Pressing × mustn't end typing first, or the list could shift under the click.
    d.addEventListener("mousedown", (e) => { if ((e.target as Element).closest?.("nav.toc button")) e.preventDefault(); });
    d.addEventListener("click", (e) => {
      const x = (e.target as Element).closest?.("nav.toc button");
      if (!x) return;
      const gone = removeFromContents(d, x.closest("a")!);
      if (!gone) return;
      onEdited();
      say(
        gone.stillHeading
          ? `"${gone.name}" is off the Table of Contents. The section itself is still in the document.`
          : `"${gone.name}" is off the Table of Contents. Its text is still in the document, as a normal line.`,
        () => { gone.undo(); onEdited(); say(""); },
      );
    });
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
        run: (d) => { if (!addToContents(d)) say(CONTENTS_HINT); },
      },
      { label: "+ Table", title: "Add a table", run: addTable },
      {
        label: "+ Row", title: "Add a row under the table row you're in",
        run: (d) => { if (!addTableRow(d)) say("Click inside a table first, then + Row."); },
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
                onClick={() => { say(""); act(b.run); }}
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
        {putBack && (
          <button type="button" onClick={putBack.run} className="ml-2 font-semibold underline">Put it back</button>
        )}
      </p>
      <iframe ref={frame} title="SOP editor" srcDoc={html} sandbox="allow-same-origin"
        onLoad={onLoad} className="min-h-[75vh] w-full flex-1 bg-white" />
    </div>
  );
}
