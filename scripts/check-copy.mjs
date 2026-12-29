import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { FUNNEL_STATUS_LABELS } from "../shared/funnel-status.ts";
import { DEAL_ROLES } from "../shared/project-owners.ts";
import { REPORT_LABELS } from "../src/lib/dashboard-labels.ts";
import { PIC_LABELS, PROJECT_LABELS } from "../src/lib/project-labels.ts";

assert.deepEqual(PIC_LABELS, {
  tps: "PIC Technical (TPS)",
  ps: "PIC Commercial (PS)",
});
assert.deepEqual(FUNNEL_STATUS_LABELS, {
  above_funnel: "Above Funnel",
  in_funnel: "In Funnel",
  commit: "Commit",
  won: "Won",
  lost: "Lost",
  dropped: "Dropped",
});
assert.deepEqual(DEAL_ROLES, { tps: "TPS · Teknis", ps: "PS · Komersial" });

assert.equal(PROJECT_LABELS.project_name, "Nama Project");
assert.equal(PROJECT_LABELS.deal_value, "Nilai Deal");
assert.equal(PROJECT_LABELS.target_close_month, "Target Close");
assert.equal(REPORT_LABELS.win_rate, "Win Rate");
assert.equal(REPORT_LABELS.close_won, "Close Won");
assert.equal(REPORT_LABELS.close_lost, "Close Lost");

const labels = new Map(
  [PIC_LABELS, PROJECT_LABELS, FUNNEL_STATUS_LABELS, REPORT_LABELS]
    .flatMap(Object.values)
    .map((label) => [label.toLowerCase(), label]),
);
const issues = [];
function scan(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = dir + "/" + entry.name;
    if (entry.isDirectory()) {
      scan(file);
      continue;
    }
    if (!/\.(tsx?|rs|css|html)$/.test(file) || /\.test\.tsx?$/.test(file))
      continue;
    const lines = readFileSync(file, "utf8").split(/\r?\n/);
    for (const [i, line] of lines.entries()) {
      if (/^\s*(?:\/\/|\/\*|\* |{\/\*)/.test(line)) continue;
      if (/\uFFFD|Ã¢â|â€[“”¦]|Â·/u.test(line))
        issues.push(`${file}:${i + 1} karakter rusak, periksa encoding UTF-8`);
      const csv =
        file === "shared/project-owners.ts" &&
        /^(tps: "TPS · Teknis"|ps: "PS · Komersial"),$/.test(line.trim());
      if (
        !csv &&
        /·|&(?:middot|#0*183|#x0*b7);|\\(?:u00b7|u\{b7\}|xb7)/i.test(line)
      )
        issues.push(file + ":" + (i + 1) + " pemisah titik tengah");
      // Only standalone labels. Instructions and sentences have different casing.
      if (!file.endsWith(".tsx")) continue;
      for (const match of line.matchAll(
        /\b(?:label|header|aria-label)="([^"]+)"|<(?:th|dt|Label|TableHead)>([^<>{}]+)</g,
      )) {
        const actual = match[1] ?? match[2];
        const expected = labels.get(actual.toLowerCase());
        if (expected && actual !== expected)
          issues.push(file + ":" + (i + 1) + " gunakan " + expected);
      }
    }
  }
}
for (const dir of ["src", "shared", "backend/src", "worker"]) scan(dir);
if (issues.length) {
  console.error(issues.join("\n"));
  process.exitCode = 1;
}
