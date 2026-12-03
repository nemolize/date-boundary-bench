#!/bin/sh
# Runs inside the container: installs the runtimes, runs every probe and the benchmark, writes results to /out.
# Node is the version in .node-version (or the one argument); dayjs is pinned below; Python comes from the OS package.
set -eu
NODE_VERSION="${1:-$(cat /probe/.node-version)}"
DAYJS_VERSION=1.11.23
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq python3 tzdata curl xz-utils ca-certificates libatomic1 >/dev/null

case $(uname -m) in aarch64) a=arm64;; x86_64) a=x64;; *) echo "unsupported arch"; exit 1;; esac
base="https://nodejs.org/dist/v$NODE_VERSION"
f="node-v$NODE_VERSION-linux-$a.tar.xz"
cd /tmp
curl -fsSL "$base/$f" -o "$f"
curl -fsSL "$base/SHASUMS256.txt" | grep " $f\$" | sha256sum -c -
mkdir -p /opt/node && tar -xJf "$f" -C /opt/node --strip-components=1
export PATH=/opt/node/bin:$PATH

mkdir -p /opt/dayjs && cd /opt/dayjs
npm init -y >/dev/null
npm install --ignore-scripts --no-audit --no-fund --silent "dayjs@$DAYJS_VERSION"
export DAYJS_DIR=/opt/dayjs

cd /probe
mkdir -p /out
{
  . /etc/os-release; echo "os: $PRETTY_NAME ($(uname -m))"
  echo "system tzdata: $(dpkg-query -W -f='${Version}' tzdata)"
  node -p "'node: ' + process.version + ', Temporal: ' + typeof Temporal + ', V8 ' + process.versions.v8 + ', ICU ' + process.versions.icu + ', CLDR ' + process.versions.cldr + ', tz ' + process.versions.tz"
  echo "dayjs: $(node -p "require('/opt/dayjs/node_modules/dayjs/package.json').version") (published $(npm view "dayjs@$DAYJS_VERSION" time --json | node -p "JSON.parse(require('fs').readFileSync(0, 'utf8'))['$DAYJS_VERSION'].slice(0, 10)"))"
  echo "python: $(python3 --version)"
} > /out/versions.txt

node probe.mjs > /out/raw.jsonl
python3 expected.py cases.json > /out/expected.json
node summarize.mjs /out
node bench.mjs > /out/bench.jsonl
node summarize-bench.mjs /out | tee /out/bench-meta.txt
