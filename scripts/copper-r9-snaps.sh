#!/usr/bin/env bash
# Real-tab snaps for Gauge r9 (finish fidelity): rb1 in brown patina (#7d4a2a, the source) and the same table in bright
# copper (#c97a40, gauge-r9/rb1-bright) at the same poses; the dresser's pulls (front ortho ×1.2, every pull whole; and 3/4 as Gauge's sheet); the Lounge legs;
# Gauge's blackened-steel rb1 (gauge-r9/qa-rb1-steel); Bench's one-piece ring band rb1 (gauge-r10/rb1-table-metal-throughout)
# at the same 7 poses. Usage: copper-r9-snaps.sh <prefix> [views…]
set -e
P=${1:-r9}; shift || true
T=/workspace/qa/r4/json/rb1-table.tcf.json; B=scripts/fixtures/design-json/gauge-r9/rb1-bright.tcf.json; K=scripts/fixtures/design-json/gauge-r9/qa-rb1-steel.tcf.json; R=scripts/fixtures/design-json/gauge-r10/rb1-table-metal-throughout.tcf.json
s() { npm run -s snap -- "$@" >/dev/null || { sleep 8; npm run -s snap -- "$@" >/dev/null; }; }
pose() { case $1 in 34front) echo "--view default";; 34back) echo "--view default --orbit 180,0";; 34left) echo "--view default --orbit 90,0";; 34right) echo "--view default --orbit -90,0";;
  front-ortho) echo "--view front --ortho";; side-ortho) echo "--view right --ortho";; back-ortho) echo "--view back --ortho";; esac; }
V=${*:-34front 34back 34left 34right front-ortho side-ortho back-ortho}
for v in $V; do s --import $T $(pose $v) --name $P-rb1-$v; s --import $B $(pose $v) --name $P-bright-$v; s --import $R $(pose $v) --name $P-mt-$v; done
s --import /workspace/qa/r4/json/rb1-dresser.tcf.json --view front --ortho --zoom 1.2 --name $P-dresser-pulls
s --import /workspace/qa/r4/json/rb1-dresser.tcf.json --view default --name $P-dresser-34
s --import /public/examples/lounge-metal-accent-0.tcf.json --view default --name $P-lounge-34
s --import /public/examples/lounge-metal-accent-0.tcf.json --view default --orbit 180,0 --name $P-lounge-34back
s --import $K --view default --name $P-steel-rb1-34
s --import $K --view front --ortho --name $P-steel-rb1-front-ortho
echo done
