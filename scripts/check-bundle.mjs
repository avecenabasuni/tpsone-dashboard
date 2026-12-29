import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

function initialJs(dir) {
  const manifest = JSON.parse(
    readFileSync(join(dir, ".vite/manifest.json"), "utf8"),
  );
  assert.ok(manifest["index.html"]?.isEntry, "Missing index.html entry");
  const files = new Set();
  function visit(key) {
    const chunk = manifest[key];
    assert.ok(chunk, "Unknown manifest key " + key);
    if (files.has(chunk.file)) return;
    files.add(chunk.file);
    for (const dependency of chunk.imports ?? []) visit(dependency);
  }
  visit("index.html");
  let raw = 0;
  let gzip = 0;
  for (const file of files) {
    if (!/\.m?js$/.test(file)) continue;
    const bytes = readFileSync(join(dir, file));
    raw += bytes.length;
    gzip += gzipSync(bytes).length;
  }
  assert.ok(raw > 0, "No initial JavaScript found");
  return { raw, gzip };
}

const current = initialJs("dist");
console.log("Initial JS (bytes)", current);
if (process.env.RADAR_BASE_DIST) {
  const base = initialJs(process.env.RADAR_BASE_DIST);
  console.log("Base JS (bytes)", base);
  for (const key of ["raw", "gzip"]) {
    const growth = (current[key] / base[key] - 1) * 100;
    const message = "Initial JS " + key + " change " + growth.toFixed(2) + "%";
    if (current[key] * 10 > base[key] * 11)
      console.warn("::warning::" + message);
    else console.log(message);
  }
} else {
  console.warn("No RADAR_BASE_DIST supplied. Growth was not evaluated.");
}
