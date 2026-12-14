// The zoomable company map. Every chart is drawn once into one big SVG: a step
// that opens a detailed chart carries that chart inside its card, and the card
// opens up as you zoom in (or click it). Plain DOM code, because it redraws on
// every animation frame; the React page around it only shows the step drawer.

import { customRoute, type Shaped } from "./edgePath";

export type EdgeIn = { from: string; to: string; label?: string } & Shaped;

export type ChartIn = {
  id: string;
  name: string;
  summary: string | null;
  lanes: { key: string; label: string; color: string; rows?: number; role_id?: number; department_id?: number }[];
  edges: EdgeIn[];
  steps: StepIn[];
};

export type StepIn = {
  key: string;
  label: string;
  type: "step" | "decision" | "terminal" | "placeholder";
  lane: string;
  col: number;
  row: number;
  sop_id: string | null;
  drill_id: string | null;
  owner_role_id: number | null;
  owner_department_id: number | null;
  note: string | null;
  description: string | null;
  lines: string[] | null;
  versions: Record<string, Version> | null;
};

export type Version = { label?: string; sop_id?: string; drill_id?: string; description?: string };

export type MapInput = {
  rootId: string;
  charts: Record<string, ChartIn>;
  // parent: the line a sub-type sits under (Jacuzzi for Sam's Club), else null.
  lines: { key: string; name: string; parent?: string | null }[];
  roleDept: Record<number, number | null>;
  doneSops: string[];
};

export type Hop = { uid: string; label: string };
export type Selected = {
  uid: string;
  chartId: string;
  label: string;
  desc: string | null;
  note: string | null;
  laneLabel: string;
  color: string;
  sop: string | null;
  sopIsPart: boolean;
  done: boolean;
  decision: boolean;
  trail: string;
  kids: number;
  prev: Hop[];
  next: Hop[];
  versionLines: string[];
  onlyLines: string[] | null;
  line: string;
};

export type MapEvents = {
  onSelect: (s: Selected | null) => void;
  onCrumbs: (path: Hop[]) => void;
  onLine: (line: string) => void;
  onInteract: () => void;
};

export type MapApi = {
  setLine: (l: string) => void;
  setHighlight: (owner: string) => void;
  zoomBy: (f: number) => void;
  home: () => void;
  up: () => void;
  dive: (uid: string) => void;
  select: (uid: string) => void;
  close: () => void;
  showSop: (sop: string) => boolean;
  showStep: (chartId: string, key: string) => boolean;
  destroy: () => void;
};

type Lane = { label: string; color: string; rows: [number, number] };
type Edge = { a: string; b: string; label?: string; g: SVGGElement; line: SVGPathElement; ah: SVGPathElement; len: number; col: number; _t: number };
type Kids = { K: Flow; ks: number; kx: number; ky: number; kg: SVGGElement };
type Base = { label: string; sop: string | null; desc: string | null; done: boolean };

type Node = {
  id: string;
  uid: string;
  label: string;
  type: "step" | "dec" | "terminal" | "placeholder";
  col: number;
  row: number;
  color: string;
  laneLabel: string;
  owners: Set<string>;
  roles: Set<string>;
  sop: string | null;
  partOf: string | null;
  desc: string | null;
  note: string | null;
  done: boolean;
  lines: string[] | null;
  vary: Record<string, Version & { flow?: Flow | null }> | null;
  base: Base;
  vkey: string;
  kids: Flow | null;
  baseKids: Flow | null;
  flow: Flow;
  x: number; y: number; w: number; h: number;
  ax: number; ay: number; aw: number; ah: number;
  kx: number; ky: number; ks: number;
  kbox: { x: number; y: number; w: number; h: number };
  g: SVGGElement; card: SVGGElement; face: SVGGElement; stack: SVGGElement | null; kg: SVGGElement | null;
  kgs: Record<string, Kids>;
  open: boolean; off: boolean;
  _t: number; _vis: boolean; _f: number;
};

type Flow = {
  id: string;
  title: string;
  root: boolean;
  parent: Node | null;
  lanes: Lane[];
  nodes: Node[];
  edges: EdgeIn[];
  byId: Record<string, Node>;
  edgeEls: Edge[];
  g: SVGGElement;
  head: number; gut: number; maxC: number; w: number; h: number;
  ox: number; oy: number; s: number;
  behind: boolean;
};

const NS = "http://www.w3.org/2000/svg";
const COLW = 210, ROWH = 140, CW = 178, CH = 96, DW = 156, DH = 100, TWW = 150, TWH = 58, HEAD = 96, PADR = 40, PADB = 36;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const rc = (c: string) => `var(--r-${c}, var(--muted))`;

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> | null, parent?: Element): SVGElementTagNameMap[K] {
  const n = document.createElementNS(NS, tag);
  if (attrs) for (const k in attrs) n.setAttribute(k, String(attrs[k]));
  if (parent) parent.appendChild(n);
  return n;
}
function tx(attrs: Record<string, string | number>, parent: Element, s: string) {
  const n = el("text", attrs, parent);
  n.textContent = s;
  return n;
}
function wrap(s: string, max: number) {
  const out: string[] = [];
  let cur = "";
  s.split(" ").forEach((w) => { if (cur && (cur + " " + w).length > max) { out.push(cur); cur = w; } else cur = cur ? cur + " " + w : w; });
  if (cur) out.push(cur);
  return out;
}

