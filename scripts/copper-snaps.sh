#!/usr/bin/env bash
# Real-tab snaps for the copper criterion (scripts/copper-sample.mts): rb1 at 3/4 front, 3/4 back, the shaded side
# (left, away from the key), right side, front ortho, back ortho, plus the regression pieces. Usage: copper-snaps.sh <prefix>
set -e
P=${1:-cu}; T=/workspace/qa/r4/json/rb1-table.tcf.json
s() { npm run -s snap -- "$@" >/dev/null || { sleep 8; npm run -s snap -- "$@" >/dev/null; }; }
s --import $T --view default --name $P-rb1-34front
s --import $T --view default --orbit 180,0 --name $P-rb1-34back
s --import $T --view default --orbit 90,0 --name $P-rb1-34left
s --import $T --view default --orbit -90,0 --name $P-rb1-34right
s --import $T --view front --ortho --name $P-rb1-front-ortho
s --import $T --view right --ortho --name $P-rb1-side-ortho
s --import $T --view back --ortho --name $P-rb1-back-ortho
s --import /workspace/qa/r4/json/rb1-dresser.tcf.json --view default --name $P-dresser-34
s --import /public/examples/lounge-metal-accent-0.tcf.json --view default --name $P-lounge-34
echo done
