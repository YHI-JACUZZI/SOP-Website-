"use client";

import { useEffect, useRef } from "react";

// The document as readers will see it, over the top of the editor. The
// editor stays open underneath, so closing this carries on where it was.
export default function DocPreview({ html, title, onClose }: { html: string; title: string; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  // Without this, Table of Contents links would open the site inside the preview.
  const page = html.replace(/<head[^>]*>/i, '$&<base href="about:srcdoc">');
  useEffect(() => {
    const d = box.current;
    d?.showModal();
    return () => d?.close();
  }, []);

  return (
    <dialog ref={box} onCancel={(e) => { e.preventDefault(); onClose(); }} aria-label={`Preview of ${title}`}
      className="m-auto h-[94vh] max-h-none w-[min(72rem,96vw)] max-w-none overflow-hidden rounded-xl border border-line bg-surface p-0 text-ink backdrop:bg-black/60">
      <div className="flex h-full flex-col">
        <div className="flex flex-wrap items-center gap-3 px-5 py-3">
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-display text-xl font-bold">{title}</h2>
            <p className="text-sm text-muted">Preview. Your changes aren&apos;t saved yet.</p>
          </div>
          <button type="button" autoFocus onClick={onClose} className="h-10 rounded-lg bg-btn px-4 text-sm font-semibold text-white">
            Back to editing
          </button>
        </div>
        <iframe title={`Preview of ${title}`} srcDoc={page} sandbox="" className="w-full flex-1 border-t border-line bg-white" />
      </div>
    </dialog>
  );
}
