"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createMap, type Hop, type MapApi, type MapInput, type Selected } from "@/lib/process-map/engine";

type SopInfo = { id: string; title: string; status: string };
type Owner = { key: string; label: string; color: string };

const LINE_KEY = "map-line";

export default function ProcessMap({
  input, sops, owners, myOwner, isAdmin, focus,
}: {
  input: MapInput;
  sops: SopInfo[];
  owners: { departments: Owner[]; roles: Owner[] };
  myOwner: string | null;
  isAdmin: boolean;
  focus: { sop?: string; chart?: string; step?: string };
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const api = useRef<MapApi | null>(null);
  const [sel, setSel] = useState<Selected | null>(null);
  const [path, setPath] = useState<Hop[]>([]);
  const [line, setLine] = useState("");
  const [owner, setOwner] = useState("");
  const [keyOpen, setKeyOpen] = useState(false);
  const [hint, setHint] = useState(true);
  const [failed, setFailed] = useState(false);
  const sopById = new Map(sops.map((s) => [s.id, s]));
  const lineName = Object.fromEntries(input.lines.map((l) => {
    const p = l.parent ? input.lines.find((x) => x.key === l.parent) : null;
    return [l.key, p ? `${p.name}: ${l.name}` : l.name];
  }));
  const topLines = input.lines.filter((l) => !l.parent);
  const subsOf = (k: string) => input.lines.filter((l) => l.parent === k);
  const parentOf = (k: string) => input.lines.find((l) => l.key === k)?.parent ?? null;
  // The sub-type dropdown under a product line tab.
  const [menu, setMenu] = useState<{ key: string; left: number; top: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return;
      if (e instanceof PointerEvent && (e.target as Element)?.closest?.(".pm-menu, .pm-seg")) return;
      setMenu(null);
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    window.addEventListener("resize", close);
    menuRef.current?.querySelector<HTMLButtonElement>("button[aria-checked='true']")?.focus();
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", close);
      window.removeEventListener("resize", close);
    };
  }, [menu]);
  const pickLine = (k: string) => { setMenu(null); api.current?.setLine(k); };
  const openMenu = (k: string, btn: HTMLElement) => {
    if (menu?.key === k) { setMenu(null); return; }
    const r = btn.getBoundingClientRect();
    setMenu({ key: k, left: Math.min(r.left, window.innerWidth - 220), top: r.bottom + 6 });
  };

  useEffect(() => {
    const stage = stageRef.current, svg = svgRef.current;
    if (!stage || !svg) return;
    let hintTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      api.current = createMap(stage, svg, input, {
        onSelect: setSel,
        onCrumbs: setPath,
        onLine: (l) => {
          setLine(l);
          try { localStorage.setItem(LINE_KEY, l); } catch { /* private window */ }
        },
        onInteract: () => { if (!hintTimer) hintTimer = setTimeout(() => setHint(false), 5000); },
      });
    } catch {
      setFailed(true);
      return;
    }
    let saved = "";
    try { saved = localStorage.getItem(LINE_KEY) ?? ""; } catch { /* private window */ }
    if (saved && input.lines.some((l) => l.key === saved)) api.current.setLine(saved);
    // Opened from an SOP page or a link to one step.
    const t = setTimeout(() => {
      if (focus.sop) api.current?.showSop(focus.sop);
      else if (focus.chart && focus.step) api.current?.showStep(focus.chart, focus.step);
    }, 1150);
    return () => {
      clearTimeout(t);
      if (hintTimer) clearTimeout(hintTimer);
      api.current?.destroy();
      api.current = null;
    };
    // The map is built once per page load; the server sends fresh data on navigation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pickOwner = (v: string) => { setOwner(v); api.current?.setHighlight(v); };
  const allOwners = [...owners.departments, ...owners.roles];
  const sopInfo = sel?.sop ? sopById.get(sel.sop) : undefined;

  return (
    <div className="pmap">
      <div className="pm-top">
        <h1>Processes</h1>
        <div className="pm-tools">
          {input.lines.length > 0 && (
            <div className="pm-seg" role="group" aria-label="Product line">
              <button type="button" aria-pressed={line === ""} onClick={() => pickLine("")}>All lines</button>
              {topLines.map((l) => {
                const subs = subsOf(l.key);
                const on = line === l.key || parentOf(line) === l.key;
                if (!subs.length) {
                  return <button key={l.key} type="button" aria-pressed={on} onClick={() => pickLine(l.key)}>{l.name}</button>;
                }
                const sub = parentOf(line) === l.key ? subs.find((x) => x.key === line) : null;
                return (
                  <button key={l.key} type="button" aria-pressed={on} aria-haspopup="menu" aria-expanded={menu?.key === l.key}
                    className="pm-drop" onClick={(e) => openMenu(l.key, e.currentTarget)}>
                    <span>{sub ? `${l.name}: ${sub.name}` : l.name}</span>
                    <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5l3 3 3-3" /></svg>
                  </button>
                );
              })}
            </div>
          )}
          {menu && (
            <div className="pm-menu" role="menu" ref={menuRef} style={{ left: menu.left, top: menu.top }}
              aria-label={`${lineName[menu.key]} types`}>
              <button type="button" role="menuitemradio" aria-checked={line === menu.key} onClick={() => pickLine(menu.key)}>
                All {lineName[menu.key]}
              </button>
              <hr />
              {subsOf(menu.key).map((s) => (
                <button key={s.key} type="button" role="menuitemradio" aria-checked={line === s.key} onClick={() => pickLine(s.key)}>
                  {s.name}
                </button>
              ))}
              {isAdmin && <><hr /><Link href="/admin/lines" className="pm-menu-edit">Edit types</Link></>}
            </div>
          )}
          <label>
            <span>Highlight</span>
            <select value={owner} onChange={(e) => pickOwner(e.target.value)} aria-label="Highlight steps for">
              <option value="">Everyone</option>
              {myOwner && <option value={myOwner}>My steps</option>}
              {owners.departments.length > 0 && (
                <optgroup label="Departments">
                  {owners.departments.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                </optgroup>
              )}
              {owners.roles.length > 0 && (
                <optgroup label="Roles">
                  {owners.roles.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                </optgroup>
              )}
            </select>
          </label>
          {isAdmin && <Link href={`/map/${sel?.chartId ?? input.rootId}`} className="pm-edit">Edit charts</Link>}
        </div>
      </div>

      <div className="pm-stage" ref={stageRef}>
        <svg ref={svgRef} className="pm-svg" role="application" aria-label="Company process map. Zoom into a card to open the steps inside.">
          <defs>
            <filter id="pm-glow" x="-60%" y="-80%" width="220%" height="260%"><feGaussianBlur stdDeviation="13" /></filter>
          </defs>
        </svg>
        {failed && <p className="pm-empty">There are no charts to show yet.</p>}

        <nav className="pm-crumbs" aria-label="Where you are">
          <button type="button" onClick={() => api.current?.home()}>
            {line ? `Whole company · ${lineName[line] ?? line}` : "Whole company"}
          </button>
          {path.map((p) => (
            <span key={p.uid} style={{ display: "contents" }}>
              <span aria-hidden="true">›</span>
              <button type="button" onClick={() => api.current?.dive(p.uid)}>{p.label}</button>
            </span>
          ))}
        </nav>

        {hint && (
          <p className="pm-hint">
            <b>Scroll or pinch to zoom.</b> A card with a stack behind it opens up as you zoom in, or click it to dive straight in.
            Click a step for its SOP. Esc or double-click goes back up.
          </p>
        )}

        <div className="pm-key">
          <button type="button" aria-expanded={keyOpen} aria-controls="pm-legend" onClick={() => setKeyOpen((o) => !o)}>Key</button>
          {keyOpen && (
            <div className="pm-legend" id="pm-legend">
              <h3>Who does it</h3>
              <ul>
                {allOwners.map((o) => <li key={o.key}><i style={{ background: `var(--r-${o.color}, var(--muted))` }} />{o.label}</li>)}
              </ul>
              <h3>Symbols</h3>
              <ul>
                <li><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" style={{ fill: "var(--pm-done)" }} /><path d="M8 12l3 3 5-6" stroke="#fff" strokeWidth="2.2" fill="none" strokeLinecap="round" /></svg>You signed off its SOP</li>
                <li><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="7" width="15" height="12" rx="3" style={{ fill: "var(--pm-surface2)", stroke: "var(--pm-line)" }} /><rect x="3" y="4" width="15" height="12" rx="3" style={{ fill: "var(--pm-surface)", stroke: "var(--pm-muted)" }} /></svg>Stacked card: has steps inside. Zoom in or click to open</li>
                <li><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="7" width="7" height="7" rx="1.5" style={{ fill: "none", stroke: "var(--pm-accent)" }} strokeWidth="1.6" /><rect x="6" y="10" width="7" height="7" rx="1.5" style={{ fill: "var(--pm-accent)" }} /><text x="15" y="17" fontSize="9" fontWeight="800" style={{ fill: "var(--pm-accent)" }}>7</text></svg>How many steps are inside</li>
                <li><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l9 9-9 9-9-9z" style={{ fill: "var(--pm-surface)", stroke: "var(--pm-muted)" }} strokeWidth="1.5" /></svg>Yes / no decision</li>
                <li><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="6" width="20" height="10" rx="4" style={{ fill: "color-mix(in srgb, var(--pm-accent) 18%, var(--pm-surface))", stroke: "var(--pm-accent)" }} /></svg>Product line tag: the step differs by line, or is only used on some lines</li>
                <li><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12h16" style={{ stroke: "var(--pm-accent)" }} strokeWidth="2.4" strokeDasharray="4 3" /><path d="M22 12l-6-4v8z" style={{ fill: "var(--pm-accent)" }} /></svg>Moving orange arrows: what comes before and after the step you point at</li>
              </ul>
            </div>
          )}
        </div>

        <div className="pm-zoom">
          <button type="button" aria-label="Zoom in" onClick={() => api.current?.zoomBy(1.8)}>+</button>
          <button type="button" aria-label="Zoom out" onClick={() => api.current?.zoomBy(1 / 1.8)}>−</button>
          <button type="button" aria-label="Whole company" title="Whole company" onClick={() => api.current?.home()}>⌂</button>
        </div>

        <div className={`pm-panel${sel ? " open" : ""}`} aria-live="polite">
          {sel && (
            <>
              <button type="button" className="x" aria-label="Close" onClick={() => api.current?.close()}>×</button>
              {sel.trail && <p className="where">{sel.trail}</p>}
              <h2>{sel.label}</h2>
              <span className="pm-who" style={{ "--rc": `var(--r-${sel.color}, var(--muted))` } as React.CSSProperties}><i />{sel.laneLabel}</span>
              {sel.desc && <p className="desc">{sel.desc}</p>}
              {sel.sop && (sopInfo ? (
                <Link className="pm-sop" href={`/sops/${sopInfo.id}`}>
                  <b>{sopInfo.id}</b>
                  <span>{sel.sopIsPart ? `Part of ${sopInfo.title}` : sopInfo.title}{sopInfo.status === "draft" ? " (draft)" : ""}</span>→
                </Link>
              ) : (
                <p className="pm-sop none"><b>{sel.sop}</b><span>No SOP you can open yet.</span></p>
              ))}
              {!sel.decision && sel.sop && !sel.sopIsPart && (
                <p className={`status${sel.done ? " ok" : ""}`}>{sel.done ? "✓ You signed this off" : "Not signed off by you yet"}</p>
              )}
              {(sel.versionLines.length > 0 || sel.onlyLines) && (
                <>
                  <h3>{sel.onlyLines ? "Only used for" : "Has its own version for"}</h3>
                  <div className="pm-lchips">
                    {(sel.onlyLines ?? sel.versionLines).map((l) => (
                      <button key={l} type="button" className="pm-lchip" aria-pressed={l === sel.line}
                        onClick={() => api.current?.setLine(l === sel.line ? "" : l)}>{lineName[l] ?? l}</button>
                    ))}
                  </div>
                </>
              )}
              {sel.kids > 0 && (
                <button type="button" className="pm-dive" onClick={() => api.current?.dive(sel.uid)}>Open the {sel.kids} steps inside</button>
              )}
              {sel.prev.length > 0 && (
                <>
                  <h3>Comes from</h3>
                  {sel.prev.map((m) => <button key={m.uid} type="button" className="pm-hop" onClick={() => api.current?.select(m.uid)}><i>←</i>{m.label}</button>)}
                </>
              )}
              {sel.next.length > 0 && (
                <>
                  <h3>Goes to</h3>
                  {sel.next.map((m) => <button key={m.uid} type="button" className="pm-hop" onClick={() => api.current?.select(m.uid)}><i>→</i>{m.label}</button>)}
                </>
              )}
              {isAdmin && sel.note && <p className="pm-note">Needs confirming: {sel.note}</p>}
              {isAdmin && <Link className="admin" href={`/map/${sel.chartId}`}>Edit this chart →</Link>}
              <p className="keys">Arrow keys move to the next connected step in that direction.</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
