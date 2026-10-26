#!/usr/bin/env bash
# Real-tab views for the metal regressions: the cherry-copper dresser's pulls (front, ×2.2), the Lounge copper legs
# (default 3/4 and the back 3/4), the small table's blackened-steel glides (default 3/4 and front). Usage: <prefix>
set -e
P=${1:-cu}
s() { npm run -s snap -- "$@" >/dev/null || { sleep 8; npm run -s snap -- "$@" >/dev/null; }; }
s --import /workspace/qa/r4/json/rb1-dresser.tcf.json --view front --ortho --zoom 2.2 --name $P-dresser-pulls
s --import /workspace/qa/r4/json/rb1-dresser.tcf.json --view default --zoom 1.8 --name $P-dresser-34z
s --import /public/examples/lounge-metal-accent-0.tcf.json --view default --name $P-lounge-34
s --import /public/examples/lounge-metal-accent-0.tcf.json --view default --orbit 180,0 --name $P-lounge-34back
s --import docs/examples/small-table.json --view default --name $P-steel-34
s --import docs/examples/small-table.json --view front --ortho --zoom 2.5 --name $P-steel-front
# blackened steel on the rb1 geometry (its copper slot swapped for the small table's blackened steel: /tmp/rb1-steel.tcf.json)
[ -f /tmp/rb1-steel.tcf.json ] && s --import /tmp/rb1-steel.tcf.json --view default --name $P-steel-rb1-34 && s --import /tmp/rb1-steel.tcf.json --view front --ortho --name $P-steel-rb1-front-ortho
echo done
