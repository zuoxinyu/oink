export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Corner = "nw" | "ne" | "sw" | "se";
export const CORNERS: Corner[] = ["nw", "ne", "sw", "se"];
export const MIN_W = 640;

type AxisName = "x" | "y";

const extent = (r: Rect, axis: AxisName) => (axis === "x" ? r.w : r.h);
const perpendicular = (axis: AxisName): AxisName => (axis === "x" ? "y" : "x");

export function tolerance(rects: Rect[]) {
  return Math.max(1e-100, ...rects.flatMap((r) => [r.w, r.h])) * 1e-10;
}

export function facing(a: Rect, b: Rect, side: number, eps = tolerance([a, b])) {
  const axis: AxisName = side < 2 ? "x" : "y";
  const along = perpendicular(axis);
  const dir = side % 2 ? 1 : -1;
  const at = a[axis] + (dir > 0 ? extent(a, axis) : 0);
  const bt = b[axis] + (dir < 0 ? extent(b, axis) : 0);
  const gap = dir * (bt - at);
  const from = Math.max(a[along], b[along]);
  const to = Math.min(a[along] + extent(a, along), b[along] + extent(b, along));
  return gap >= -eps && to - from > eps ? { gap: Math.max(0, gap), from, to } : null;
}

export function overlaps(a: Rect, b: Rect, eps = tolerance([a, b])) {
  return Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > eps
    && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > eps;
}

export function overlapsAny(r: Rect, others: Rect[]) {
  return others.some((o) => overlaps(r, o));
}

export function bounds(rects: Rect[]): Rect {
  if (!rects.length) return { x: 0, y: 0, w: 1920, h: 1080 };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of rects) {
    x0 = Math.min(x0, r.x);
    y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.w);
    y1 = Math.max(y1, r.y + r.h);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export interface SnapEdges {
  x?: string;
  y?: string;
}

export function cornerPoint(r: Rect, c: Corner) {
  return { x: c[1] === "e" ? r.x + r.w : r.x, y: c[0] === "s" ? r.y + r.h : r.y };
}

export const opposite: Record<Corner, Corner> = { nw: "se", ne: "sw", sw: "ne", se: "nw" };

export function cornerClearance(r: Rect, others: Rect[], eps = tolerance([r, ...others])): Record<Corner, number | null> {
  const r1 = { x: r.x + r.w, y: r.y + r.h };
  const edgeGap = (onLine: (o: Rect) => boolean, axis: AxisName, fromEnd: boolean): number | null => {
    const e0 = axis === "x" ? r.x : r.y;
    const e1 = axis === "x" ? r1.x : r1.y;
    let best: number | null = null;
    for (const o of others) {
      if (!onLine(o)) continue;
      const a = Math.max(e0, axis === "x" ? o.x : o.y);
      const b = Math.min(e1, axis === "x" ? o.x + o.w : o.y + o.h);
      if (b < a - eps) continue;
      const g = Math.max(0, fromEnd ? e1 - b : a - e0);
      if (best === null || g < best) best = g;
    }
    return best;
  };
  const top = (o: Rect) => Math.abs(o.y + o.h - r.y) < eps;
  const bottom = (o: Rect) => Math.abs(o.y - r1.y) < eps;
  const left = (o: Rect) => Math.abs(o.x + o.w - r.x) < eps;
  const right = (o: Rect) => Math.abs(o.x - r1.x) < eps;
  const near = (h: number | null, v: number | null) => (h === null ? v : v === null ? h : Math.min(h, v));
  return {
    nw: near(edgeGap(top, "x", false), edgeGap(left, "y", false)),
    ne: near(edgeGap(top, "x", true), edgeGap(right, "y", false)),
    sw: near(edgeGap(bottom, "x", false), edgeGap(left, "y", true)),
    se: near(edgeGap(bottom, "x", true), edgeGap(right, "y", true)),
  };
}