export function createMap(stage: HTMLElement, svg: SVGSVGElement, input: MapInput, ev: MapEvents): MapApi {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const PARENT: Record<string, string> = {};
  input.lines.forEach((l) => { if (l.parent) PARENT[l.key] = l.parent; });
  const LN: Record<string, string> = Object.fromEntries(input.lines.map((l) => {
    const p = l.parent ? input.lines.find((x) => x.key === l.parent) : null;
    return [l.key, p ? `${p.name}: ${l.name}` : l.name];
  }));
  // A step tagged Jacuzzi shows on every Jacuzzi sub-type; a step tagged
  // Sam's Club shows when Sam's Club or Jacuzzi as a whole is picked.
  const usedOn = (lines: string[] | null, l: string) =>
    !lines || !l || lines.includes(l) || (!!PARENT[l] && lines.includes(PARENT[l])) || lines.some((x) => PARENT[x] === l);
  // The step version to show: the sub-type's own, else its line's, else the normal one.
  const versionFor = (n: Node, l: string) =>
    !l || !n.vary ? "base" : n.vary[l] ? l : PARENT[l] && n.vary[PARENT[l]] ? PARENT[l] : "base";
  const done = new Set(input.doneSops);
  let LINE = "";
  let destroyed = false;
  const world = el("g", { class: "world" }, svg);

  // ---------- Build the tree of charts ----------
  function ownersOf(s: StepIn, lane: ChartIn["lanes"][number] | undefined) {
    const o = new Set<string>();
    const role = s.owner_role_id ?? lane?.role_id ?? null;
    const dept = s.owner_department_id ?? lane?.department_id ?? null;
    if (role != null) { o.add("r:" + role); const d = input.roleDept[role]; if (d != null) o.add("d:" + d); }
    if (dept != null) o.add("d:" + dept);
    return o;
  }

  function build(chartId: string, parent: Node | null, uidBase: string, seen: string[], partOf: string | null): Flow | null {
    const C = input.charts[chartId];
    if (!C || seen.includes(chartId) || seen.length > 6) return null;
    const F = { id: C.id, title: C.name, root: !parent, parent, edges: C.edges, byId: {}, nodes: [], lanes: [], behind: false } as unknown as Flow;
    let r = 0;
    const laneStart: Record<string, number> = {};
    C.lanes.forEach((l) => { const rows = Math.max(1, l.rows || 1); laneStart[l.key] = r; F.lanes.push({ label: l.label, color: l.color, rows: [r, r + rows - 1] }); r += rows; });
    C.steps.forEach((s) => {
      const lane = C.lanes.find((l) => l.key === s.lane) ?? C.lanes[0];
      const uid = uidBase + "/" + s.key;
      const n = {
        id: s.key, uid, label: s.label, col: s.col,
        type: s.type === "decision" ? "dec" : s.type,
        row: (laneStart[lane?.key ?? ""] ?? 0) + s.row,
        color: lane?.color ?? "muted", laneLabel: lane?.label ?? "",
        owners: ownersOf(s, lane), sop: s.sop_id, partOf: s.sop_id ? null : partOf, desc: s.description, note: s.note,
        done: !!s.sop_id && done.has(s.sop_id), lines: s.lines && s.lines.length ? s.lines : null,
        vary: null, vkey: "base", flow: F, kgs: {}, open: false, off: false, _t: -1, _vis: false, _f: -1,
      } as unknown as Node;
      n.roles = new Set(n.owners);
      n.base = { label: n.label, sop: n.sop, desc: n.desc, done: n.done };
      const next = [...seen, chartId];
      if (s.drill_id) n.kids = build(s.drill_id, n, uid, next, s.sop_id || partOf);
      n.baseKids = n.kids ?? null;
      const vs = s.versions && Object.keys(s.versions).length ? s.versions : null;
      if (vs) {
        n.vary = {};
        for (const l in vs) {
          const v = vs[l];
          const vflow = v.drill_id ? build(v.drill_id, n, uid + "@" + l, next, v.sop_id || s.sop_id || partOf) : undefined;
          n.vary[l] = { ...v, flow: v.drill_id ? vflow ?? null : undefined };
        }
      }
      if (n.type === "terminal" && (n.kids || n.vary)) n.type = "step";
      [n.kids, ...Object.values(n.vary ?? {}).map((v) => v.flow)].forEach((K) => K?.nodes.forEach((k) => k.roles.forEach((x) => n.roles.add(x))));
      F.nodes.push(n);
      F.byId[n.id] = n;
    });
    F.edges = C.edges.filter((e) => F.byId[e.from] && F.byId[e.to]);
    return F;
  }

  const ROOT = build(input.rootId, null, input.rootId, [], null);
  if (!ROOT) throw new Error("No chart to show");

  function sizeOf(n: Node): [number, number] {
    if (n.type === "dec") return [DW, DH];
    if (n.type === "terminal") return [TWW, TWH];
    return [CW, CH];
  }
  function layout(F: Flow) {
    F.nodes.forEach((n) => { if (n.kids) layout(n.kids); if (n.vary) Object.values(n.vary).forEach((v) => v.flow && v.flow !== n.kids && layout(v.flow)); });
    F.gut = F.lanes.length ? 160 : 40;
    F.head = F.root ? 12 : HEAD;
    F.maxC = 0;
    let maxR = F.lanes.length ? F.lanes[F.lanes.length - 1].rows[1] : 0;
    F.nodes.forEach((n) => {
      [n.w, n.h] = sizeOf(n);
      n.x = F.gut + n.col * COLW + COLW / 2;
      n.y = F.head + n.row * ROWH + ROWH / 2;
      F.maxC = Math.max(F.maxC, n.col);
      maxR = Math.max(maxR, n.row);
    });
    F.w = F.gut + (F.maxC + 1) * COLW + PADR;
    F.h = F.head + (maxR + 1) * ROWH + PADB;
  }
  layout(ROOT);

  // ---------- Drawing ----------
  type Pt = [number, number];
  function route(A: Node, B: Node): Pt[] {
    const ax = A.x, ay = A.y, ah = A.w / 2, av = A.h / 2, bx = B.x, by = B.y, bh = B.w / 2, bv = B.h / 2;
    if (Math.abs(ay - by) < 1) return bx > ax ? [[ax + ah, ay], [bx - bh, by]] : [[ax - ah, ay], [bx + bh, by]];
    if (Math.abs(ax - bx) < 1) return by > ay ? [[ax, ay + av], [bx, by - bv]] : [[ax, ay - av], [bx, by + bv]];
    if (bx > ax) { const mx = (ax + ah + bx - bh) / 2; return [[ax + ah, ay], [mx, ay], [mx, by], [bx - bh, by]]; }
    if (by < ay) return [[ax - ah, ay], [bx, ay], [bx, by + bv]];
    const my = (ay + av + by - bv) / 2;
    return [[ax, ay + av], [ax, my], [bx, my], [bx, by - bv]];
  }
  function pathD(pts: Pt[], r: number) {
    let d = `M${pts[0][0]},${pts[0][1]}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
      const l1 = Math.hypot(x1 - x0, y1 - y0) || 1, l2 = Math.hypot(x2 - x1, y2 - y1) || 1, rr = Math.min(r, l1 / 2, l2 / 2);
      d += ` L${x1 - ((x1 - x0) / l1) * rr},${y1 - ((y1 - y0) / l1) * rr} Q${x1},${y1} ${x1 + ((x2 - x1) / l2) * rr},${y1 + ((y2 - y1) / l2) * rr}`;
    }
    const L = pts[pts.length - 1];
    return d + ` L${L[0]},${L[1]}`;
  }
  function drawEdge(F: Flow, e: EdgeIn, parent: Element): Edge {
    const A = F.byId[e.from], B = F.byId[e.to];
    const box = (n: Node) => ({ x: n.x, y: n.y, hw: n.w / 2, hh: n.h / 2 });
    const pts = customRoute(box(A), box(B), e, (c, r) => [F.gut + c * COLW, F.head + r * ROWH]) ?? route(A, B);
    const g = el("g", { class: "edge" }, parent);
    const n = pts.length, [ex, ey] = pts[n - 1], [px, py] = pts[n - 2], L = Math.hypot(ex - px, ey - py) || 1, ux = (ex - px) / L, uy = (ey - py) / L;
    const head = 10, wide = 5.5;
    const linePts = pts.map((p) => [p[0], p[1]] as Pt);
    linePts[n - 1] = [ex - ux * (head - 2), ey - uy * (head - 2)];
    const line = el("path", { class: "line", d: pathD(linePts, 14) }, g);
    const ah = el("path", { class: "ah", d: `M${ex},${ey} L${ex - ux * head - uy * wide},${ey - uy * head + ux * wide} L${ex - ux * head + uy * wide},${ey - uy * head - ux * wide} Z` }, g);
    let len = 0;
    for (let i = 1; i < n; i++) len += Math.hypot(linePts[i][0] - linePts[i - 1][0], linePts[i][1] - linePts[i - 1][1]);
    if (e.label) {
      const fs = 12, lw = e.label.length * fs * 0.6 + fs * 1.4, lh = fs * 2;
      const seg = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]), along = Math.min(40, seg / 2);
      const [sx, sy] = pts[0], dx = (pts[1][0] - sx) / (seg || 1), dy = (pts[1][1] - sy) / (seg || 1);
      const cx = sx + dx * along + (dy ? lw / 2 + 6 : 0), cy = sy + dy * along - (dy ? 0 : lh / 2 + 4);
      const lg = el("g", { class: "elabel" }, g);
      el("rect", { x: cx - lw / 2, y: cy - lh / 2, width: lw, height: lh, rx: lh / 2 }, lg);
      tx({ x: cx, y: cy + fs * 0.36, "text-anchor": "middle", "font-size": fs }, lg, e.label);
    }
    return { a: e.from, b: e.to, label: e.label, g, line, ah, len, col: Math.min(A.col, B.col), _t: -1 };
  }
  function badge(parent: Element, right: number, bottom: number, label: string, fs: number) {
    const g = el("g", { class: "badge" }, parent), bw = label.length * fs * 0.62 + fs * 2.6, bh = fs * 1.9;
    el("rect", { x: right - bw, y: bottom - bh, width: bw, height: bh, rx: bh / 2 }, g);
    const ix = right - bw + fs * 0.9, iy = bottom - bh / 2;
    el("rect", { x: ix, y: iy - fs * 0.45, width: fs * 0.7, height: fs * 0.7, rx: 1.5, class: "b1", "stroke-width": fs * 0.12 }, g);
    el("rect", { x: ix + fs * 0.25, y: iy - fs * 0.2, width: fs * 0.7, height: fs * 0.7, rx: 1.5, class: "b2" }, g);
    tx({ x: ix + fs * 1.25, y: iy + fs * 0.36, "font-size": fs }, g, label);
  }
  function lineTab(n: Node, face: Element) {
    let t = "";
    if (LINE) { const vk = versionFor(n, LINE); if (vk !== "base") t = `${LN[vk] ?? vk} version`; else if (n.lines) t = `${LN[LINE] ?? LINE} step`; }
    else if (n.lines) t = n.lines.map((l) => LN[l] ?? l).join(" · ") + " only";
    else if (n.vary) t = "Varies by product line";
    if (!t) return;
    if (t.length > 30) t = t.slice(0, 28) + "…";
    const fs = 11, tw = t.length * fs * 0.6 + 20, g = el("g", { class: "ltab" }, face);
    el("rect", { x: -n.w / 2 + 12, y: -n.h / 2 - 17, width: tw, height: 22, rx: 8 }, g);
    tx({ x: -n.w / 2 + 22, y: -n.h / 2 - 2, "font-size": fs }, g, t);
  }
  function stepFace(n: Node, face: Element) {
    const w = n.w, h = n.h, x0 = -w / 2 + 16;
    if (n.type === "dec") {
      const lines = wrap(n.label, 12).slice(0, 4);
      lines.forEach((ln, i) => tx({ x: 0, y: (i - (lines.length - 1) / 2) * 15 + 5, "font-size": 13, "text-anchor": "middle", class: "label" }, face, ln));
      lineTab(n, face);
      return;
    }
    if (n.type === "terminal") {
      const lines = wrap(n.label, 16).slice(0, 2);
      lines.forEach((ln, i) => tx({ x: 0, y: (i - (lines.length - 1) / 2) * 17 + 5, "font-size": 14.5, "text-anchor": "middle", class: "label" }, face, ln));
      lineTab(n, face);
      return;
    }
    let fs = 16, lines = wrap(n.label, 17);
    if (lines.length > 2) { fs = 14.5; lines = wrap(n.label, 19); }
    el("circle", { cx: x0 + 4, cy: -h / 2 + 18, r: 4, style: `fill:${rc(n.color)}` }, face);
    const who = n.laneLabel.length > 24 ? n.laneLabel.slice(0, 22) + "…" : n.laneLabel;
    tx({ x: x0 + 14, y: -h / 2 + 22, "font-size": 12, class: "muted", "font-weight": 700 }, face, who);
    const top = lines.length > 2 ? -h / 2 + 42 : -h / 2 + 48;
    lines.slice(0, 3).forEach((ln, i) => tx({ x: x0, y: top + i * (fs + 3), "font-size": fs, class: "label" }, face, ln));
    if (lines.length < 3 && n.sop) tx({ x: x0, y: h / 2 - 12, "font-size": 11.5, class: "mono" }, face, n.sop);
    if (n.done) {
      el("circle", { class: "check", cx: w / 2 - 16, cy: -h / 2 + 17, r: 8 }, face);
      el("path", { d: `M${w / 2 - 20},${-h / 2 + 17} l3,3 l5,-6`, stroke: "#fff", "stroke-width": 2, fill: "none", "stroke-linecap": "round" }, face);
    }
    if (n.kids) badge(face, w / 2 - 10, h / 2 - 10, String(n.kids.nodes.filter((k) => k.type !== "dec").length), 11.5);
    if (n.type === "placeholder") tx({ x: w / 2 - 14, y: h / 2 - 12, "font-size": 11, "text-anchor": "end", class: "muted" }, face, "to do");
    lineTab(n, face);
  }
  function ariaOf(n: Node) { return n.kids ? `${n.label}, open the steps inside` : n.label; }

  let moved = false;
  function drawNode(n: Node, parent: Element) {
    const w = n.w, h = n.h, r = n.type === "terminal" ? h / 2 : 16;
    const g = el("g", { class: "node" + (n.type === "placeholder" ? " ph" : ""), transform: `translate(${n.x},${n.y})`, tabindex: 0, role: "button", "aria-label": ariaOf(n), style: `--rc:${rc(n.color)}` }, parent);
    n.g = g;
    n.stack = null;
    const anyKids = !!n.kids || Object.values(n.vary ?? {}).some((v) => v.flow);
    if (anyKids) {
      const st = el("g", { class: "stack" }, g); n.stack = st; const o = 6;
      el("rect", { class: "s2", x: -w / 2 + o * 2, y: -h / 2 + o * 2, width: w - o * 4, height: h, rx: r }, st);
      el("rect", { class: "s1", x: -w / 2 + o, y: -h / 2 + o, width: w - o * 2, height: h, rx: r }, st);
    }
    const card = el("g", { class: "card" }, g); n.card = card;
    if (n.type === "dec") {
      const pts = `0,${-h / 2} ${w / 2},0 0,${h / 2} ${-w / 2},0`;
      el("polygon", { class: "halo", points: pts, filter: "url(#pm-glow)" }, card);
      el("polygon", { class: "bg", points: pts, "stroke-linejoin": "round" }, card);
    } else {
      el("rect", { class: "halo", x: -w / 2 + 4, y: -h / 2 + 6, width: w - 8, height: h - 4, rx: r, filter: "url(#pm-glow)" }, card);
      el("rect", { class: "bg", x: -w / 2, y: -h / 2, width: w, height: h, rx: r }, card);
    }
    const face = el("g", { class: "face" }, card); n.face = face;
    stepFace(n, face);
    n.kgs = {};
    n.kg = null;
    const mk = (K: Flow): Kids => {
      const inset = 7, iw = w - inset * 2, ih = h - inset * 2, s = Math.min(iw / K.w, ih / K.h);
      const kx = -w / 2 + inset + (iw - K.w * s) / 2, ky = -h / 2 + inset + (ih - K.h * s) / 2;
      const kg = el("g", { class: "kids", transform: `translate(${kx},${ky}) scale(${s})`, style: "display:none" }, g);
      drawFlow(K, kg);
      return { K, ks: s, kx, ky, kg };
    };
    if (n.baseKids) n.kgs.base = mk(n.baseKids);
    if (n.vary) for (const l in n.vary) { const f = n.vary[l].flow; if (f) n.kgs[l] = mk(f); }
    attachKids(n, n.kgs.base ?? null);
    g.addEventListener("click", (e) => { e.stopPropagation(); if (moved) return; if (n.kids && !n.open) dive(n); else if (n.kids) close(); else select(n); });
    g.addEventListener("keydown", (e) => {
      if ((e.key === "Enter" || e.key === " ") && e.target === g) { e.preventDefault(); e.stopPropagation(); if (n.kids && !n.open) dive(n); else if (!n.kids) { select(n); flyToNode(n); } }
    });
    g.addEventListener("mouseenter", () => hover(n, true));
    g.addEventListener("mouseleave", () => hover(n, false));
  }
  function drawFlow(F: Flow, parent: Element) {
    const g = el("g", { class: "flow" }, parent); F.g = g;
    if (!F.root && F.parent) {
      const P = F.parent, hd = el("g", { class: "fhead link" }, g);
      tx({ x: 32, y: 50, "font-size": 30, class: "ftitle" }, hd, F.title);
      const steps = F.nodes.filter((k) => k.type !== "dec").length;
      const bits = [P.sop || P.partOf, P.laneLabel, `${steps} steps`].filter(Boolean);
      tx({ x: 33, y: 78, "font-size": 14, class: "mono" }, hd, bits.join("  ·  "));
      tx({ x: F.w - 32, y: 50, "font-size": 15, "text-anchor": "end", class: "more" }, hd, "Step details →");
      hd.addEventListener("click", (e) => { e.stopPropagation(); if (!moved) select(P); });
    }
    F.lanes.forEach((L) => {
      const y0 = F.head + L.rows[0] * ROWH + 6, y1 = F.head + (L.rows[1] + 1) * ROWH - 6;
      el("rect", { class: "lane", x: 16, y: y0, width: F.w - 32, height: y1 - y0, rx: 18 }, g);
      el("circle", { cx: 38, cy: y0 + 25, r: 5, style: `fill:${rc(L.color)}` }, g);
      wrap(L.label, 13).slice(0, 3).forEach((ln, i) => tx({ x: 50, y: y0 + 30 + i * 17, "font-size": 13.5, class: "lanename", style: `fill:${rc(L.color)}` }, g, ln));
    });
    const ge = el("g", { class: "edges" }, g), gn = el("g", { class: "nodes" }, g);
    F.edgeEls = F.edges.map((e) => drawEdge(F, e, ge));
    F.nodes.forEach((n) => drawNode(n, gn));
  }
  drawFlow(ROOT, world);

  function place(F: Flow, ox: number, oy: number, s: number) {
    F.ox = ox; F.oy = oy; F.s = s;
    F.nodes.forEach((n) => {
      n.ax = ox + n.x * s; n.ay = oy + n.y * s; n.aw = n.w * s; n.ah = n.h * s;
      Object.values(n.kgs).forEach((info) => place(info.K, n.ax + info.kx * s, n.ay + info.ky * s, s * info.ks));
      if (n.kids) n.kbox = { x: n.kids.ox, y: n.kids.oy, w: n.kids.w * n.kids.s, h: n.kids.h * n.kids.s };
    });
  }
  place(ROOT, 0, 0, 1);
  const HOME = { x: 0, y: 0, w: ROOT.w, h: ROOT.h };
  let minS = 1;
  (function m(F: Flow) { minS = Math.min(minS, F.s); F.nodes.forEach((n) => Object.values(n.kgs).forEach((i) => m(i.K))); })(ROOT);

  // ---------- Camera ----------
  let VW = stage.clientWidth || 1000, VH = stage.clientHeight || 700;
  let cam = { x: 0, y: 0, k: 1 };
  let flight: { I: Interp; ax: number; ay: number; ew: number; target: typeof cam; t0: number; dur: number } | null = null;
  let zoomT: { k: number; mx: number; my: number; wx: number; wy: number } | null = null;
  let inertia: { vx: number; vy: number } | null = null;
  let raf = 0, last = 0;
  let panelOpen = false, sel: Node | null = null;
  const KMAX = 2.6 / minS;
  const panelW = () => (panelOpen && VW > 820 ? 350 : 0);
  function fitCam(b: { x: number; y: number; w: number; h: number }, pad = 0.07) {
    const vw = VW - panelW(), k = Math.min(vw / (b.w * (1 + pad * 2)), VH / (b.h * (1 + pad * 2)));
    return { k, x: vw / 2 - (b.x + b.w / 2) * k, y: VH / 2 - (b.y + b.h / 2) * k };
  }
  const KMIN = () => fitCam(HOME, 0.3).k;
  type Interp = ((t: number) => [number, number, number]) & { dur: number };
  function zoomInterp(p0: number[], p1: number[]): Interp {
    const rho = Math.SQRT2, [ux0, uy0, w0] = p0, [ux1, uy1, w1] = p1, dx = ux1 - ux0, dy = uy1 - uy0, d2 = dx * dx + dy * dy;
    let S: number, f: (t: number) => [number, number, number];
    if (d2 < 1e-9) { S = Math.log(w1 / w0) / rho; f = (t) => [ux0 + t * dx, uy0 + t * dy, w0 * Math.exp(rho * t * S)]; }
    else {
      const d1 = Math.sqrt(d2), b0 = (w1 * w1 - w0 * w0 + 4 * d2) / (2 * w0 * 2 * d1), b1 = (w1 * w1 - w0 * w0 - 4 * d2) / (2 * w1 * 2 * d1);
      const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0), r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
      S = (r1 - r0) / rho;
      f = (t) => { const s = t * S, c0 = Math.cosh(r0), u = (w0 / (2 * d1)) * (c0 * Math.tanh(rho * s + r0) - Math.sinh(r0)); return [ux0 + u * dx, uy0 + u * dy, (w0 * c0) / Math.cosh(rho * s + r0)]; };
    }
    const out = f as Interp;
    out.dur = Math.abs(S) * 1000;
    return out;
  }
  function fly(target: typeof cam, ms?: number) {
    zoomT = null; inertia = null;
    if (reduce) { cam = { ...target }; render(); return; }
    const ax = (VW - panelW()) / 2, ay = VH / 2, ew = VW - panelW();
    const I = zoomInterp([(ax - cam.x) / cam.k, (ay - cam.y) / cam.k, ew / cam.k], [(ax - target.x) / target.k, (ay - target.y) / target.k, ew / target.k]);
    flight = { I, ax, ay, ew, target, t0: performance.now(), dur: ms || clamp(I.dur * 0.8, 550, 1500) };
    kick();
  }
  function kick() { if (!raf && !destroyed) { last = performance.now(); raf = requestAnimationFrame(frame); } }
  function frame(now: number) {
    raf = 0;
    if (destroyed) return;
    const dt = Math.min(48, now - last);
    last = now;
    let busy = false;
    if (flight) {
      const t = clamp((now - flight.t0) / flight.dur, 0, 1), [cx, cy, w] = flight.I(ease(t)), k = flight.ew / w;
      cam = { k, x: flight.ax - cx * k, y: flight.ay - cy * k };
      if (t >= 1) { cam = { ...flight.target }; flight = null; } else busy = true;
    }
    if (zoomT) {
      const lk = Math.log(cam.k), tk = Math.log(zoomT.k), nl = lk + (tk - lk) * (1 - Math.exp(-dt / 90));
      cam.k = Math.exp(nl); cam.x = zoomT.mx - zoomT.wx * cam.k; cam.y = zoomT.my - zoomT.wy * cam.k;
      if (Math.abs(tk - nl) < 0.002) zoomT = null; else busy = true;
    }
    if (inertia) {
      cam.x += inertia.vx * dt; cam.y += inertia.vy * dt;
      const d = Math.exp(-dt / 260); inertia.vx *= d; inertia.vy *= d;
      if (Math.hypot(inertia.vx, inertia.vy) < 0.01) inertia = null; else busy = true;
    }
    render();
    if (busy) raf = requestAnimationFrame(frame);
  }
  function zoomBy(f: number, mx = (VW - panelW()) / 2, my = VH / 2) {
    flight = null; inertia = null;
    const base = zoomT ? zoomT.k : cam.k;
    zoomT = { k: clamp(base * f, KMIN(), KMAX), mx, my, wx: (mx - cam.x) / cam.k, wy: (my - cam.y) / cam.k };
    if (reduce) { cam.k = zoomT.k; cam.x = mx - zoomT.wx * cam.k; cam.y = my - zoomT.wy * cam.k; zoomT = null; render(); } else kick();
  }

  // ---------- Each frame: open or close detailed charts by how much of the screen they fill ----------
  function setNode(n: Node, t: number) {
    if (n._t === t) return;
    n._t = t;
    n.g.setAttribute("opacity", t.toFixed(3));
    n.g.setAttribute("transform", t >= 1 ? `translate(${n.x},${n.y})` : `translate(${n.x},${n.y}) scale(${(0.86 + 0.14 * t).toFixed(4)})`);
  }
  function setEdge(e: Edge, t: number) {
    if (e._t === t) return;
    e._t = t;
    e.g.setAttribute("opacity", t > 0 ? "1" : "0");
    if (t < 1) { e.line.style.strokeDasharray = `${e.len} ${e.len}`; e.line.style.strokeDashoffset = (e.len * (1 - t)).toFixed(1); }
    else { e.line.style.strokeDasharray = ""; e.line.style.strokeDashoffset = ""; }
    e.ah.style.opacity = t > 0.9 ? "1" : "0";
  }
  function visit(F: Flow, t: number) {
    const full = t >= 1, span = F.maxC || 1;
    let anyOpen = false;
    F.nodes.forEach((n) => {
      setNode(n, full ? 1 : easeOut(clamp((t - (0.42 * n.col) / span) / 0.58, 0, 1)));
      if (!n.kids || !n.kg || !n.stack) return;
      const cover = Math.max((n.kbox.w * cam.k) / VW, (n.kbox.h * cam.k) / VH), o = full && !n.off ? smooth(0.45, 0.75, cover) : 0;
      const vis = o > 0.002;
      if (vis !== n._vis) { n.kg.style.display = vis ? "" : "none"; n._vis = vis; }
      const f = Number((1 - smooth(0, 0.5, o)).toFixed(3));
      if (n._f !== f) { n._f = f; n.face.setAttribute("opacity", String(f)); n.stack.setAttribute("opacity", String(f)); }
      const open = o > 0.5;
      if (open !== n.open) { n.open = open; n.g.classList.toggle("open", open); n.kg.style.pointerEvents = open ? "" : "none"; hover(n, false); }
      if (open) anyOpen = true;
      if (vis) visit(n.kids, o > 0.995 ? 1 : o);
    });
    F.edgeEls.forEach((e) => setEdge(e, full ? 1 : clamp((t - 0.3 - (0.45 * e.col) / span) / 0.3, 0, 1)));
    if (anyOpen !== F.behind) { F.behind = anyOpen; F.g.classList.toggle("behind", anyOpen); }
  }
  function render() {
    world.setAttribute("transform", `translate(${cam.x.toFixed(2)},${cam.y.toFixed(2)}) scale(${cam.k.toFixed(6)})`);
    // Dot grid that keeps doubling as you zoom, so zooming feels endless.
    const lg = Math.log2((cam.k * 40) / 22), f = lg - Math.floor(lg), s = 22 * Math.pow(2, f);
    stage.style.backgroundSize = `${s}px ${s}px, ${s * 2}px ${s * 2}px`;
    stage.style.backgroundPosition = `${cam.x % s}px ${cam.y % s}px, ${cam.x % (s * 2)}px ${cam.y % (s * 2)}px`;
    stage.style.setProperty("--fa", (f * 100).toFixed(1) + "%");
    visit(ROOT!, 1);
    crumbs();
  }

  // ---------- Where am I ----------
  function focusPath() {
    const cx = ((VW - panelW()) / 2 - cam.x) / cam.k, cy = (VH / 2 - cam.y) / cam.k, path: Node[] = [];
    let F: Flow = ROOT!;
    for (;;) {
      const open = F.nodes.filter((n) => n.kids && n.open);
      if (!open.length) break;
      const d = (n: Node) => Math.hypot(cx - (n.kbox.x + n.kbox.w / 2), cy - (n.kbox.y + n.kbox.h / 2));
      const inside = open.find((n) => cx >= n.kbox.x && cx <= n.kbox.x + n.kbox.w && cy >= n.kbox.y && cy <= n.kbox.y + n.kbox.h);
      const n = inside || open.sort((a, b) => d(a) - d(b))[0];
      path.push(n);
      F = n.kids!;
    }
    return path;
  }
  let crumbKey = "";
  function crumbs() {
    const path = focusPath(), key = LINE + ":" + path.map((n) => n.uid).join("|");
    if (key === crumbKey) return;
    crumbKey = key;
    ev.onCrumbs(path.map((n) => ({ uid: n.uid, label: n.label })));
  }
  function dive(n: Node) {
    if (!n.kids) { select(n); flyToNode(n); return; }
    close();
    // Fit the detailed chart, but never so small the words can't be read (pan
    // for the rest) or so big it looks blown up.
    const s = n.kids.s, c = fitCam(n.kbox, 0.05), vw = VW - panelW();
    const k = clamp(c.k, Math.min(0.62 / s, KMAX), 1.25 / s);
    const b = n.kbox, cx = k > c.k ? Math.min(b.x + b.w / 2, b.x + vw / 2 / k) : b.x + b.w / 2;
    fly({ k, x: vw / 2 - cx * k, y: VH / 2 - (b.y + b.h / 2) * k });
    ev.onInteract();
  }
  function home() { close(); fly(fitCam(HOME, 0.05)); }
  function up() { const p = focusPath(); if (p.length > 1) dive(p[p.length - 2]); else home(); }
  function flyToNode(n: Node) {
    const F = n.flow, fw = F.w * F.s, fh = F.h * F.s, w = Math.min(fw, n.aw * 5.5), h = Math.min(fh, n.ah * 4.5);
    const x = clamp(n.ax - w / 2, F.ox, F.ox + fw - w), y = clamp(n.ay - h / 2, F.oy, F.oy + fh - h);
    fly(fitCam({ x, y, w, h }, 0.03));
  }

  // ---------- Hover: light up a step's arrows and neighbours ----------
  function hover(n: Node, on: boolean) {
    const F = n.flow;
    if (n.open || (F.parent && !F.parent.open)) on = false;
    F.g.classList.toggle("hovering", on);
    F.nodes.forEach((m) => m.g.classList.remove("near"));
    F.edgeEls.forEach((e) => e.g.classList.toggle("lit", on && (e.a === n.id || e.b === n.id)));
    if (on) {
      n.g.classList.add("near");
      F.edgeEls.forEach((e) => { if (e.a === n.id) F.byId[e.b].g.classList.add("near"); if (e.b === n.id) F.byId[e.a].g.classList.add("near"); });
    }
  }

  // ---------- Selection ----------
  const byUid = new Map<string, Node>();
  (function idx(F: Flow) { F.nodes.forEach((n) => { byUid.set(n.uid, n); Object.values(n.kgs).forEach((i) => idx(i.K)); }); })(ROOT);
  function trail(n: Node) { const t: string[] = []; let F: Flow | null = n.flow; while (F && F.parent) { t.unshift(F.parent.label); F = F.parent.flow; } return t.join(" › "); }
  function info(n: Node): Selected {
    const F = n.flow;
    const hop = (m: Node) => ({ uid: m.uid, label: m.label });
    return {
      uid: n.uid, chartId: F.id, label: n.label, desc: n.desc, note: n.note, laneLabel: n.laneLabel, color: n.color,
      sop: n.sop || n.partOf, sopIsPart: !n.sop && !!n.partOf, done: n.done, decision: n.type === "dec", trail: trail(n),
      kids: n.kids ? n.kids.nodes.filter((k) => k.type !== "dec").length : 0,
      prev: F.edges.filter((e) => e.to === n.id).map((e) => F.byId[e.from]).filter((m) => !m.off).map(hop),
      next: F.edges.filter((e) => e.from === n.id).map((e) => F.byId[e.to]).filter((m) => !m.off).map(hop),
      versionLines: n.vary ? Object.keys(n.vary) : [], onlyLines: n.lines, line: LINE,
    };
  }
  function select(n: Node) {
    if (sel) sel.g.classList.remove("sel");
    sel = n;
    n.g.classList.add("sel");
    const a = document.activeElement;
    if (a && a.closest && a.closest(".node")) n.g.focus({ preventScroll: true });
    panelOpen = true;
    ev.onSelect(info(n));
    ev.onInteract();
  }
  function close() {
    panelOpen = false;
    if (sel) sel.g.classList.remove("sel");
    sel = null;
    ev.onSelect(null);
  }

  // ---------- Input: drag with a little glide, wheel and pinch zoom ----------
  const ptrs = new Map<number, { x: number; y: number }>();
  let down = { x: 0, y: 0 }, vel = { x: 0, y: 0 }, lastMove = 0;
  const onDown = (e: PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    flight = null; zoomT = null; inertia = null;
    if (ptrs.size === 1) { moved = false; down = { x: e.clientX, y: e.clientY }; vel = { x: 0, y: 0 }; }
  };
  const onMove = (e: PointerEvent) => {
    const p = ptrs.get(e.pointerId);
    if (!p) return;
    if (!moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) { moved = true; svg.classList.add("grabbing"); ev.onInteract(); }
    const old = { x: p.x, y: p.y };
    p.x = e.clientX; p.y = e.clientY;
    if (!moved) return;
    const r = svg.getBoundingClientRect();
    if (ptrs.size === 1) {
      const dx = p.x - old.x, dy = p.y - old.y, now = performance.now(), dt = Math.max(1, now - lastMove);
      lastMove = now;
      cam.x += dx; cam.y += dy;
      vel = { x: (0.7 * dx) / dt + 0.3 * vel.x, y: (0.7 * dy) / dt + 0.3 * vel.y };
    } else {
      const [a, b] = [...ptrs.values()], other = a === p ? b : a;
      const d0 = Math.hypot(old.x - other.x, old.y - other.y) || 1, d1 = Math.hypot(p.x - other.x, p.y - other.y);
      const m0 = { x: (old.x + other.x) / 2 - r.left, y: (old.y + other.y) / 2 - r.top }, m1 = { x: (p.x + other.x) / 2 - r.left, y: (p.y + other.y) / 2 - r.top };
      const wx = (m0.x - cam.x) / cam.k, wy = (m0.y - cam.y) / cam.k, k = clamp((cam.k * d1) / d0, KMIN(), KMAX);
      cam = { k, x: m1.x - wx * k, y: m1.y - wy * k };
      vel = { x: 0, y: 0 };
    }
    render();
  };
  const onUp = (e: PointerEvent) => {
    if (!ptrs.delete(e.pointerId) || ptrs.size) return;
    svg.classList.remove("grabbing");
    if (moved && performance.now() - lastMove < 80 && Math.hypot(vel.x, vel.y) > 0.08 && !reduce) { inertia = { vx: vel.x, vy: vel.y }; kick(); }
    setTimeout(() => { moved = false; }, 0);
  };
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    ev.onInteract();
    const r = svg.getBoundingClientRect();
    let dy = e.deltaY * (e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? VH : 1);
    if (e.ctrlKey) dy *= 3;
    zoomBy(Math.exp(-clamp(dy, -240, 240) * 0.0024), e.clientX - r.left, e.clientY - r.top);
  };
  const onClick = () => { if (!moved) close(); };
  const onDbl = (e: MouseEvent) => { if (!(e.target as Element).closest(".node:not(.open)")) up(); };
  const DIRS: Record<string, [number, number]> = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };
  const onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (t && (t.tagName === "SELECT" || t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "Escape") { if (panelOpen) close(); else up(); }
    else if (e.key === "+" || e.key === "=") zoomBy(1.7);
    else if (e.key === "-" || e.key === "_") zoomBy(1 / 1.7);
    else if (sel && DIRS[e.key]) {
      // Move to the connected step that lies in the arrow's direction (so Down takes the branch below a yes/no).
      e.preventDefault();
      const cur = sel, F = cur.flow, [dx, dy] = DIRS[e.key];
      const near: [Node, number][] = [
        ...F.edges.filter((x) => x.from === cur.id).map((x) => [F.byId[x.to], 1] as [Node, number]),
        ...F.edges.filter((x) => x.to === cur.id).map((x) => [F.byId[x.from], -1] as [Node, number]),
      ].filter(([m]) => !m.off);
      let best: Node | null = null, bestScore = 0.3;
      near.forEach(([m, fwd]) => {
        const vx = m.x - cur.x, vy = m.y - cur.y, d = Math.hypot(vx, vy) || 1, sc = (vx * dx + vy * dy) / d + (fwd > 0 ? 0.05 : 0);
        if (sc > bestScore) { bestScore = sc; best = m; }
      });
      if (!best) { const fwd = dx + dy > 0; const x = near.find(([, f]) => f > 0 === fwd); if (x) best = x[0]; }
      if (best) { select(best); flyToNode(best); }
    }
  };
  svg.addEventListener("pointerdown", onDown);
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
  svg.addEventListener("wheel", onWheel, { passive: false });
  svg.addEventListener("click", onClick);
  svg.addEventListener("dblclick", onDbl);
  window.addEventListener("keydown", onKey);

  // ---------- Product lines: one map, each step can have a version per line ----------
  function attachKids(n: Node, k: Kids | null) {
    if (n.kg && (!k || n.kg !== k.kg)) n.kg.style.display = "none";
    if (k) { n.kids = k.K; n.kg = k.kg; n.kx = k.kx; n.ky = k.ky; n.ks = k.ks; k.kg.style.display = "none"; }
    else { n.kids = null; n.kg = null; }
    n._vis = false; n.open = false; n.g.classList.remove("open"); n._f = -1; n.face.setAttribute("opacity", "1");
    if (n.stack) { n.stack.style.display = n.kids ? "" : "none"; n.stack.setAttribute("opacity", "1"); }
  }
  function redrawFace(n: Node, flip: boolean) {
    const go = () => { n.face.replaceChildren(); stepFace(n, n.face); n.g.setAttribute("aria-label", ariaOf(n)); };
    if (!flip || reduce) { go(); return; }
    n.card.classList.remove("flip");
    void n.card.getBoundingClientRect();
    n.card.classList.add("flip");
    setTimeout(go, 210);
  }
  function swapVariant(n: Node, key: string) {
    const v = key === "base" || !n.vary ? null : n.vary[key];
    n.label = v?.label || n.base.label;
    n.sop = v?.sop_id || n.base.sop;
    n.desc = v?.description || n.base.desc;
    n.done = !!n.sop && done.has(n.sop);
    const k = v && v.flow !== undefined ? n.kgs[key] ?? null : n.kgs.base ?? null;
    attachKids(n, k);
    redrawFace(n, true);
  }
  function setLine(l: string) {
    if (l === LINE) return;
    const path = focusPath(), changed: Node[] = [];
    LINE = l;
    (function walk(F: Flow) {
      F.nodes.forEach((n) => {
        const on = usedOn(n.lines, l);
        if (n.off !== !on) { n.off = !on; n.g.classList.toggle("off", !on); }
        if (n.vary) {
          const key = versionFor(n, l);
          if (key !== n.vkey) { n.vkey = key; swapVariant(n, key); changed.push(n); } else redrawFace(n, false);
        } else if (n.lines) redrawFace(n, false);
        Object.values(n.kgs).forEach((i) => walk(i.K));
      });
      F.edgeEls.forEach((e) => e.g.classList.toggle("off", F.byId[e.a].off || F.byId[e.b].off));
    })(ROOT!);
    place(ROOT!, 0, 0, 1);
    ev.onLine(l);
    if (sel && sel.off) close(); else if (sel) select(sel);
    const hit = path.find((n) => changed.includes(n));
    if (hit) { if (hit.kids) dive(hit); else { select(hit); flyToNode(hit); } }
    crumbKey = "";
    render();
  }
  function setHighlight(owner: string) {
    (function m(F: Flow) {
      F.nodes.forEach((n) => { n.g.classList.toggle("dim", !!owner && n.type !== "terminal" && !n.roles.has(owner)); Object.values(n.kgs).forEach((i) => m(i.K)); });
    })(ROOT!);
  }

  // Open every chart on the way down to a step, then select it.
  function reveal(n: Node) {
    if (n.off) setLine("");
    select(n);
    flyToNode(n);
  }
  function findNode(test: (n: Node) => boolean) {
    let hit: Node | null = null;
    (function walk(F: Flow) {
      F.nodes.forEach((n) => { if (!hit && !n.off && test(n)) hit = n; if (!hit && n.kids) walk(n.kids); });
    })(ROOT!);
    return hit as Node | null;
  }

  // ---------- Resize and start ----------
  const ro = new ResizeObserver(() => {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h || (w === VW && h === VH)) return;
    cam.x += (w - VW) / 2; cam.y += (h - VH) / 2; VW = w; VH = h;
    render();
  });
  ro.observe(stage);
  // On a narrow screen the whole company is too small to read, so start at a
  // readable size on the left (the first steps) and let people pan.
  let start = fitCam(HOME, 0.05);
  if (start.k < 0.3) start = { k: 0.3, x: 8 - HOME.x * 0.3, y: VH / 2 - (HOME.y + HOME.h / 2) * 0.3 };
  cam = { k: start.k * 0.72, x: 0, y: 0 };
  cam.x = VW / 2 - (HOME.x + HOME.w / 2) * cam.k;
  cam.y = VH / 2 - (HOME.y + HOME.h / 2) * cam.k;
  render();
  fly(start, 1100);

  return {
    setLine, setHighlight,
    zoomBy: (f) => zoomBy(f),
    home, up, close,
    dive: (uid) => { const n = byUid.get(uid); if (n) dive(n); },
    select: (uid) => { const n = byUid.get(uid); if (n) { select(n); flyToNode(n); } },
    showSop: (sop) => { const n = findNode((m) => m.sop === sop); if (n) reveal(n); return !!n; },
    showStep: (chartId, key) => { const n = findNode((m) => m.flow.id === chartId && m.id === key); if (n) reveal(n); return !!n; },
    destroy: () => {
      destroyed = true;
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("keydown", onKey);
      world.remove();
    },
  };
}
