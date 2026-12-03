// Runs every case through Date (+ Intl), Temporal and dayjs; prints one JSON line per tool and case.
// DAYJS_DIR = a directory holding node_modules/dayjs.
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(`${process.env.DAYJS_DIR}/`);
const dayjs = require("dayjs");
dayjs.extend(require("dayjs/plugin/utc"));
dayjs.extend(require("dayjs/plugin/timezone"));
dayjs.extend(require("dayjs/plugin/customParseFormat"));

const { groups } = JSON.parse(fs.readFileSync(new URL("./cases.json", import.meta.url), "utf8"));
const ERA_KANJI = { reiwa: "令和", heisei: "平成", showa: "昭和", taisho: "大正", meiji: "明治" };
const intlJapanese = new Intl.DateTimeFormat("ja-JP-u-ca-japanese", { era: "long", year: "numeric", month: "numeric", day: "numeric", timeZone: "UTC" });
const ints = (s, sep) => s.split(sep).map(Number);
const utc = (date) => { const [y, m, d] = ints(date, "-"); return new Date(Date.UTC(y, m - 1, d)); };
const isoDate = (d) => d.toISOString().slice(0, 10);
const pad = (n, w = 2) => String(n).padStart(w, "0");
class InvalidDate extends Error {}
// dayjs.tz guesses from the zone's offset at call time; fixing the clock makes repeated times reproducible.
const withClock = (ms, fn) => {
  const Real = Date;
  globalThis.Date = class extends Real {
    constructor(...args) { args.length ? super(...args) : super(ms); }
    static now() { return ms; }
  };
  try { return fn(); } finally { globalThis.Date = Real; }
};
const strictDay = (text) => {
  const x = dayjs.utc(text, "YYYY-MM-DD", true);
  if (!x.isValid()) throw new InvalidDate();
  return x.format("YYYY-MM-DD");
};

function run(tool, id, fn) {
  try {
    console.log(JSON.stringify({ tool, id, out: fn() }));
  } catch (e) {
    console.log(JSON.stringify({ tool, id, error: e.constructor.name }));
  }
}

