"""Derives each case's expected value without the three tools under test.

Era: statutory start dates. Zones: PEP 495 over the system tz database
(a missing wall-clock time takes the offset before the transition, a repeated one its first occurrence).
Dates: the proleptic Gregorian calendar (ISO 8601) via calendar / datetime.
Input handling: a date-only string means that calendar date; an impossible or malformed date is an error.
Formatting: the CLDR long date pattern of each locale, written out here.
"""
import calendar
import json
import sys
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

ERA_STARTS = [
    (date(2019, 5, 1), "令和"),
    (date(1989, 1, 8), "平成"),
    (date(1926, 12, 25), "昭和"),
    (date(1912, 7, 30), "大正"),
    (date(1868, 10, 23), "明治"),
]
KEIO_4_START = date(1868, 1, 25)


def era(d):
    for start, name in ERA_STARTS:
        if d >= start:
            return f"{name}{d.year - start.year + 1}/{d.month}/{d.day}"
    assert d >= KEIO_4_START
    return f"慶応4/{d.month}/{d.day}"


def add_months(d, n):
    total = d.year * 12 + d.month - 1 + n
    y, m = divmod(total, 12)
    m += 1
    return date(y, m, min(d.day, calendar.monthrange(y, m)[1]))


def instant(naive, zone, fold):
    return naive.replace(tzinfo=ZoneInfo(zone), fold=fold).astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


LONG_DATE = {"ja-JP": "{y}年{m}月{d}日", "zh-CN": "{y}年{m}月{d}日", "en-US": "{month} {d}, {y}"}


def expected(c):
    k = c["kind"]
    if k == "era":
        return era(date.fromisoformat(c["date"])), None
    if k == "dst":
        naive = datetime.fromisoformat(c["wall"])
        first, second = instant(naive, c["zone"], 0), instant(naive, c["zone"], 1)
        return first, "error" if first != second else first
    if k in ("month", "year"):
        start = date.fromisoformat(c["date"])
        result = add_months(start, c["months"] if k == "month" else 12 * c["years"])
        return result.isoformat(), "error" if result.day != start.day else result.isoformat()
    if k == "construct":
        try:
            return date(c["year"], c["month"], c["day"]).isoformat(), None
        except ValueError:
            return "error", None
    if k == "epoch":
        return (datetime(1970, 1, 1) + timedelta(milliseconds=c["ms"])).isoformat(timespec="milliseconds") + "Z", None
    if k == "twodigit":
        return date(c["year"], 1, 1).isoformat(), None
    if k == "parsedate":
        return date.fromisoformat(c["input"]).isoformat(), None
    if k == "parseiso":
        try:
            return date.fromisoformat(c["input"]).isoformat(), None
        except ValueError:
            return "error", None
    if k == "format":
        d = date.fromisoformat(c["date"])
        return LONG_DATE[c["locale"]].format(y=d.year, m=d.month, d=d.day, month=calendar.month_name[d.month]), None
    if k == "mutate":
        return date.fromisoformat(c["date"]).isoformat(), None
    if k == "daysto":
        return (date(1970, 1, 1) - date.fromisoformat(c["date"])).days, None
    raise SystemExit(f"unknown kind {k}")


cases = json.load(open(sys.argv[1]))["groups"]
out = {}
for g in cases:
    for c in g["cases"]:
        value, strict = expected(c)
        out[c["id"]] = {"expected": value, "strict": strict if strict is not None else value}
json.dump(out, sys.stdout, ensure_ascii=False, indent=1)
print()
