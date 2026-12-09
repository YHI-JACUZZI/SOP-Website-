// Arrows an admin has shaped by hand in the chart editor. The chart editor and
// the zoomable map use different spacing, so bend points are stored in grid
// units: a step's centre is at (col + 0.5, row + 0.5), where row counts down
// from the top lane. Each renderer turns grid units into its own pixels.

export type Side = "top" | "right" | "bottom" | "left";
export type Pt = [number, number];
export type Box = { x: number; y: number; hw: number; hh: number };
export type Shaped = { fromSide?: Side; toSide?: Side; via?: Pt[] };

export const SIDES: Side[] = ["top", "right", "bottom", "left"];

export function anchor(b: Box, side: Side): Pt {
  if (side === "top") return [b.x, b.y - b.hh];
  if (side === "bottom") return [b.x, b.y + b.hh];
  if (side === "left") return [b.x - b.hw, b.y];
  return [b.x + b.hw, b.y];
}

// The side of a box that faces a point.
export function nearestSide(b: Box, p: { x: number; y: number } | Pt): Side {
  const px = Array.isArray(p) ? p[0] : p.x, py = Array.isArray(p) ? p[1] : p.y;
  const dx = (px - b.x) / Math.max(1, b.hw), dy = (py - b.y) / Math.max(1, b.hh);
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? "right" : "left";
  return dy >= 0 ? "bottom" : "top";
}

const out = (s: Side): Pt => (s === "top" ? [0, -1] : s === "bottom" ? [0, 1] : s === "left" ? [-1, 0] : [1, 0]);

export function isShaped(e: Shaped) {
  return !!(e.fromSide || e.toSide || (e.via && e.via.length));
}

// The arrow's points, or null when the arrow is drawn automatically.
export function customRoute(A: Box, B: Box, e: Shaped, toPx: (c: number, r: number) => Pt): Pt[] | null {
  if (!isShaped(e)) return null;
  const via = (e.via ?? []).map(([c, r]) => toPx(c, r));
  const fs = e.fromSide ?? nearestSide(A, via[0] ?? [B.x, B.y]);
  const ts = e.toSide ?? nearestSide(B, via[via.length - 1] ?? [A.x, A.y]);
  const s = anchor(A, fs), t = anchor(B, ts);
  if (via.length) {
    // Saved arms only hold while every part is straight across or straight down
    // (a step that moved can break that); otherwise use the standard shape.
    const pts: Pt[] = [s, ...via, t];
    if (pts.every((p, i) => i === 0 || Math.abs(p[0] - pts[i - 1][0]) < 0.5 || Math.abs(p[1] - pts[i - 1][1]) < 0.5)) return pts;
  }
  // No bends: leave each side straight out, then join with right angles,
  // picking the shortest join that doesn't cut through either step.
  const STUB = 18;
  const [ox, oy] = out(fs), [ix, iy] = out(ts);
  if (ix === -ox && iy === -oy) {
    const straight = ox ? Math.abs(s[1] - t[1]) < 1 && (t[0] - s[0]) * ox > 0 : Math.abs(s[0] - t[0]) < 1 && (t[1] - s[1]) * oy > 0;
    if (straight) return [s, t];
  }
  const s1: Pt = [s[0] + ox * STUB, s[1] + oy * STUB], t1: Pt = [t[0] + ix * STUB, t[1] + iy * STUB];
  const mx = (s1[0] + t1[0]) / 2, my = (s1[1] + t1[1]) / 2;
  const joins: Pt[][] = [
    [[t1[0], s1[1]]],
    [[s1[0], t1[1]]],
    [[mx, s1[1]], [mx, t1[1]]],
    [[s1[0], my], [t1[0], my]],
  ];
  let best: Pt[] = [], bestScore = Infinity;
  for (const j of joins) {
    const pts = tidy([s, s1, ...j, t1, t]);
    let score = 0;
    for (let i = 1; i < pts.length; i++) {
      const P = pts[i - 1], Q = pts[i];
      score += Math.abs(Q[0] - P[0]) + Math.abs(Q[1] - P[1]);
      if (cuts(P, Q, A) || cuts(P, Q, B)) score += 10000;
      // Doubling straight back on itself looks like a mistake.
      if (i > 1) {
        const O = pts[i - 2];
        if ((Q[0] - P[0]) * (P[0] - O[0]) < 0 || (Q[1] - P[1]) * (P[1] - O[1]) < 0) score += 5000;
      }
    }
    score += pts.length * 4;
    if (score < bestScore) { bestScore = score; best = pts; }
  }
  return best;
}

// Does a straight segment pass through the inside of a box?
function cuts(P: Pt, Q: Pt, b: Box) {
  const x0 = Math.min(P[0], Q[0]), x1 = Math.max(P[0], Q[0]), y0 = Math.min(P[1], Q[1]), y1 = Math.max(P[1], Q[1]);
  return x1 > b.x - b.hw + 1 && x0 < b.x + b.hw - 1 && y1 > b.y - b.hh + 1 && y0 < b.y + b.hh - 1;
}

// Drop repeated points and points in the middle of a straight run.
export function tidy(pts: Pt[]): Pt[] {
  const a = pts.filter((p, i) => i === 0 || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 0.5);
  return a.filter((p, i) => {
    if (i === 0 || i === a.length - 1) return true;
    const [x0, y0] = a[i - 1], [x2, y2] = a[i + 1];
    return Math.abs((p[0] - x0) * (y2 - y0) - (p[1] - y0) * (x2 - x0)) > 0.5;
  });
}
