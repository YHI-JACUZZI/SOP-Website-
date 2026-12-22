"use client";

/** "Open all" / "Close all" buttons for the team progress accordion. */
export default function AccordionToggle() {
  const setAll = (open: boolean) =>
    document.querySelectorAll<HTMLDetailsElement>("details.team-person").forEach((d) => (d.open = open));
  return (
    <div className="flex justify-end gap-3 text-sm">
      <button type="button" onClick={() => setAll(true)} className="font-semibold text-accent underline">Open all</button>
      <button type="button" onClick={() => setAll(false)} className="font-semibold text-accent underline">Close all</button>
    </div>
  );
}
