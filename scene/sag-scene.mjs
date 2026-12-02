#!/usr/bin/env node
/**
 * sag-bar-lab — stage scene generator (zero runtime dependencies).
 *
 * The soft line is ONE cubic Bezier whose four pull-bend points, in order,
 * are exactly the script-specified anchors:
 *
 *   P0 = (0,0)  ->  P1 = (0,4)  ->  P2 = (6,4)  ->  P3 = (6,0)
 *
 * The weights below are the same cubic weights pts' `Curve.bezier` uses
 * (src/Op.ts), so the generated curve is identical to the library curve:
 *   B(t) = (1-t)^3 P0 + 3(1-t)^2 t P1 + 3(1-t) t^2 P2 + t^3 P3
 *
 * With these controls:
 *   x(t) = 6 t^2 (3 - 2t)
 *   y(t) = 12 t (1 - t)          (max 3 at t = 0.5 -> apex (3,3))
 *
 * y = 2 crossings: t = (1 ∓ 1/√3)/2 -> x = 3 ∓ 4/√3
 *   left  = 0.690598923...  -> 0.6906
 *   right = 5.309401077...  -> 5.3094
 * y = 3 touches once at the apex (tangent). y = 4 has no crossing.
 *
 * Outputs (next to this script):
 *   sag-bar-scene.svg   the diagram per the blocking notes
 *   shot-log.txt        the four-row continuity record (4-decimal coords)
 *   scene-data.json     machine-readable verified geometry + checks
 *
 * Run:  node scene/sag-scene.mjs
 */

import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

/* ------------------------------------------------------------------ */
/* Fixed scene data — do not substitute the four bend points or heights */
/* ------------------------------------------------------------------ */

const BEND = [
  [0, 0], // 线头 / 拉弯点 1 (left ground end)
  [0, 4], // 拉弯点 2 (upper-left handle, sits on the h=4 rod end)
  [6, 4], // 拉弯点 3 (upper-right handle, sits on the h=4 rod end)
  [6, 0], // 线头 / 拉弯点 4 (right ground end)
];

const RODS = [
  { h: 2, style: "solid-hero", label: "height-2 prop rod" },
  { h: 3, style: "solid-quiet", label: "height-3 rod (apex tangent)" },
  { h: 4, style: "dashed", label: "height-4 rod (clear over the curve)" },
];

const ANCHOR_LEFT_X = 0.6906;
const ANCHOR_RIGHT_X = 5.3094;
const ANCHOR_APEX = [3, 3];
const TOL = 0.001; // coordinates must agree with the brief within one thousandth

const STEPS = 480; // “按步数撒在弯线上的点” — sampling density for checks

/* ------------------------------------------------------------------ */
/* Geometry                                                            */
/* ------------------------------------------------------------------ */

/** Evaluate the single cubic Bezier at t in [0,1] (pts Curve.bezier weights). */
function bezierAt(t, c = BEND) {
  const mt = 1 - t;
  const w0 = mt * mt * mt;
  const w1 = 3 * mt * mt * t;
  const w2 = 3 * mt * t * t;
  const w3 = t * t * t;
  return [
    w0 * c[0][0] + w1 * c[1][0] + w2 * c[2][0] + w3 * c[3][0],
    w0 * c[0][1] + w1 * c[1][1] + w2 * c[2][1] + w3 * c[3][1],
  ];
}

/** Densely sampled curve points, the same shape as Curve.bezier(ctrls, steps). */
function sampleCurve(steps = STEPS) {
  const pts = [];
  for (let i = 0; i <= steps; i++) pts.push(bezierAt(i / steps));
  return pts;
}

/**
 * Exact crossings of the curve with a horizontal rod y = h.
 * y(t) = 12 t (1 - t), so 12t(1-t) = h  ->  t = (1 ± sqrt(1 - h/3)) / 2.
 */
function crossingsAtHeight(h) {
  const disc = 1 - h / 3;
  if (disc < -1e-12) return [];
  const s = Math.sqrt(Math.max(0, disc));
  const ts = [(1 - s) / 2, (1 + s) / 2].filter(
    (t) => t >= -1e-12 && t <= 1 + 1e-12,
  );
  const seen = new Set();
  const out = [];
  for (const t of ts) {
    const tt = Math.min(1, Math.max(0, t));
    const key = tt.toFixed(12);
    if (seen.has(key)) continue;
    seen.add(key);
    const p = bezierAt(tt);
    out.push({ t: tt, x: p[0], y: p[1] });
  }
  return out.sort((a, b) => a.x - b.x);
}