export function resizeFromCorner(origin: Rect, c: Corner, p: { x: number; y: number }, minimumWidth = MIN_W): Rect {
  const anchor = cornerPoint(origin, opposite[c]);
  const sx = c[1] === "e" ? 1 : -1;
  const sy = c[0] === "s" ? 1 : -1;
  const dx = (p.x - anchor.x) * sx;
  const dy = (p.y - anchor.y) * sy;
  const { w: w0, h: h0 } = origin;
  let s = (dx * w0 + dy * h0) / (w0 * w0 + h0 * h0);
  s = Math.max(s, minimumWidth / w0);
  const w = w0 * s;
  const h = h0 * s;
  return { x: sx > 0 ? anchor.x : anchor.x - w, y: sy > 0 ? anchor.y : anchor.y - h, w, h };
}

export function snapResize(r: Rect, origin: Rect, c: Corner, others: Rect[], threshold: number, minimumWidth = MIN_W, edges?: SnapEdges): Rect {
  if (edges) {
    delete edges.x;
    delete edges.y;
  }
  const eps = tolerance([r, origin, ...others]);
  const anchor = cornerPoint(origin, opposite[c]);
  const point = cornerPoint(r, c);
  const sx = c[1] === "e" ? 1 : -1;
  const sy = c[0] === "s" ? 1 : -1;
  let best = Infinity;
  let result = r;
  const consider = (width: number, distance: number, axis: AxisName, edge: string) => {
    if (distance > threshold || width < minimumWidth || Math.abs(width - r.w) >= best - eps) return;
    const h = (width * origin.h) / origin.w;
    best = Math.abs(width - r.w);
    if (edges) {
      delete edges.x;
      delete edges.y;
      edges[axis] = edge;
    }
    result = { x: sx > 0 ? anchor.x : anchor.x - width, y: sy > 0 ? anchor.y : anchor.y - h, w: width, h };
  };
  for (const [index, o] of others.entries()) {
    const nearY = r.y < o.y + o.h + threshold && o.y < r.y + r.h + threshold;
    const nearX = r.x < o.x + o.w + threshold && o.x < r.x + r.w + threshold;
    if (nearY) {
      for (const [edge, x] of [o.x, o.x + o.w].entries()) {
        consider((x - anchor.x) * sx, Math.abs(x - point.x), "x", `${index}:${edge}`);
      }
    }
    if (nearX) {
      for (const [edge, y] of [o.y, o.y + o.h].entries()) {
        consider(((y - anchor.y) * sy * origin.w) / origin.h, Math.abs(y - point.y), "y", `${index}:${edge}`);
      }
    }
  }
  return result;
}

export function resizeAroundCenter(r: Rect, w: number, minimumWidth = MIN_W): Rect {
  const nw = Math.max(w, minimumWidth);
  const nh = (nw * r.h) / r.w;
  return { x: r.x + (r.w - nw) / 2, y: r.y + (r.h - nh) / 2, w: nw, h: nh };
}

export function growAvoiding(r: Rect, w: number, others: Rect[], minimumWidth = MIN_W): Rect | null {
  const c = resizeAroundCenter(r, w, minimumWidth);
  const { w: nw, h: nh } = c;
  const anchors: Array<[number, number]> = [[0.5, 0.5], [0.5, 0], [0.5, 1], [0, 0.5], [1, 0.5], [0, 0], [1, 0], [0, 1], [1, 1]];
  for (const [ax, ay] of anchors) {
    const cand = { x: r.x + (r.w - nw) * ax, y: r.y + (r.h - nh) * ay, w: nw, h: nh };
    if (!overlapsAny(cand, others)) return cand;
  }
  return null;
}

export function facingGap(r: Rect, others: Rect[], axis: AxisName, dir: 1 | -1): number | null {
  const side = (axis === "y" ? 2 : 0) + (dir > 0 ? 1 : 0);
  const eps = tolerance([r, ...others]);
  const gaps = others.flatMap((o) => {
    const f = facing(r, o, side, eps);
    return f ? [f.gap] : [];
  });
  return gaps.length ? Math.min(...gaps) : null;
}