const handlers = {
  era(c) {
    run("date", c.id, () => intlJapanese.format(utc(c.date)));
    run("temporal", c.id, () => {
      const t = Temporal.PlainDate.from(c.date).withCalendar("japanese");
      return `${ERA_KANJI[t.era] ?? t.era}${t.eraYear}/${t.month}/${t.day}`;
    });
    run("temporal-locale", c.id, () =>
      Temporal.PlainDate.from(c.date).withCalendar("japanese").toLocaleString("ja-JP-u-ca-japanese", { era: "long", year: "numeric", month: "numeric", day: "numeric" }));
  },
  dst(c) {
    const [datePart, timePart] = c.wall.split("T");
    const [y, mo, d] = ints(datePart, "-");
    const [h, mi] = ints(timePart, ":");
    run("date", c.id, () => {
      process.env.TZ = c.zone;
      return new Date(y, mo - 1, d, h, mi).toISOString().replace(".000Z", "Z");
    });
    for (const [tool, opts] of [["temporal", undefined], ["temporal-strict", { disambiguation: "reject" }]]) {
      run(tool, c.id, () => Temporal.PlainDateTime.from(c.wall).toZonedDateTime(c.zone, opts).toInstant().toString());
    }
    for (const [tool, clock] of [["dayjs", Date.UTC(2026, 0, 15)], ["dayjs-jul", Date.UTC(2026, 6, 15)]]) {
      run(tool, c.id, () => withClock(clock, () => dayjs.tz(c.wall.replace("T", " "), c.zone).toISOString().replace(".000Z", "Z")));
    }
  },
  month(c) {
    run("date", c.id, () => { const x = utc(c.date); x.setUTCMonth(x.getUTCMonth() + c.months); return isoDate(x); });
    run("temporal", c.id, () => Temporal.PlainDate.from(c.date).add({ months: c.months }).toString());
    run("temporal-strict", c.id, () => Temporal.PlainDate.from(c.date).add({ months: c.months }, { overflow: "reject" }).toString());
    run("dayjs", c.id, () => dayjs.utc(c.date).add(c.months, "month").format("YYYY-MM-DD"));
  },
  year(c) {
    run("date", c.id, () => { const x = utc(c.date); x.setUTCFullYear(x.getUTCFullYear() + c.years); return isoDate(x); });
    run("temporal", c.id, () => Temporal.PlainDate.from(c.date).add({ years: c.years }).toString());
    run("temporal-strict", c.id, () => Temporal.PlainDate.from(c.date).add({ years: c.years }, { overflow: "reject" }).toString());
    run("dayjs", c.id, () => dayjs.utc(c.date).add(c.years, "year").format("YYYY-MM-DD"));
  },
  construct(c) {
    run("date", c.id, () => isoDate(new Date(Date.UTC(c.year, c.month - 1, c.day))));
    run("temporal", c.id, () => Temporal.PlainDate.from({ year: c.year, month: c.month, day: c.day }).toString());
    run("temporal-strict", c.id, () => Temporal.PlainDate.from({ year: c.year, month: c.month, day: c.day }, { overflow: "reject" }).toString());
    run("dayjs", c.id, () => dayjs.utc(`${pad(c.year, 4)}-${pad(c.month)}-${pad(c.day)}`).format("YYYY-MM-DD"));
    run("dayjs-strict", c.id, () => strictDay(`${pad(c.year, 4)}-${pad(c.month)}-${pad(c.day)}`));
  },
  epoch(c) {
    run("date", c.id, () => new Date(c.ms).toISOString());
    run("temporal", c.id, () => Temporal.Instant.fromEpochMilliseconds(c.ms).toString({ fractionalSecondDigits: 3 }));
    run("dayjs", c.id, () => dayjs(c.ms).toISOString());
  },
  twodigit(c) {
    run("date", c.id, () => isoDate(new Date(Date.UTC(c.year, 0, 1))));
    run("temporal", c.id, () => Temporal.PlainDate.from({ year: c.year, month: 1, day: 1 }).toString());
    run("dayjs", c.id, () => dayjs.utc(`${pad(c.year, 4)}-01-01`).format("YYYY-MM-DD"));
  },
  daysto(c) {
    run("date", c.id, () => Math.round((Date.UTC(1970, 0, 1) - utc(c.date).getTime()) / 86400000));
    run("temporal", c.id, () => Temporal.PlainDate.from(c.date).until("1970-01-01", { largestUnit: "days" }).days);
    run("dayjs", c.id, () => dayjs.utc("1970-01-01").diff(dayjs.utc(c.date), "day"));
  },
  parsedate(c) {
    process.env.TZ = c.zone;
    run("date", c.id, () => { const d = new Date(c.input); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; });
    run("temporal", c.id, () => Temporal.PlainDate.from(c.input).toString());
    run("dayjs", c.id, () => dayjs(c.input).format("YYYY-MM-DD"));
    run("dayjs-strict", c.id, () => { const x = dayjs(c.input, "YYYY-MM-DD", true); if (!x.isValid()) throw new InvalidDate(); return x.format("YYYY-MM-DD"); });
  },
  parseiso(c) {
    run("date", c.id, () => { const d = new Date(c.input); return Number.isNaN(d.getTime()) ? "Invalid Date" : isoDate(d); });
    run("temporal", c.id, () => Temporal.PlainDate.from(c.input).toString());
    run("dayjs", c.id, () => { const x = dayjs.utc(c.input); return x.isValid() ? x.format("YYYY-MM-DD") : "Invalid Date"; });
    run("dayjs-strict", c.id, () => strictDay(c.input));
  },
  format(c) {
    const viaDate = (iso) => new Date(iso).toLocaleDateString(c.locale, { ...c.options, timeZone: "UTC" });
    run("date", c.id, () => viaDate(c.date));
    run("temporal", c.id, () => Temporal.PlainDate.from(c.date).toLocaleString(c.locale, c.options));
    run("temporal-zoned", c.id, () => Temporal.PlainDate.from(c.date).toZonedDateTime("UTC").toLocaleString(c.locale, c.options));
    run("temporal-formatter", c.id, () => new Intl.DateTimeFormat(c.locale, c.options).format(Temporal.PlainDate.from(c.date)));
    run("temporal-via-date", c.id, () => viaDate(Temporal.PlainDate.from(c.date).toString()));
  },
  mutate(c) {
    run("date", c.id, () => { const a = utc(c.date); const b = a; b.setUTCDate(b.getUTCDate() + 1); return isoDate(a); });
    run("temporal", c.id, () => { const a = Temporal.PlainDate.from(c.date); let b = a; b = b.add({ days: 1 }); return a.toString(); });
    run("dayjs", c.id, () => { const a = dayjs.utc(c.date); let b = a; b = b.add(1, "day"); return a.format("YYYY-MM-DD"); });
  },
};

for (const g of groups) for (const c of g.cases) handlers[c.kind](c);
