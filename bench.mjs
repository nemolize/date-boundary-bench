// Times everyday date operations on Date, Temporal and dayjs; prints one JSON line per tool and operation.
// Every operation starts from an ISO string or an epoch value, so parsing is counted for all three tools.
// DAYJS_DIR = a directory holding node_modules/dayjs. Usage: node bench.mjs [iterations per run, default 100000]
import fs from "node:fs";
import os from "node:os";
import zlib from "node:zlib";
import { createRequire } from "node:module";

const require = createRequire(`${process.env.DAYJS_DIR}/`);
const dayjs = require("dayjs");
dayjs.extend(require("dayjs/plugin/utc"));
dayjs.extend(require("dayjs/plugin/timezone"));

const N = Number(process.argv[2] ?? 100000);
const REPS = 7;
const WARMUP = 20000;
const MIN_IDLE = 0.75;
const isos = Array.from({ length: 64 }, (_, i) => `2025-${String(i % 12 + 1).padStart(2, "0")}-${String(i % 28 + 1).padStart(2, "0")}`);
const epochs = Array.from({ length: 64 }, (_, i) => 1.7e12 + i * 86400000 * 3);
const bulk = Array.from({ length: 1000 }, (_, i) => isos[(i * 37) % 64]);
const tokyo = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo", dateStyle: "short", timeStyle: "medium" });
const jaDate = new Intl.DateTimeFormat("ja-JP", { timeZone: "UTC" });
const jaPlain = new Intl.DateTimeFormat("ja-JP");
const sortByKey = (a) => a.map((p) => [p.toString(), p]).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)).map(([, p]) => p);
let sink = 0;

const SORT_RUNS = 200;
const ops = [
  { id: "parse", label: "ISO 日付を読んで年を取る", date: (i) => new Date(isos[i & 63]).getUTCFullYear(), temporal: (i) => Temporal.PlainDate.from(isos[i & 63]).year, dayjs: (i) => dayjs(isos[i & 63]).year() },
  { id: "add-month", label: "1 か月足して `YYYY-MM-DD` にする", date: (i) => { const d = new Date(isos[i & 63]); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 10); }, temporal: (i) => Temporal.PlainDate.from(isos[i & 63]).add({ months: 1 }).toString(), dayjs: (i) => dayjs(isos[i & 63]).add(1, "month").format("YYYY-MM-DD") },
  { id: "diff-days", label: "2 つの日付の日数差", date: (i) => Math.round((new Date(isos[(i + 5) & 63]) - new Date(isos[i & 63])) / 86400000), temporal: (i) => Temporal.PlainDate.from(isos[i & 63]).until(isos[(i + 5) & 63], { largestUnit: "days" }).days, dayjs: (i) => dayjs(isos[(i + 5) & 63]).diff(dayjs(isos[i & 63]), "day") },
  { id: "end-of-month", label: "月末日を求める", date: (i) => { const d = new Date(isos[i & 63]); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10); }, temporal: (i) => { const p = Temporal.PlainDate.from(isos[i & 63]); return p.with({ day: p.daysInMonth }).toString(); }, dayjs: (i) => dayjs(isos[i & 63]).endOf("month").format("YYYY-MM-DD") },
  { id: "sort", label: "1000 件の日付を昇順に並べる(1 回あたり)", n: SORT_RUNS, check: false, setup: { date: () => bulk.map((s) => new Date(s)), temporal: () => bulk.map((s) => Temporal.PlainDate.from(s)), dayjs: () => bulk.map((s) => dayjs(s)) }, date: (i, a) => a.slice().sort((x, y) => x.getTime() - y.getTime()).length, temporal: (i, a) => a.slice().sort(Temporal.PlainDate.compare).length, dayjs: (i, a) => a.slice().sort((x, y) => x.valueOf() - y.valueOf()).length },
  { id: "wall-to-instant", label: "ニューヨークの現地時刻を UTC の時刻に直す", date: null, temporal: (i) => Temporal.PlainDateTime.from(`${isos[i & 63]}T12:00`).toZonedDateTime("America/New_York").epochMilliseconds, dayjs: (i) => dayjs.tz(`${isos[i & 63]} 12:00`, "America/New_York").valueOf() },
  { id: "instant-to-tokyo", label: "時刻を東京の現地時刻の文字列にする", norm: (v) => String(v).replace(" ", "T"), date: (i) => tokyo.format(epochs[i & 63]), temporal: (i) => Temporal.Instant.fromEpochMilliseconds(epochs[i & 63]).toZonedDateTimeISO("Asia/Tokyo").toPlainDateTime().toString(), dayjs: (i) => dayjs(epochs[i & 63]).tz("Asia/Tokyo").format("YYYY-MM-DDTHH:mm:ss") },
  { id: "format-ja", label: "`2025/1/31` の形に日本語ロケールで整形する", date: (i) => new Date(isos[i & 63]).toLocaleDateString("ja-JP", { timeZone: "UTC" }), temporal: (i) => Temporal.PlainDate.from(isos[i & 63]).toLocaleString("ja-JP"), dayjs: (i) => dayjs(isos[i & 63]).format("YYYY/M/D") },
  { id: "format-ja-reuse", label: "フォーマッターを 1 つ作って使い回す", variant: "format-ja", date: (i) => jaDate.format(new Date(isos[i & 63])), temporal: (i) => jaPlain.format(Temporal.PlainDate.from(isos[i & 63])) },
  { id: "sort-key", label: "先に `toString()` のキーを作ってから並べる", variant: "sort", n: SORT_RUNS, check: false, setup: { temporal: () => bulk.map((s) => Temporal.PlainDate.from(s)) }, temporal: (i, a) => sortByKey(a).length },
  { id: "json-roundtrip", label: "時刻を ISO 文字列にして読み戻す", date: (i) => new Date(new Date(epochs[i & 63]).toISOString()).getTime(), temporal: (i) => Temporal.Instant.from(Temporal.Instant.fromEpochMilliseconds(epochs[i & 63]).toString()).epochMilliseconds, dayjs: (i) => dayjs(dayjs(epochs[i & 63]).toISOString()).valueOf() },
  { id: "now", label: "現在時刻を取る", check: false, date: () => Date.now(), temporal: () => Temporal.Now.instant().epochMilliseconds, dayjs: () => dayjs().valueOf() },
];