export function clampMove(r: Rect, others: Rect[], axis: AxisName, d: number): number {
  const gap = facingGap(r, others, axis, d > 0 ? 1 : -1);
  return gap === null ? d : Math.sign(d) * Math.min(Math.abs(d), gap);
}

export function transformGroup<T extends Rect>(members: T[], from: Rect, to: Rect): T[] {
  const k = from.w > 0 ? to.w / from.w : 1;
  return members.map((s) => ({
    ...s,
    x: to.x + (s.x - from.x) * k,
    y: to.y + (s.y - from.y) * k,
    w: s.w * k,
    h: s.h * k,
  }));
}

export function groupOverlaps(members: Rect[], from: Rect, to: Rect, others: Rect[]): boolean {
  return transformGroup(members, from, to).some((s) => overlapsAny(s, others));
}

export function freeGroup(members: Rect[], from: Rect, to: Rect, others: Rect[]): Rect {
  const live = transformGroup(members, from, to);
  if (!live.some((s) => overlapsAny(s, others))) return to;
  const xs = [0], ys = [0];
  for (const s of live) {
    for (const o of others) {
      xs.push(o.x + o.w - s.x, o.x - s.x - s.w);
      ys.push(o.y + o.h - s.y, o.y - s.y - s.h);
    }
  }
  let best: Rect | undefined;
  let cost = Infinity;
  for (const dx of xs) {
    for (const dy of ys) {
      const d = dx * dx + dy * dy;
      if (d >= cost) continue;
      const next = { ...to, x: to.x + dx, y: to.y + dy };
      if (!groupOverlaps(members, from, next, others)) {
        best = next;
        cost = d;
      }
    }
  }
  return best ?? from;
}

interface OuterEdge {
  axis: AxisName;
  at: number;
  from: number;
  to: number;
  key: string;
}

function outerEdges(rects: Rect[]): OuterEdge[] {
  const edges: OuterEdge[] = [];
  const eps = tolerance(rects);
  for (const [i, r] of rects.entries()) {
    for (const side of ["left", "right", "top", "bottom"] as const) {
      const axis: AxisName = side === "left" || side === "right" ? "x" : "y";
      const at = side === "left" ? r.x : side === "right" ? r.x + r.w : side === "top" ? r.y : r.y + r.h;
      let spans = axis === "x" ? [[r.y, r.y + r.h]] : [[r.x, r.x + r.w]];
      for (const [j, o] of rects.entries()) {
        if (i === j) continue;
        const covers = side === "left"
          ? o.x < at - eps && o.x + o.w >= at - eps
          : side === "right"
            ? o.x <= at + eps && o.x + o.w > at + eps
            : side === "top"
              ? o.y < at - eps && o.y + o.h >= at - eps
              : o.y <= at + eps && o.y + o.h > at + eps;
        if (!covers) continue;
        const lo = axis === "x" ? o.y : o.x;
        const hi = lo + (axis === "x" ? o.h : o.w);
        spans = spans.flatMap(([a, b]) =>
          hi <= a || lo >= b
            ? [[a, b]]
            : [[a, Math.min(b, lo)], [Math.max(a, hi), b]].filter(([u, v]) => v > u),
        );
      }
      for (const [from, to] of spans) edges.push({ axis, at, from, to, key: `${i}:${side}` });
    }
  }
  return edges;
}

function edgeMatches(edge: OuterEdge, others: Rect[], threshold: number): Array<{ at: number; key: string }> {
  return others.flatMap((o, i) => {
    const lo = edge.axis === "x" ? o.y : o.x;
    const hi = lo + (edge.axis === "x" ? o.h : o.w);
    if (edge.from >= hi + threshold || lo >= edge.to + threshold) return [];
    const positions = edge.axis === "x" ? [o.x, o.x + o.w] : [o.y, o.y + o.h];
    return positions.flatMap((at, side) => Math.abs(at - edge.at) <= threshold ? [{ at, key: `${edge.key}:${i}:${side}` }] : []);
  });
}

