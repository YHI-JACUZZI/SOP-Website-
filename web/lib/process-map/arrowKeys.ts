// Arrow keys on a flowchart follow the arrows as they are drawn: Down takes an
// arrow that leaves the step going down, Right one that leaves going right,
// and so on. Up or Left can also walk back along an arrow that came in from
// that side, and Left always falls back to the step before (it doubles as Back).

type Pt = [number, number];
export type DrawnArrow = { from: string; to: string; pts: Pt[] };

const DIRS: Record<string, Pt> = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };

export const isArrowKey = (key: string) => key in DIRS;

function unit(a: Pt, b: Pt): Pt {
  const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1;
  return [dx / d, dy / d];
}

// Which way a line heads, walking it from its start: a short stub off the
// box edge (an arrow that steps right before dropping down) doesn't count.
function heading(pts: Pt[]): Pt {
  for (let i = 1; i < pts.length; i++) {
    if (Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) >= 30) return unit(pts[i - 1], pts[i]);
  }
  return unit(pts[0], pts[pts.length - 1]);
}

// The key of the step to move to, or null when there is no arrow that way.
export function stepByArrowKey(cur: string, key: string, arrows: DrawnArrow[]): string | null {
  const dir = DIRS[key];
  if (!dir) return null;
  let best: string | null = null, bestScore = 0.7;
  for (const a of arrows) {
    if (a.pts.length < 2) continue;
    let target: string, way: Pt, bonus: number;
    if (a.from === cur) { target = a.to; way = heading(a.pts); bonus = 0.1; }
    else if (a.to === cur) { target = a.from; way = heading([...a.pts].reverse()); bonus = 0; }
    else continue;
    const score = way[0] * dir[0] + way[1] * dir[1] + bonus;
    if (score > bestScore) { bestScore = score; best = target; }
  }
  if (best) return best;
  // No arrow that way: Left goes back to the step before, Right on to the step after.
  if (key === "ArrowLeft") return arrows.find((a) => a.to === cur)?.from ?? null;
  if (key === "ArrowRight") return arrows.find((a) => a.from === cur)?.to ?? null;
  return null;
}
