"use client";

import { useEffect, useState } from "react";
import Icon from "@/components/Icon";

const LOOK_ONLY = "Look only. Nothing you do here is saved.";

// Always on screen while an admin previews the site as someone else: says who,
// and gets them back out. Also stops forms before they're sent, since the
// site turns every change away during a preview.
export default function PreviewBar({ who, role }: { who: string | null; role: string | null }) {
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const stop = (e: SubmitEvent) => {
      const form = e.target as HTMLFormElement;
      const action = form.getAttribute("action") ?? "";
      if (form.method === "get" || action.startsWith("/preview/") || action.startsWith("/auth/")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setBlocked(true);
      clearTimeout(t);
      t = setTimeout(() => setBlocked(false), 5000);
    };
    window.addEventListener("submit", stop, true);
    return () => { window.removeEventListener("submit", stop, true); clearTimeout(t); };
  }, []);

  return (
    <>
      {/* Room to scroll the end of the page clear of the bar. */}
      <div aria-hidden className="h-36 sm:h-24 print:hidden" />
      <aside aria-label="Preview" className="fixed inset-x-3 bottom-3 z-[55] mx-auto flex max-w-3xl flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border-2 border-brand bg-[#121110] px-4 py-3 text-white shadow-2xl sm:bottom-5 lg:left-68 lg:right-4 print:hidden">
        <span className="text-[#f68c3a]"><Icon name="eye" className="size-6" /></span>
        <div className="min-w-0 flex-1 basis-48">
          <p className="font-bold">
            {who ? <>Previewing as {who}{role && <span className="font-normal text-white/75"> · {role}</span>}</> : "This preview isn't available any more"}
          </p>
          <p role="status" className={`text-sm ${blocked ? "font-semibold text-[#f68c3a]" : "text-white/75"}`}>
            {blocked ? "That button is off in a preview, so nothing was sent." : who ? LOOK_ONLY : "Exit to go back to your own view."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <form action="/preview/stop" method="post">
            <input type="hidden" name="back" value="/admin/preview" />
            <button type="submit" className="h-10 rounded-xl border border-white/30 px-4 text-sm font-semibold hover:border-white">Switch</button>
          </form>
          <form action="/preview/stop" method="post"
            onSubmit={(e) => { (e.currentTarget.elements.namedItem("back") as HTMLInputElement).value = location.pathname + location.search; }}>
            <input type="hidden" name="back" defaultValue="/" />
            <button type="submit" className="h-10 rounded-xl bg-btn px-4 text-sm font-semibold text-white hover:bg-btn-hover">Exit preview</button>
          </form>
        </div>
      </aside>
    </>
  );
}
