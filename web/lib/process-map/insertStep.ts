import type { Edge, Step } from "@/lib/workflows";

// Adding a step in the middle of a chart: open up a fresh column where the new
// step goes, slide everything from that column onwards one column to the right
// (in every lane, so the lanes stay lined up), and re-wire the arrows.

type Chart = { steps: Step[]; edges: Edge[] };

// A re-wired arrow loses any hand shaping, so it takes the standard shape for its new ends.
const plain = (e: Edge): Edge => (e.label ? { from: e.from, to: e.to, label: e.label } : { from: e.from, to: e.to });

// Slide every step at or right of column `at` one column right. Hand-drawn
// bends on arrows (grid units, a step centre is col + 0.5) move with them.
export function openColumn({ steps, edges }: Chart, at: number): Chart {
  const eps = 1e-6;
  return {
    steps: steps.map((s) => (s.col >= at - eps ? { ...s, col: s.col + 1 } : s)),
    edges: edges.map((e) =>
      e.via?.length ? { ...e, via: e.via.map(([c, r]) => [c >= at - eps ? c + 1 : c, r] as [number, number]) } : e,
    ),
  };
}

// Put `step` on the arrow at index `i` (A → B becomes A → new → B).
export function insertOnArrow(chart: Chart, i: number, step: Step): Chart | null {
  const e = chart.edges[i];
  const A = chart.steps.find((s) => s.key === e?.from);
  if (!e || !A) return null;
  const at = A.col + 1;
  const opened = openColumn(chart, at);
  const placed = { ...step, lane: A.lane, row: A.row, col: at };
  const edges = opened.edges.flatMap((x, j) =>
    j === i ? [plain({ ...x, to: placed.key }), { from: placed.key, to: x.to }] : [x],
  );
  return { steps: [...opened.steps, placed], edges };
}

// Put `step` just in front of `key`: arrows that came into it now come into
// the new step, which leads on to it. Works on the very first step too.
export function insertBefore(chart: Chart, key: string, step: Step): Chart | null {
  const B = chart.steps.find((s) => s.key === key);
  if (!B) return null;
  const opened = openColumn(chart, B.col);
  const placed = { ...step, lane: B.lane, row: B.row, col: B.col };
  const edges = opened.edges.map((x) => (x.to === key ? plain({ ...x, to: placed.key }) : x));
  return { steps: [...opened.steps, placed], edges: [...edges, { from: placed.key, to: key }] };
}

// Put `step` just after `key`. When the step has a single arrow out, the new
// step takes over that arrow; a decision with several keeps its branches and
// the new step is added as an extra branch.
export function insertAfter(chart: Chart, key: string, step: Step): Chart | null {
  const A = chart.steps.find((s) => s.key === key);
  if (!A) return null;
  const at = A.col + 1;
  const opened = openColumn(chart, at);
  const placed = { ...step, lane: A.lane, row: A.row, col: at };
  const outs = opened.edges.filter((x) => x.from === key);
  const edges = outs.length === 1
    ? opened.edges.map((x) => (x.from === key ? { from: placed.key, to: x.to } : x))
    : opened.edges;
  const label = outs.length === 1 ? outs[0].label : undefined;
  return { steps: [...opened.steps, placed], edges: [...edges, label ? { from: key, to: placed.key, label } : { from: key, to: placed.key }] };
}