/** Segment-segment intersection, same formulation as pts Line.intersectLine2D. */
function segIntersect(a, b, c, d) {
  const rx = b[0] - a[0];
  const ry = b[1] - a[1];
  const sx = d[0] - c[0];
  const sy = d[1] - c[1];
  const rxs = rx * sy - ry * sx;
  if (Math.abs(rxs) < 1e-15) return undefined; // parallel / collinear
  const qpx = c[0] - a[0];
  const qpy = c[1] - a[1];
  const t = (qpx * sy - qpy * sx) / rxs;
  const u = (qpx * ry - qpy * rx) / rxs;
  if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return undefined;
  return [a[0] + t * rx, a[1] + t * ry];
}

/** Intersect the sampled curve polyline with a rod segment; dedupe near-equal hits. */
function sampledCrossings(rodH) {
  const curve = sampleCurve();
  const rod = [
    [0, rodH],
    [6, rodH],
  ];
  const hits = [];
  for (let i = 0; i < curve.length - 1; i++) {
    const hit = segIntersect(curve[i], curve[i + 1], rod[0], rod[1]);
    if (hit) {
      if (!hits.some((p) => Math.hypot(p[0] - hit[0], p[1] - hit[1]) < 1e-5)) {
        hits.push(hit);
      }
    }
  }
  return hits.sort((a, b) => a[0] - b[0]);
}

/** Shoelace area of the four bend points as a polygon (the library Polygon area). */
function polygonArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a) / 2;
}

const f4 = (n) => n.toFixed(4);

/* ------------------------------------------------------------------ */
/* Compute the record                                                  */
/* ------------------------------------------------------------------ */

const h2 = crossingsAtHeight(2);
const h3 = crossingsAtHeight(3);
const h4 = crossingsAtHeight(4);
const apex = bezierAt(0.5);
const curvePts = sampleCurve();
const maxY = Math.max(...curvePts.map((p) => p[1]));

const checks = [];
const check = (name, ok, detail) => {
  checks.push({ name, ok: Boolean(ok), detail });
  if (!ok) console.error(`FAIL: ${name} — ${detail}`);
};

check("left contact x rounds to 0.6906", f4(h2[0].x) === "0.6906", {
  got: f4(h2[0].x),
  exact: h2[0].x,
});
check("right contact x rounds to 5.3094", f4(h2[1].x) === "5.3094", {
  got: f4(h2[1].x),
  exact: h2[1].x,
});
check(
  "left contact within 0.001 of 0.6906",
  Math.abs(h2[0].x - ANCHOR_LEFT_X) <= TOL,
  h2[0].x,
);
check(
  "right contact within 0.001 of 5.3094",
  Math.abs(h2[1].x - ANCHOR_RIGHT_X) <= TOL,
  h2[1].x,
);
check(
  "two contacts on y=2",
  h2.length === 2,
  h2.map((p) => [f4(p.x), f4(p.y)]),
);
check(
  "contacts sit exactly on rod height 2",
  h2.every((p) => Math.abs(p.y - 2) < 1e-12),
  h2.map((p) => p.y),
);
check("left contact x < 1", h2[0].x < 1, h2[0].x);
check("right contact x > 5", h2[1].x > 5, h2[1].x);
check("apex is (3,3)", Math.hypot(apex[0] - 3, apex[1] - 3) < 1e-12, apex);
check(
  "apex row coordinate 3.0000",
  f4(apex[0]) === "3.0000" && f4(apex[1]) === "3.0000",
  [f4(apex[0]), f4(apex[1])],
);
check(
  "apex is the midpoint of the two contacts",
  Math.abs((h2[0].x + h2[1].x) / 2 - 3) < 1e-12,
  (h2[0].x + h2[1].x) / 2,
);
check(
  "equal horizontal apex-to-contact distances",
  Math.abs(3 - h2[0].x - (h2[1].x - 3)) < 1e-12,
  [3 - h2[0].x, h2[1].x - 3],
);
check(
  "y=3 rod touched exactly once at apex (tangent)",
  h3.length === 1 && Math.abs(h3[0].x - 3) < 1e-9,
  h3,
);
check("y=4 rod has zero meetings", h4.length === 0, h4);
check("curve maximum height is 3", Math.abs(maxY - 3) < 1e-9, maxY);
check(
  "left thread end is (0,0)",
  Math.hypot(curvePts[0][0] - 0, curvePts[0][1] - 0) < 1e-12,
  curvePts[0],
);
check(
  "right thread end is (6,0)",
  Math.hypot(curvePts.at(-1)[0] - 6, curvePts.at(-1)[1] - 0) < 1e-12,
  curvePts.at(-1),
);
check(
  "bend-point polygon area is 24 (0..6 x 0..4 rectangle)",
  polygonArea(BEND) === 24,
  polygonArea(BEND),
);

