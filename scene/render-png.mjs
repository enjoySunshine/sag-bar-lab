#!/usr/bin/env node
/**
 * Rasterize sag-bar-scene.svg -> sag-bar-scene.png (2x, 2040 px wide).
 *
 * Prefers @resvg/resvg-js (installed anywhere resolvable, including the
 * isolated tool prefix at /tmp/resvg-tool). Falls back to ImageMagick
 * `convert` if resvg is unavailable.
 *
 * Run:  node scene/render-png.mjs
 */

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const SVG = join(HERE, "sag-bar-scene.svg");
const PNG = join(HERE, "sag-bar-scene.png");
const WIDTH = 2040;

const require = createRequire(import.meta.url);

let Resvg = null;
for (const spec of [
  "@resvg/resvg-js",
  "/tmp/resvg-tool/node_modules/@resvg/resvg-js",
]) {
  try {
    ({ Resvg } = require(spec));
    if (Resvg) break;
  } catch {
    /* try next */
  }
}

if (Resvg) {
  const svg = readFileSync(SVG, "utf8");
  const resvg = new Resvg(svg, {
    fitTo: { mode: "width", value: WIDTH },
    background: "white",
  });
  const png = resvg.render().asPng();
  writeFileSync(PNG, png);
  console.log(`wrote ${PNG} (${png.length} bytes, width ${WIDTH}) via resvg`);
} else {
  try {
    execFileSync(
      "convert",
      [SVG, "-background", "white", "-resize", `${WIDTH}x`, PNG],
      { stdio: "inherit" },
    );
    console.log(`wrote ${PNG} via ImageMagick`);
  } catch (err) {
    console.error(
      "No SVG rasterizer available. Install @resvg/resvg-js or ImageMagick.",
    );
    console.error(err.message);
    process.exit(1);
  }
}

if (!existsSync(PNG)) process.exit(1);