export function snapGroup(members: Rect[], from: Rect, to: Rect, others: Rect[], threshold: number, edges: SnapEdges = {}): Rect {
  const eps = tolerance([from, to, ...members, ...others]);
  let dx = Infinity;
  let dy = Infinity;
  for (const edge of outerEdges(transformGroup(members, from, to))) {
    for (const match of edgeMatches(edge, others, threshold)) {
      const delta = match.at - edge.at;
      if (edge.axis === "x" && Math.abs(delta) < Math.abs(dx) - eps) {
        dx = delta;
        edges.x = match.key;
      }
      if (edge.axis === "y" && Math.abs(delta) < Math.abs(dy) - eps) {
        dy = delta;
        edges.y = match.key;
      }
    }
  }
  return {
    ...to,
    x: to.x + (Number.isFinite(dx) ? dx : 0),
    y: to.y + (Number.isFinite(dy) ? dy : 0),
  };
}

export function snapGroupResize(
  members: Rect[],
  from: Rect,
  to: Rect,
  c: Corner,
  others: Rect[],
  threshold: number,
  minimumWidth: number,
  edges: SnapEdges = {},
): Rect {
  if (members.length === 1) return snapResize(to, from, c, others, threshold, minimumWidth, edges);
  const eps = tolerance([from, to, ...members, ...others]);
  const anchor = cornerPoint(from, opposite[c]);
  let result = to;
  let best = Infinity;
  for (const edge of outerEdges(transformGroup(members, from, to))) {
    for (const match of edgeMatches(edge, others, threshold)) {
      const distance = (edge.at - anchor[edge.axis]) / (to.w / from.w);
      if (Math.abs(distance) < 1e-9) continue;
      const k = (match.at - anchor[edge.axis]) / distance;
      const width = from.w * k;
      if (width < minimumWidth || Math.abs(width - to.w) >= best - eps) continue;
      result = {
        x: anchor.x + (from.x - anchor.x) * k,
        y: anchor.y + (from.y - anchor.y) * k,
        w: width,
        h: from.h * k,
      };
      best = Math.abs(width - to.w);
      delete edges.x;
      delete edges.y;
      edges[edge.axis] = match.key;
    }
  }
  return result;
}

export interface Unit {
  device: string;
  rect: Rect;
}

const SCALE = 2 ** 18;
const fixed = (v: number) => BigInt(Math.floor(v * SCALE + 0.5));
interface Coordinate { grid: bigint; value: number }
const coordinate = (value: number, grid = fixed(value)): Coordinate => ({ grid, value });
interface Axis {
  start: Coordinate;
  size: bigint;
  extent: number;
  low?: Coordinate;
  high?: Coordinate;
  slope: number;
  excluded: [Coordinate, Coordinate][];
}
const minB = (a: bigint, b: bigint) => (a < b ? a : b);
const maxB = (a: bigint, b: bigint) => (a > b ? a : b);
const lower = (a: Axis, v: Coordinate) => {
  if (!a.low || v.grid > a.low.grid || (v.grid === a.low.grid && v.value > a.low.value)) a.low = v;
};
const upper = (a: Axis, v: Coordinate) => {
  if (!a.high || v.grid < a.high.grid || (v.grid === a.high.grid && v.value < a.high.value)) a.high = v;
};
const makeAxis = (start: number, size: number): Axis => ({
  start: coordinate(start),
  size: fixed(start + size) - fixed(start),
  extent: size,
  slope: 0,
  excluded: [],
});
const beforeEdge = (a: Axis, edge: Coordinate) => coordinate(edge.value - a.extent, edge.grid - a.size);

function keepInterval(a: Axis, lo: Coordinate, hi: Coordinate) {
  if (a.start.grid > lo.grid) {
    lower(a, a.start);
    upper(a, a.start);
  } else upper(a, lo);
  const end = a.start.grid + a.size;
  if (end < hi.grid) {
    lower(a, a.start);
    upper(a, a.start);
  } else lower(a, beforeEdge(a, hi));
}

