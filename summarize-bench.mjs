// Turns bench.jsonl into the article's performance table (bench-tables.md).
// Usage: node summarize-bench.mjs <dir holding bench.jsonl; output goes there too>
import fs from "node:fs";
import path from "node:path";

const dir = path.resolve(process.argv[2] ?? "results");
const recs = fs.readFileSync(path.join(dir, "bench.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const meta = recs.find((r) => r.kind === "meta");
const labels = Object.fromEntries(
  [...fs.readFileSync(new URL("./bench.mjs", import.meta.url), "utf8").matchAll(/id: "([\w-]+)", label: "([^"]+)"/g)].map((m) => [m[1], m[2]]),
);
const fmt = (ns) => (ns >= 1000 ? `${(ns / 1000).toFixed(ns >= 10000 ? 0 : 1)} µs` : `${ns} ns`);
const bench = recs.filter((r) => r.kind === "bench");
const variants = Object.fromEntries(
  [...fs.readFileSync(new URL("./bench.mjs", import.meta.url), "utf8").matchAll(/id: "([\w-]+)", label: "[^"]+", variant: "([\w-]+)"/g)].map((m) => [m[1], m[2]]),
);
const ids = [...new Set(bench.map((r) => r.op))].filter((id) => !variants[id]);
const cell = (id, tool) => {
  const r = bench.find((x) => x.op === id && x.tool === tool);
  if (!r || r.skipped) return "–";
  return fmt(r.nsPerOp);
};
const rows = ids.map((id) => `| ${labels[id] ?? id} | ${cell(id, "date")} | ${cell(id, "temporal")} | ${cell(id, "dayjs")} |`);
const heads = { "format-ja": ["日本語ロケールで整形", "呼ぶたびにフォーマッターを作る"], sort: ["1000 件を並べ替え", "`getTime()` / `PlainDate.compare` で比べる"] };
const fastRows = Object.entries(variants).flatMap(([id, base]) => {
  const [what, plainWay] = heads[base];
  return [
    `| ${what} | ${plainWay} | ${cell(base, "date")} | ${cell(base, "temporal")} |`,
    `| ${what} | ${labels[id]} | ${cell(id, "date")} | ${cell(id, "temporal")} |`,
  ];
});
const fastTable = ["| 操作 | 書き方 | Date | Temporal |", "|---|---|---|---|", ...fastRows].join("\n");
const table = ["| 操作 | Date | Temporal | dayjs |", "|---|---|---|---|", ...rows].join("\n");
const idles = bench.map((r) => r.minIdleBefore).filter((v) => v !== undefined);
const files = Object.entries(meta.dayjsFiles).map(([name, f]) => `${name} ${f.bytes} B(gzip 後 ${f.gzipBytes} B)`).join("、");
fs.writeFileSync(path.join(dir, "bench-tables.md"), `### 1 回あたりの時間(中央値)\n\n${table}\n\n### 遅い操作の書き換え\n\n${fastTable}\n`);
console.log(`node ${meta.node}; ${meta.reps} runs x ${meta.iterations} iterations; idle share before each run: min ${Math.min(...idles)}; dayjs files: ${files}`);
