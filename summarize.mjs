// Grades every tool's output against expected.json; writes results.json and tables.md (the article's tables).
// Usage: node summarize.mjs <dir holding raw.jsonl and expected.json; output goes there too>
import fs from "node:fs";
import path from "node:path";

const dir = path.resolve(process.argv[2] ?? "results");
const { groups } = JSON.parse(fs.readFileSync(new URL("./cases.json", import.meta.url), "utf8"));
const expected = JSON.parse(fs.readFileSync(path.join(dir, "expected.json"), "utf8"));
const raw = new Map();
for (const line of fs.readFileSync(path.join(dir, "raw.jsonl"), "utf8").split("\n").filter(Boolean)) {
  const r = JSON.parse(line);
  const key = `${r.tool}\t${r.id}`;
  if (raw.has(key)) throw new Error(`duplicate record ${key}`);
  raw.set(key, r);
}

// dayjs reports a rejected parse through isValid(); probe.mjs turns that into InvalidDate.
const REJECTIONS = new Set(["RangeError", "InvalidDate"]);
const value = (r) => (r.error ? "error" : String(r.out));
const show = (c, text, error) => {
  if (text === "error") return error === "InvalidDate" ? "無効(isValid() が false)" : error ? `エラー(${error})` : "エラー";
  return c.kind === "dst" ? text.replace(/(T\d\d:\d\d):00Z$/, "$1Z") : text;
};

const results = [];
const tables = [];
for (const g of groups) {
  const head = ["ケース", "期待値", ...g.tools.map(([, name]) => name)];
  const lines = [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`];
  for (const c of g.cases) {
    const e = expected[c.id];
    if (!e) throw new Error(`no expected value for ${c.id}`);
    const cells = [];
    for (const [tool] of g.tools) {
      const r = raw.get(`${tool}\t${c.id}`);
      if (!r && g.partial?.includes(tool)) { cells.push("–"); continue; }
      if (!r) throw new Error(`no output from ${tool} for ${c.id}`);
      const want = String(tool === "temporal-strict" ? e.strict : e.expected);
      const got = value(r);
      const ok = got === want && (got !== "error" || REJECTIONS.has(r.error));
      results.push({ id: c.id, tool, expected: want, got, error: r.error ?? null, ok });
      cells.push(`${ok ? "✅" : "❌"} \`${show(c, got, r.error)}\``);
    }
    lines.push(`| ${[c.label, `\`${show(c, String(e.expected))}\``, ...cells].join(" | ")} |`);
  }
  tables.push(`### ${g.title}\n\n${lines.join("\n")}\n`);
}

const tally = [["date", "Date"], ["temporal", "Temporal(既定)"], ["dayjs", "dayjs(夏時間は 1 月の時計)"], ["dayjs-jul", "dayjs(7 月の時計)"]];
const tallyLines = [`| 境目 | ${tally.map(([, name]) => name).join(" | ")} |`, `|${["", ...tally].map(() => "---").join("|")}|`];
for (const g of groups) {
  const ids = new Set(g.cases.map((c) => c.id));
  const cells = tally.map(([tool]) => {
    const mine = results.filter((r) => r.tool === tool && ids.has(r.id));
    return mine.length ? `${mine.filter((r) => r.ok).length} / ${mine.length}` : "–";
  });
  tallyLines.push(`| ${g.title} | ${cells.join(" | ")} |`);
}
tables.push(`### 期待値と一致したセル数\n\n${tallyLines.join("\n")}\n`);

fs.writeFileSync(path.join(dir, "results.json"), JSON.stringify(results, null, 1) + "\n");
fs.writeFileSync(path.join(dir, "tables.md"), tables.join("\n"));
const wrong = results.filter((r) => !r.ok);
console.log(`${results.length} cells, ${wrong.length} differ from the expected value`);