// Cross-check analytic contacts against straight-segment intersection on the
// sampled curve (the library's Line.intersectLine2D operation).
const samp2 = sampledCrossings(2);
check(
  "sampled line intersections reproduce both y=2 contacts",
  samp2.length === 2 &&
    samp2.every((p, i) => Math.hypot(p[0] - h2[i].x, p[1] - 2) < 2e-4),
  samp2.map((p) => p.map((n) => +n.toFixed(6))),
);
const samp4 = sampledCrossings(4);
check(
  "sampled line intersections find no y=4 contact",
  samp4.length === 0,
  samp4,
);

const allOk = checks.every((c) => c.ok);

/* ------------------------------------------------------------------ */
/* Four-row continuity record (场记)                                    */
/* ------------------------------------------------------------------ */

const shotLog =
  [
    `高度2杆两个擦点：(${f4(h2[0].x)}, ${f4(h2[0].y)})  (${f4(h2[1].x)}, ${f4(h2[1].y)})`,
    `拱顶（压在高度3杆上，相切只擦一下）：(${f4(apex[0])}, ${f4(apex[1])})`,
    `高度4杆：从 (0.0000, 4.0000) 拉直接到 (6.0000, 4.0000)，与软线碰面 0 次（没有碰面）`,
    `两个线头（地面高度0只接住这两点）：(0.0000, 0.0000)  (6.0000, 0.0000)`,
  ].join("\n") + "\n";

writeFileSync(join(HERE, "shot-log.txt"), shotLog, "utf8");

const data = {
  title: "sag-bar-lab",
  bendPoints: BEND.map((p) => ({ x: p[0], y: p[1] })),
  curve: {
    kind: "cubic-bezier",
    weights: "pts Curve.bezier",
    steps: STEPS,
    maxY: maxY,
    apex: { x: apex[0], y: apex[1] },
  },
  rods: RODS.map((r) => ({ height: r.h, xFrom: 0, xTo: 6, style: r.style })),
  contactsHeight2: h2.map((p) => ({
    x: p.x,
    y: p.y,
    x4: f4(p.x),
    y4: f4(p.y),
  })),
  contactsHeight3: h3.map((p) => ({ x: p.x, y: p.y })),
  contactsHeight4: [],
  threadEnds: [
    { x: 0, y: 0, x4: "0.0000", y4: "0.0000" },
    { x: 6, y: 0, x4: "6.0000", y4: "0.0000" },
  ],
  bendPolygonArea: polygonArea(BEND),
  shotLog: shotLog.trimEnd().split("\n"),
  checks,
};
writeFileSync(
  join(HERE, "scene-data.json"),
  JSON.stringify(data, null, 2) + "\n",
  "utf8",
);

/* ------------------------------------------------------------------ */
/* SVG rendering                                                        */
/* ------------------------------------------------------------------ */

// Uniform affine map: data units -> SVG user units (130 px per unit).
const S = 130;
const OX = 120; // screen X of data x = 0
const OY = 640; // screen Y of data y = 0 (SVG y grows downward)
const X = (x) => OX + S * x;
const Y = (y) => OY - S * y;

const W = 1020;
const H = 760;

const C = {
  ink: "#141414",
  rod: "#0a0a0a",
  quietRod: "#8c8c8c",
  ground: "#3d3d3d",
  paper: "#ffffff",
};

const circle = (cx, cy, r, attrs = "") =>
  `  <circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${r}" ${attrs}/>`;