function minimize(a: Axis): Coordinate | undefined {
  const intervals: [Coordinate, Coordinate][] = [];
  for (const interval of a.excluded.sort((u, v) => (u[0].grid < v[0].grid ? -1 : u[0].grid > v[0].grid ? 1 : 0))) {
    const last = intervals[intervals.length - 1];
    if (last && interval[0].grid < last[1].grid) {
      if (interval[1].grid > last[1].grid) last[1] = interval[1];
    } else intervals.push([...interval]);
  }
  let at = a.slope > 0 ? a.low : a.slope < 0 ? a.high : a.start;
  if (at === undefined) return undefined;
  if (a.low !== undefined && at.grid < a.low.grid) at = a.low;
  if (a.high !== undefined && at.grid > a.high.grid) at = a.high;
  if (a.slope < 0) intervals.reverse();
  for (const [lo, hi] of intervals) {
    if (lo.grid < at.grid && at.grid < hi.grid) {
      if (a.slope === 0) {
        const left = a.low === undefined || lo.grid >= a.low.grid;
        const right = a.high === undefined || hi.grid <= a.high.grid;
        if (!left && !right) return undefined;
        at = left && (!right || at.grid - lo.grid <= hi.grid - at.grid) ? lo : hi;
      } else at = a.slope > 0 ? hi : lo;
    }
  }
  return (a.low === undefined || at.grid >= a.low.grid) && (a.high === undefined || at.grid <= a.high.grid) ? at : undefined;
}

function nearestOutsideCorner(s: Rect, b: Rect): Rect {
  let best = s;
  let distance = Infinity;
  for (const y of [b.y - s.h, b.y + b.h]) {
    for (const x of [b.x - s.w, b.x + b.w]) {
      const d = Math.hypot(x - s.x, y - s.y);
      if (d < distance) {
        best = { ...s, x, y };
        distance = d;
      }
    }
  }
  return best;
}

function settledRect(s: Rect, others: Rect[]): Rect {
  if (others.some((t) => s.x < t.x + t.w && t.x < s.x + s.w && s.y < t.y + t.h && t.y < s.y + s.h)) return s;
  const x = makeAxis(s.x, s.w);
  const y = makeAxis(s.y, s.h);
  let hasFacing = false;
  for (const t of others) {
    const tx = coordinate(t.x);
    const ty = coordinate(t.y);
    const right = coordinate(t.x + t.w);
    const bottom = coordinate(t.y + t.h);
    const ox = minB(x.start.grid + x.size, right.grid) > maxB(x.start.grid, tx.grid);
    const oy = minB(y.start.grid + y.size, bottom.grid) > maxB(y.start.grid, ty.grid);
    hasFacing ||= ox || oy;
    if (oy && !ox) {
      keepInterval(y, ty, bottom);
      if (x.start.grid >= right.grid) {
        lower(x, right);
        x.slope++;
      } else {
        upper(x, beforeEdge(x, tx));
        x.slope--;
      }
    } else if (ox && !oy) {
      keepInterval(x, tx, right);
      if (y.start.grid >= bottom.grid) {
        lower(y, bottom);
        y.slope++;
      } else {
        upper(y, beforeEdge(y, ty));
        y.slope--;
      }
    } else {
      x.excluded.push([beforeEdge(x, tx), right]);
      y.excluded.push([beforeEdge(y, ty), bottom]);
    }
  }
  if (!hasFacing && others.length) return nearestOutsideCorner(s, bounds(others));
  const px = minimize(x);
  const py = minimize(y);
  if (px === undefined || py === undefined) return s;
  return { ...s, x: px.value, y: py.value };
}

const compareId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function compactUnits(units: Unit[], editedDevice: string): Unit[] {
  const result = units.map((u) => ({ ...u, rect: { ...u.rect } })).sort((a, b) => compareId(a.device, b.device));
  result.forEach((u, i) => {
    if (u.device !== editedDevice) return;
    const others = result.filter((_, j) => i !== j);
    u.rect = settledRect(u.rect, others.map((o) => o.rect));
  });
  return result;
}