const touch = (v) => (typeof v === "string" ? v.length : v) | 0;
for (const op of ops) {
  if (op.check === false) continue;
  const norm = op.norm ?? String;
  for (const i of [0, 1, 7, 33, 63]) {
    const seen = ["date", "temporal", "dayjs"].filter((t) => op[t]).map((t) => [t, norm(op[t](i))]);
    if (new Set(seen.map(([, v]) => v)).size > 1) throw new Error(`${op.id}: the tools return different outputs at ${i}: ${JSON.stringify(seen)}`);
  }
}

const plain = bulk.map((s) => Temporal.PlainDate.from(s));
if (String(sortByKey(plain)) !== String(plain.slice().sort(Temporal.PlainDate.compare))) throw new Error("sort-key: order differs from PlainDate.compare");
if (jaPlain.format(plain[0]) !== plain[0].toLocaleString("ja-JP")) throw new Error("format-ja-reuse: output differs from toLocaleString");

const cpuTimes = () => os.cpus().reduce((a, c) => ({ idle: a.idle + c.times.idle, all: a.all + Object.values(c.times).reduce((x, y) => x + y, 0) }), { idle: 0, all: 0 });
async function idleShare() {
  const a = cpuTimes();
  await new Promise((r) => setTimeout(r, 1000));
  const b = cpuTimes();
  return (b.idle - a.idle) / (b.all - a.all);
}
async function waitQuiet() {
  for (let k = 0; k < 120; k++) {
    const idle = await idleShare();
    if (idle >= MIN_IDLE) return idle;
  }
  throw new Error(`the machine never reached ${MIN_IDLE} idle in 120 s; close other apps and rerun`);
}
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
const out = (rec) => console.log(JSON.stringify(rec));

const size = (rel) => { const buf = fs.readFileSync(require.resolve(rel)); return { bytes: buf.length, gzipBytes: zlib.gzipSync(buf).length }; };
out({ kind: "meta", node: process.version, iterations: N, reps: REPS, warmup: WARMUP, minIdle: MIN_IDLE, dayjsFiles: { "dayjs.min.js": size("dayjs/dayjs.min.js"), "plugin/utc.js": size("dayjs/plugin/utc.js"), "plugin/timezone.js": size("dayjs/plugin/timezone.js") } });

for (const op of ops) {
  const n = op.n ?? N;
  for (const tool of ["date", "temporal", "dayjs"]) {
    if (!op[tool]) { if (!op.variant) out({ kind: "bench", op: op.id, tool, skipped: "no API" }); continue; }
    const arg = op.setup?.[tool]();
    for (let i = 0; i < Math.min(WARMUP, n); i++) sink += touch(op[tool](i, arg));
    const runs = [];
    const idles = [];
    for (let r = 0; r < REPS; r++) {
      idles.push(Number((await waitQuiet()).toFixed(3)));
      const t = process.hrtime.bigint();
      for (let i = 0; i < n; i++) sink += touch(op[tool](i, arg));
      runs.push(Number(process.hrtime.bigint() - t) / n);
    }
    out({ kind: "bench", op: op.id, tool, nsPerOp: Math.round(median(runs)), minNs: Math.round(Math.min(...runs)), maxNs: Math.round(Math.max(...runs)), minIdleBefore: Math.min(...idles) });
  }
}
if (sink === Infinity) console.error(sink);
