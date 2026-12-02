import { describe, expect, it } from "vitest";
import { Curve, Line, Polygon } from "../Op";
import { Group, Pt } from "../Pt";

/**
 * sag-bar-lab — the stage brief as an executable geometry contract.
 *
 * The brief fixes one continuous soft line (a single cubic Bezier pulled
 * through exactly four points) and three straight rods at heights 2, 3, 4.
 * These checks go through the library's own unchanged operations:
 *   - Curve.bezier: points scattered on the curve by step count
 *   - Line.intersectLine2D: intersections of the sampled curve segments
 *     with the rod segments (straight line against straight line)
 *   - Polygon.area: area of the four bend points as a polygon
 *
 * The library source is not modified; only this scene contract is added.
 */

const BEND: Array<[number, number]> = [
  [0, 0],
  [0, 4],
  [6, 4],
  [6, 0],
];

const STEPS = 2000;
const ROUND4 = (n: number) => n.toFixed(4);

/** Intersect every sampled curve segment with the rod segment at height h. */
function rodHits(h: number): Array<[number, number]> {
  const curve = Curve.bezier(Group.fromArray(BEND), STEPS);
  const rod = [new Pt(0, h), new Pt(6, h)];
  const hits: Array<[number, number]> = [];
  for (let i = 0; i < curve.length - 1; i++) {
    const hit = Line.intersectLine2D([curve[i], curve[i + 1]], rod);
    if (hit) {
      const p: [number, number] = [hit.x, hit.y];
      const duplicate = hits.some(
        (q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-6,
      );
      if (!duplicate) hits.push(p);
    }
  }
  return hits.sort((a, b) => a[0] - b[0]);
}

describe("sag-bar-lab scene", () => {
  it("keeps the four pull-bend points in the fixed order", () => {
    expect(BEND).toEqual([
      [0, 0],
      [0, 4],
      [6, 4],
      [6, 0],
    ]);
  });

  it("scatters the curve by steps and runs from (0,0) through apex (3,3) to (6,0)", () => {
    const curve = Curve.bezier(Group.fromArray(BEND), STEPS);
    expect(curve).toHaveLength(STEPS + 1);

    const start = curve[0];
    const apex = curve[STEPS / 2];
    const end = curve[curve.length - 1];

    expect(start.x).toBeCloseTo(0, 12);
    expect(start.y).toBeCloseTo(0, 12);
    expect(apex.x).toBeCloseTo(3, 10);
    expect(apex.y).toBeCloseTo(3, 10);
    expect(end.x).toBeCloseTo(6, 12);
    expect(end.y).toBeCloseTo(0, 12);

    const maxY = Math.max(...curve.map((p) => p.y));
    expect(maxY).toBeCloseTo(3, 10);
  });

  it("meets the height-2 solid rod at the two brush contacts 0.6906 and 5.3094", () => {
    const hits = rodHits(2);
    expect(hits).toHaveLength(2);

    const [left, right] = hits;
    expect(ROUND4(left[0])).toBe("0.6906");
    expect(ROUND4(right[0])).toBe("5.3094");
    expect(left[1]).toBeCloseTo(2, 9);
    expect(right[1]).toBeCloseTo(2, 9);

    // The brief allows the logged coordinates to differ from the anchors
    // by less than one thousandth.
    expect(Math.abs(left[0] - 0.6906)).toBeLessThan(0.001);
    expect(Math.abs(right[0] - 5.3094)).toBeLessThan(0.001);

    // Left contact is left of x=1, right contact is right of x=5, and the
    // apex sits exactly between the two contacts. The library's Pt stores
    // coordinates as Float32, so allow float32-scale rounding here.
    expect(left[0]).toBeLessThan(1);
    expect(right[0]).toBeGreaterThan(5);
    expect((left[0] + right[0]) / 2).toBeCloseTo(3, 6);
    expect(3 - left[0]).toBeCloseTo(right[0] - 3, 6);
  });

  it("brushes the height-3 rod exactly once at the apex", () => {
    const hits = rodHits(3);
    expect(hits).toHaveLength(1);
    expect(hits[0][0]).toBeCloseTo(3, 6);
    expect(hits[0][1]).toBeCloseTo(3, 6);
  });

  it("never meets the height-4 dashed rod", () => {
    expect(rodHits(4)).toHaveLength(0);
  });

  it("keeps the bend-point polygon area at 24", () => {
    expect(Polygon.area(Group.fromArray(BEND))).toBeCloseTo(24, 10);
  });
});
