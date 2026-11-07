// Lines through a series of points, shared by the chart, the sparkline and the stat card.

/** `linear` joins points straight, `smooth` curves through them without overshooting, `step` holds each value until the next. */
export type Curve = "linear" | "smooth" | "step";

export type Point = [number, number];
export type Segment = { from: Point; c1: Point; c2: Point; to: Point };

const straight = (from: Point, to: Point): Segment => ({ from, c1: from, c2: to, to });

/** Cubic segments through the points. Smooth is monotone, so it never draws a peak or dip the data does not have. */
export function segmentsOf(points: Point[], curve: Curve): Segment[] {
  const out: Segment[] = [];
  if (curve === "step") {
    for (let i = 1; i < points.length; i++) {
      const corner: Point = [points[i][0], points[i - 1][1]];
      out.push(straight(points[i - 1], corner), straight(corner, points[i]));
    }
    return out;
  }
  if (curve === "linear" || points.length < 3) {
    for (let i = 1; i < points.length; i++) out.push(straight(points[i - 1], points[i]));
    return out;
  }
  const n = points.length;
  const slope = (i: number) => (points[i + 1][1] - points[i][1]) / (points[i + 1][0] - points[i][0] || 1);
  const tangents = new Array<number>(n);
  for (let i = 1; i < n - 1; i++) {
    const h0 = points[i][0] - points[i - 1][0];
    const h1 = points[i + 1][0] - points[i][0];
    const s0 = slope(i - 1);
    const s1 = slope(i);
    const p = (s0 * h1 + s1 * h0) / (h0 + h1 || 1);
    tangents[i] = (Math.sign(s0) + Math.sign(s1)) * Math.min(Math.abs(s0), Math.abs(s1), 0.5 * Math.abs(p)) || 0;
  }
  tangents[0] = (3 * slope(0) - tangents[1]) / 2;
  tangents[n - 1] = (3 * slope(n - 2) - tangents[n - 2]) / 2;
  for (let i = 1; i < n; i++) {
    const [x0, y0] = points[i - 1];
    const [x1, y1] = points[i];
    const third = (x1 - x0) / 3;
    out.push({
      from: points[i - 1],
      c1: [x0 + third, y0 + tangents[i - 1] * third],
      c2: [x1 - third, y1 - tangents[i] * third],
      to: points[i],
    });
  }
  return out;
}

export const pt = ([px, py]: Point) => `${Math.round(px * 1000) / 1000} ${Math.round(py * 1000) / 1000}`;
export const forward = (segments: Segment[]) => segments.map((s) => `C${pt(s.c1)} ${pt(s.c2)} ${pt(s.to)}`).join("");
export const backward = (segments: Segment[]) =>
  [...segments]
    .reverse()
    .map((s) => `C${pt(s.c2)} ${pt(s.c1)} ${pt(s.from)}`)
    .join("");

/** A path through the points: `M` to the first, then the curve. */
export const pathOf = (points: Point[], curve: Curve) =>
  points.length ? `M${pt(points[0])}${forward(segmentsOf(points, curve))}` : "";