const svg = [
  `<?xml version="1.0" encoding="UTF-8"?>`,
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"`,
  `     role="img" aria-label="Sag curve with rods at heights 2, 3 and 4">`,
  `  <title>sag-bar-lab — soft line, rods at y=2 (solid), y=3 (tangent at apex), y=4 (dashed)</title>`,
  `  <rect x="0" y="0" width="${W}" height="${H}" fill="${C.paper}"/>`,
  ``,
  `  <!-- ground at y=0: the straight line only holds the two thread ends -->`,
  `  <line x1="${X(0)}" y1="${Y(0)}" x2="${X(6)}" y2="${Y(0)}"`,
  `        stroke="${C.ground}" stroke-width="3" stroke-linecap="butt"/>`,
  ``,
  `  <!-- height-3 rod: same straight rod, only brushes the apex (quiet solid) -->`,
  `  <line x1="${X(0)}" y1="${Y(3)}" x2="${X(6)}" y2="${Y(3)}"`,
  `        stroke="${C.quietRod}" stroke-width="2" stroke-linecap="butt"/>`,
  ``,
  `  <!-- height-2 prop rod: solid, 0 -> 6 -->`,
  `  <line x1="${X(0)}" y1="${Y(2)}" x2="${X(6)}" y2="${Y(2)}"`,
  `        stroke="${C.rod}" stroke-width="3.4" stroke-linecap="butt"/>`,
  ``,
  `  <!-- height-4 rod: dashed, clear above the whole curve, no solid dots -->`,
  `  <line x1="${X(0)}" y1="${Y(4)}" x2="${X(6)}" y2="${Y(4)}"`,
  `        stroke="${C.rod}" stroke-width="2.8" stroke-dasharray="15 10" stroke-linecap="butt"/>`,
  ``,
  `  <!-- the continuous soft line: exact cubic Bezier through the four pull-bend points -->`,
  `  <path d="M ${X(BEND[0][0]).toFixed(2)} ${Y(BEND[0][1]).toFixed(2)}`,
  `           C ${X(BEND[1][0]).toFixed(2)} ${Y(BEND[1][1]).toFixed(2)},`,
  `             ${X(BEND[2][0]).toFixed(2)} ${Y(BEND[2][1]).toFixed(2)},`,
  `             ${X(BEND[3][0]).toFixed(2)} ${Y(BEND[3][1]).toFixed(2)}"`,
  `        fill="none" stroke="${C.ink}" stroke-width="4"`,
  `        stroke-linecap="round" stroke-linejoin="round"/>`,
  ``,
  `  <!-- the two y=2 brush contacts: solid dots -->`,
  circle(X(h2[0].x), Y(2), 9.5, `fill="#000000"`),
  circle(X(h2[1].x), Y(2), 9.5, `fill="#000000"`),
  ``,
  `  <!-- apex marker: one small ring above the y=2 solid rod, on the y=3 rod -->`,
  circle(X(3), Y(3), 14, `fill="#ffffff" stroke="#000000" stroke-width="3"`),
  ``,
  `  <!-- the four pull-bend points: hollow small circles -->`,
  ...BEND.map(([bx, by]) =>
    circle(
      X(bx),
      Y(by),
      8.5,
      `fill="#ffffff" stroke="#000000" stroke-width="2.2"`,
    ),
  ),
  `</svg>`,
  ``,
].join("\n");

writeFileSync(join(HERE, "sag-bar-scene.svg"), svg, "utf8");

/* ------------------------------------------------------------------ */
/* Console report                                                      */
/* ------------------------------------------------------------------ */

console.log("=== sag-bar-lab scene verification ===");
console.log(shotLog.trimEnd());
console.log("");
for (const c of checks)
  console.log(
    `${c.ok ? "PASS" : "FAIL"}  ${c.name}${c.ok ? "" : `  -> ${JSON.stringify(c.detail)}`}`,
  );
console.log("");
console.log(
  `left  contact exact x = ${h2[0].x.toFixed(12)}  (logged ${f4(h2[0].x)})`,
);
console.log(
  `right contact exact x = ${h2[1].x.toFixed(12)}  (logged ${f4(h2[1].x)})`,
);
console.log(
  `apex                 = (${apex[0].toFixed(12)}, ${apex[1].toFixed(12)})`,
);
console.log(`outputs written to ${HERE}`);
if (!allOk) {
  console.error("Scene verification failed.");
  process.exit(1);
}
console.log("All checks passed.");
