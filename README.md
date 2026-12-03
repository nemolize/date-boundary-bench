# date-boundary-bench

JavaScript `Date`, `Temporal` and [dayjs](https://github.com/iamkun/dayjs) run through the same date-boundary cases: Japanese era changes, DST transitions, month-end and leap-day arithmetic, input parsing and long-format output. A second script times everyday operations on the three.

## Run

Needs Docker and network access (apt, nodejs.org, the npm registry).

```sh
mkdir -p results
docker run --rm -v "$PWD":/probe:ro -v "$PWD/results":/out ubuntu:26.04 sh /probe/run.sh
```

Node is the version in `.node-version` (`run.sh <version>` overrides it); dayjs is pinned in `run.sh`. Rerunning overwrites `results/`.

## Files

| File | Role |
|---|---|
| `cases.json` | the input cases |
| `probe.mjs` | runs each case through each tool |
| `expected.py` | derives the expected values without the three tools |
| `summarize.mjs` | grades the outputs and writes the tables |
| `bench.mjs`, `summarize-bench.mjs` | time the operations and write their tables; operations marked `variant` are faster rewrites of a slow one |
| `results/` | one recorded run: versions, raw outputs, graded cells, tables |

## Grading

- Expected values: era = statutory start dates (Meiji = `1868-10-23`); time zones = RFC 5545 rule (a missing local time takes the offset before the gap, a repeated one its first occurrence) computed through Python `zoneinfo`; dates = proleptic Gregorian calendar, and an addition past month end stops at the last day (a convention, not a standard); a date-only string = that calendar date; an impossible or malformed date = an error; long date format = the locale's CLDR pattern, written out in `expected.py`.
- `temporal-strict` cells use `overflow: "reject"` / `disambiguation: "reject"`. `dayjs-strict` cells use `customParseFormat` strict mode, where an invalid result counts as the error.
- `dayjs.tz` resolves a repeated wall time from the zone's offset at the moment of the call, so the dayjs DST cases run under a faked clock (2026-01-15 and 2026-07-15).
- The recorded run used Docker on an arm64 Mac. Timings vary by machine and run. The probe and grading files in `results/` were regenerated once after the timing run, with the same Node, tzdata and Python versions, to add a column to the format cases.
