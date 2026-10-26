# Gauge r18g mutation run for the buried-in-shell rule: mutates src/importFormat/shape.ts one change at a time, runs
# scripts/test-inhole-guards.ts (it must fail), restores the file. Run from the repo root with a clean shape.ts: python3 scripts/mutation/inhole-guards.py
import subprocess,sys
F='src/importFormat/shape.ts'
orig=open(F).read()
muts=[
 ('depth check removed',"if (Math.abs(l[2]) > h.dimensions.depth / 2) return false;","/*m*/"),
 ('depth check >2x',"h.dimensions.depth / 2) return false; // depth","h.dimensions.depth * 2) return false; // depth"),
 ('hole check always true',"return centreInHole(a, h, l);\n}","return true;\n}"),
 ('circle hole: > for <',"Math.hypot(l[0] - hole.cx, l[1] - hole.cy) < hole.diameter / 2","Math.hypot(l[0] - hole.cx, l[1] - hole.cy) > hole.diameter / 2"),
 ('circle hole: radius = diameter',"< hole.diameter / 2","< hole.diameter"),
 ('poly hole: invert',"return h.profile.holes.some((hole) => {","return !h.profile.holes.some((hole) => {"),
 ('wall measure: min not max',"const wall = Math.max(lo[0]","const wall = Math.min(lo[0]"),
 ('wall measure: ignore z side',"Math.max(...oy) - hi[1]); // wall","0); // wall"),
 ('wall measure: ignore -x side',"Math.max(lo[0] - Math.min(...ox), ","Math.max(0, ") ,
 ('wall measure: ignore +x side',"Math.max(...ox) - hi[0], ","0, "),
 ('wall measure: ignore -y(z) side',"lo[1] - Math.min(...oy), ","0, "),
 ('cap: 6 -> 7',"SHELL_WALL_MAX_MM = 6","SHELL_WALL_MAX_MM = 7"),
 ('cap: 6 -> 5',"SHELL_WALL_MAX_MM = 6","SHELL_WALL_MAX_MM = 5"),
 ('cap: > -> >=',"if (wall > SHELL_WALL_MAX_MM) return false; // the cap","if (wall >= SHELL_WALL_MAX_MM) return false; // the cap"),
 ('cap removed',"if (wall > SHELL_WALL_MAX_MM) return false; // the cap","/*m*/"),
 ('tag: bodyOf rule removed',"if (x?.bodyOf === h.id) return true;","/*m*/"),
 ('tag: named-sleeve rule removed',"if (leg?.ext?.turnedEndSleeve === h.id) return true;","/*m*/"),
 ('tag: centre-in-hole fallback removed',"return centreInHole(a, h);","return false;"),
 ('tag: turnedEndOf falls through to inHole (equivalent)',"return centreInHole(a, h);\n  }","return centreInHole(a, h) || inHole(a, h);\n  }"),
 ('untagged fallback removed',"return inHole(a, h);","return false;"),
]
for name,a,b in muts:
    if a not in orig: print('NOMATCH',name); continue
    open(F,'w').write(orig.replace(a,b,1))
    r=subprocess.run(['npx','tsx','scripts/test-inhole-guards.ts'],capture_output=True,text=True)
    f=[l for l in r.stdout.split('\n') if l.startswith('FAIL')]
    print(('KILLED ' if r.returncode else 'SURVIVED'),name,len(f),'fail')
open(F,'w').write(orig)
