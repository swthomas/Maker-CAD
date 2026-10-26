"""Maker CAD photoreal renderer (Blender 4.x, Cycles CPU).

  blender -b --factory-startup -P tools/blender/photoreal.py -- --glb scene.glb --spec job.json --out OUTDIR [--dry]

* scene.glb  - Maker CAD export (metres, Y up): one node per part, re-oriented so local X = long axis (grain),
               materials carry the appearance record in extras["maker"] (src/render/materials.ts).
* job.json   - JobSpec from src/render/job.ts (settings + resolved lighting / camera presets + material library).
* --dry      - build the scene, save OUTDIR/scene.blend and render a tiny 1-sample frame (tests).

Prints "MAKER <phase>" lines the job runner turns into progress; Cycles prints "Fra:… Sample n/m" itself.
"""
import bpy, json, math, os, sys, time
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default
GLB, SPEC, OUT, DRY = arg("--glb"), arg("--spec"), arg("--out"), "--dry" in argv
spec = json.load(open(SPEC))
S, LIGHT, CAMP = spec["settings"], spec["lighting"], spec["camera"]
APP = {a["id"]: a for a in spec["appearances"]}
os.makedirs(OUT, exist_ok=True)
T0 = time.time()
def say(*a):
    print("MAKER", *a, flush=True)

def lin(hexs):
    n = int(hexs.lstrip("#"), 16)
    def ch(v):
        c = v / 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (ch((n >> 16) & 255), ch((n >> 8) & 255), ch(n & 255), 1.0)

# ---------------------------------------------------------------- scene
say("setup")
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=GLB, merge_vertices=False, import_shading="FLAT")
scene = bpy.context.scene
objs = [o for o in scene.objects if o.type == "MESH"]
say("imported", len(objs), "objects")

def maker(idblock):
    v = idblock.get("maker")
    if v is None:
        return None
    return v.to_dict() if hasattr(v, "to_dict") else dict(v)

# ---------------------------------------------------------------- materials
class NB:
    """Tiny node-tree builder."""
    def __init__(self, mat):
        mat.use_nodes = True
        self.t = mat.node_tree
        self.t.nodes.clear()
        self.x = 0
    def n(self, kind, **props):
        node = self.t.nodes.new(kind)
        node.location = (self.x, 0); self.x += 160
        for k, v in props.items():
            if k.startswith("in_"):
                node.inputs[k[3:].replace("_", " ")].default_value = v
            else:
                setattr(node, k, v)
        return node
    def link(self, a, b):
        self.t.links.new(a, b)
    def math(self, op, a, b=None, clamp=False):
        m = self.n("ShaderNodeMath", operation=op, use_clamp=clamp)
        for i, v in enumerate([a, b]):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                m.inputs[i].default_value = v
            else:
                self.link(v, m.inputs[i])
        return m.outputs[0]
    def mix(self, fac, a, b):
        m = self.n("ShaderNodeMix", data_type="RGBA", blend_type="MIX")
        self.connect(m.inputs[0], fac); self.connect(m.inputs[6], a); self.connect(m.inputs[7], b)
        return m.outputs[2]
    def connect(self, sock, v):
        if isinstance(v, (int, float)):
            sock.default_value = v
        elif isinstance(v, tuple):
            sock.default_value = v
        else:
            self.link(v, sock)
    def maprange(self, v, a, b, c=0.0, d=1.0):
        m = self.n("ShaderNodeMapRange", clamp=True)
        self.connect(m.inputs[0], v); m.inputs[1].default_value = a; m.inputs[2].default_value = b; m.inputs[3].default_value = c; m.inputs[4].default_value = d
        return m.outputs[0]

def bevel_normal(nb, height=None, strength=0.0, dist_mm=0.5):
    """Rounded CAD edges (shader bevel) + optional bump on top."""
    nrm = None
    if S.get("bevelMm", 0) > 0:
        bv = nb.n("ShaderNodeBevel", samples=8)
        bv.inputs["Radius"].default_value = S["bevelMm"] / 1000.0
        nrm = bv.outputs[0]
    if height is not None and strength > 0:
        bp = nb.n("ShaderNodeBump")
        bp.inputs["Strength"].default_value = strength
        bp.inputs["Distance"].default_value = dist_mm / 1000.0
        nb.connect(bp.inputs["Height"], height)
        if nrm is not None:
            nb.link(nrm, bp.inputs["Normal"])
        nrm = bp.outputs[0]
    return nrm

def coords_mm(nb):
    """Object coordinates in mm in the export's grain frame: X = length, Y = width, Z = thickness.
    (The glTF importer turns local glTF (x, y, z) into Blender (x, -z, y), so swap back.)"""
    tc = nb.n("ShaderNodeTexCoord")
    sc = nb.n("ShaderNodeVectorMath", operation="SCALE")
    nb.link(tc.outputs["Object"], sc.inputs[0]); sc.inputs["Scale"].default_value = 1000.0
    s = nb.n("ShaderNodeSeparateXYZ"); nb.link(sc.outputs[0], s.inputs[0])
    c = nb.n("ShaderNodeCombineXYZ")
    nb.link(s.outputs[0], c.inputs[0]); nb.link(s.outputs[2], c.inputs[1]); nb.link(nb.math("MULTIPLY", s.outputs[1], -1.0), c.inputs[2])
    return tc, c.outputs[0]

def sep(nb, v):
    s = nb.n("ShaderNodeSeparateXYZ"); nb.link(v, s.inputs[0]); return s.outputs[0], s.outputs[1], s.outputs[2]

def noise(nb, vec, scale, detail=4, rough=0.55, dim="3D", w=None, distortion=0.0):
    t = nb.n("ShaderNodeTexNoise", noise_dimensions=dim)
    nb.connect(t.inputs["Vector"], vec); t.inputs["Scale"].default_value = scale
    t.inputs["Detail"].default_value = detail; t.inputs["Roughness"].default_value = rough; t.inputs["Distortion"].default_value = distortion
    if w is not None:
        t.inputs["W"].default_value = w
    return t

def stretch(nb, vec, sx, sy, sz):
    m = nb.n("ShaderNodeVectorMath", operation="MULTIPLY")
    nb.connect(m.inputs[0], vec); m.inputs[1].default_value = (sx, sy, sz)
    return m.outputs[0]

def principled(nb, base, rough, metal, a, normal=None, coat_normal=None):
    p = nb.n("ShaderNodeBsdfPrincipled")
    nb.connect(p.inputs["Base Color"], base); nb.connect(p.inputs["Roughness"], rough); p.inputs["Metallic"].default_value = metal
    if a.get("clearcoat"):
        p.inputs["Coat Weight"].default_value = a["clearcoat"]
        p.inputs["Coat Roughness"].default_value = a.get("clearcoatRoughness", 0.3)
    if a.get("sheen"):
        p.inputs["Sheen Weight"].default_value = a["sheen"]
        p.inputs["Sheen Tint"].default_value = lin(a.get("color2", a["color"]))
    if normal is not None:
        nb.link(normal, p.inputs["Normal"])
    if coat_normal is not None:
        nb.link(coat_normal, p.inputs["Coat Normal"])
    out = nb.n("ShaderNodeOutputMaterial")
    nb.link(p.outputs[0], out.inputs["Surface"])
    return p

def wood(mat, a):
    w = a["wood"]
    nb = NB(mat)
    tc, P = coords_mm(nb)
    # per-object random offset so neighbouring parts don't share one log
    oi = nb.n("ShaderNodeObjectInfo")
    rnd = nb.n("ShaderNodeCombineXYZ")
    nb.link(nb.math("MULTIPLY", oi.outputs["Random"], 1700.0), rnd.inputs[0])
    nb.link(nb.math("MULTIPLY", oi.outputs["Random"], 37.0), rnd.inputs[1])
    nb.link(nb.math("MULTIPLY", oi.outputs["Random"], 23.0), rnd.inputs[2])
    add = nb.n("ShaderNodeVectorMath", operation="ADD"); nb.link(P, add.inputs[0]); nb.link(rnd.outputs[0], add.inputs[1])
    P = add.outputs[0]
    x, y, z = sep(nb, P)
    # wavy grain: low-frequency noise stretched along the grain (X)
    wob = noise(nb, stretch(nb, P, 1 / 120.0, 1 / 18.0, 1 / 18.0), 1.0, detail=3)
    wv = nb.math("MULTIPLY", nb.math("SUBTRACT", wob.outputs["Fac"], 0.5), 6.0 * w["figure"] + 0.6)
    if w["quartersawn"]:
        # rings run straight across the wide face: ring coordinate = width (Y) with a slight tilt into the thickness
        r = nb.math("ADD", nb.math("ADD", y, nb.math("MULTIPLY", z, 0.18)), wv)
    else:
        # flat sawn: distance from a pith axis well below the board, tilted a little along X -> cathedrals
        dy = nb.math("SUBTRACT", y, nb.math("MULTIPLY", x, 0.035))
        dz = nb.math("ADD", z, nb.math("ADD", 160.0, nb.math("MULTIPLY", x, 0.02)))
        r = nb.math("ADD", nb.math("SQRT", nb.math("ADD", nb.math("MULTIPLY", dy, dy), nb.math("MULTIPLY", dz, dz))), wv)
    f = nb.math("FRACT", nb.math("DIVIDE", r, w["ringMm"]))
    # late wood: dark band in the last ~35 % of each ring, soft edge on the early side
    late = nb.maprange(f, 0.55, 0.95)
    late = nb.math("POWER", late, 1.6)
    # ring-to-ring variation
    ringvar = noise(nb, stretch(nb, P, 1 / 400.0, 1 / 6.0, 1 / 6.0), 1.0, detail=2)
    late = nb.math("MULTIPLY", late, nb.maprange(ringvar.outputs["Fac"], 0.3, 0.7, 0.55, 1.0))
    col = nb.mix(late, lin(w["light"]), lin(w["dark"]))
    if w.get("bands", 0) > 0:
        # growth bands: darker / lighter zones a few rings wide (as the view's textureSet), readable at distance
        bm = w.get("bandMm", 12.0)
        bn = noise(nb, stretch(nb, P, 1 / 200.0, 1 / bm, 1 / bm), 1.0, detail=2)
        g = nb.math("MULTIPLY", nb.math("SUBTRACT", bn.outputs["Fac"], 0.5), 2.0 * w["bands"])
        col = nb.mix(nb.math("MULTIPLY", nb.math("MAXIMUM", g, 0.0), 0.6), col, lin(w["dark"]))
        col = nb.mix(nb.math("MULTIPLY", nb.math("MAXIMUM", nb.math("MULTIPLY", g, -1.0), 0.0), 0.45), col, lin(w["light"]))
    # pores: fine streaks along the grain
    pores = noise(nb, stretch(nb, P, 1 / 14.0, 1 / 0.35, 1 / 0.35), 1.0, detail=2, rough=0.4)
    pm = nb.maprange(pores.outputs["Fac"], 0.58, 0.72)
    pm = nb.math("MULTIPLY", pm, w["pores"])
    col = nb.mix(nb.math("MULTIPLY", pm, 0.45), col, lin(w["dark"]))
    # broad colour variation board to board
    big = noise(nb, stretch(nb, P, 1 / 300.0, 1 / 60.0, 1 / 60.0), 1.0, detail=2)
    shade = nb.n("ShaderNodeHueSaturation")
    nb.link(col, shade.inputs["Color"]); nb.link(nb.maprange(big.outputs["Fac"], 0.3, 0.7, 0.86, 1.08), shade.inputs["Value"])
    col = shade.outputs[0]
    rough = nb.maprange(late, 0, 1, a["roughness"] - 0.04, a["roughness"] + 0.06)
    height = nb.math("ADD", nb.math("MULTIPLY", pm, -1.0), nb.math("MULTIPLY", late, -0.25))
    if w.get("fleckAmount", 0) > 0:
        # medullary ray fleck: flakes elongated along the grain, thin across the thickness, on the quartersawn face
        vor = nb.n("ShaderNodeTexVoronoi", feature="F1", distance="EUCLIDEAN")
        flu, flv = w.get("fleckMm", [26.0, 5.0])
        nb.link(stretch(nb, P, 1 / flu, 1 / flv, 1 / 1.4), vor.inputs["Vector"])
        vor.inputs["Scale"].default_value = 1.0; vor.inputs["Randomness"].default_value = 1.0
        dn = noise(nb, stretch(nb, P, 1 / 6.0, 1 / 1.5, 1 / 1.5), 1.0, detail=3)
        d = nb.math("ADD", vor.outputs["Distance"], nb.math("MULTIPLY", nb.math("SUBTRACT", dn.outputs["Fac"], 0.5), 0.35))
        flake = nb.maprange(d, 0.32, 0.18)  # 1 inside the flake core
        sel = nb.n("ShaderNodeSeparateColor"); nb.link(vor.outputs["Color"], sel.inputs[0])
        keep = nb.maprange(sel.outputs[0], 1.0 - w["fleckAmount"] * 0.6, 1.0 - w["fleckAmount"] * 0.6 + 0.05)
        fleck = nb.math("MULTIPLY", flake, keep)
        col = nb.mix(nb.math("MULTIPLY", fleck, w.get("fleckMix", 0.85)), col, lin(w["fleck"]))
        rough = nb.math("SUBTRACT", rough, nb.math("MULTIPLY", fleck, 0.12))
        height = nb.math("ADD", height, nb.math("MULTIPLY", fleck, 0.3))
    # end grain (local normal along X): darker, rougher, more porous
    gn = nb.n("ShaderNodeNewGeometry")
    vt = nb.n("ShaderNodeVectorTransform", vector_type="NORMAL", convert_from="WORLD", convert_to="OBJECT")
    nb.link(gn.outputs["Normal"], vt.inputs[0])
    nx, _, _ = sep(nb, vt.outputs[0])
    endg = nb.maprange(nb.math("ABSOLUTE", nx), 0.75, 0.95)
    col = nb.mix(nb.math("MULTIPLY", endg, 0.55), col, lin(w["dark"]))
    rough = nb.math("ADD", rough, nb.math("MULTIPLY", endg, 0.2))
    nrm = bevel_normal(nb, height, 0.18, 0.25)
    principled(nb, col, rough, 0.0, a, nrm, bevel_normal(nb) if S.get("bevelMm", 0) > 0 else None)

def leather(mat, a):
    nb = NB(mat)
    _, P = coords_mm(nb)
    vor = nb.n("ShaderNodeTexVoronoi", feature="SMOOTH_F1")
    nb.link(P, vor.inputs["Vector"]); vor.inputs["Scale"].default_value = 1.0 / a.get("bumpMm", 1.2)
    big = noise(nb, P, 1 / 60.0, detail=3)
    col = nb.mix(nb.maprange(big.outputs["Fac"], 0.35, 0.7, 0, 0.7), lin(a["color"]), lin(a.get("color2", a["color"])))
    col = nb.mix(nb.maprange(vor.outputs["Distance"], 0.0, 0.5, 0.25, 0.0), col, lin(a.get("color2", a["color"])))
    rough = nb.maprange(vor.outputs["Distance"], 0.0, 0.5, a["roughness"] + 0.08, a["roughness"] - 0.06)
    nrm = bevel_normal(nb, vor.outputs["Distance"], a.get("bump", 0.3), 0.4)
    principled(nb, col, rough, 0.0, a, nrm)

def fabric(mat, a):
    nb = NB(mat)
    tc = nb.n("ShaderNodeTexCoord")
    _, P = coords_mm(nb)
    uv = nb.n("ShaderNodeVectorMath", operation="SCALE"); nb.link(tc.outputs["UV"], uv.inputs[0]); uv.inputs["Scale"].default_value = 1000.0 / a.get("bumpMm", 0.9)
    u, v, _ = sep(nb, uv.outputs[0])
    wu = nb.math("SINE", nb.math("MULTIPLY", u, math.pi)); wvv = nb.math("SINE", nb.math("MULTIPLY", v, math.pi))
    weave = nb.math("ABSOLUTE", nb.math("MULTIPLY", wu, wvv))
    fuzz = noise(nb, P, 1 / 0.6, detail=6)
    h = nb.math("ADD", weave, nb.math("MULTIPLY", fuzz.outputs["Fac"], 0.6))
    col = nb.mix(nb.maprange(h, 0.2, 1.4), lin(a.get("color2", a["color"])), lin(a["color"]))
    nrm = bevel_normal(nb, h, a.get("bump", 0.25), 0.3)
    principled(nb, col, a["roughness"], 0.0, a, nrm)

def stone(mat, a):
    nb = NB(mat)
    _, P = coords_mm(nb)
    m1 = noise(nb, P, 1 / 90.0, detail=6, rough=0.6)
    m2 = noise(nb, stretch(nb, P, 1 / 140.0, 1 / 140.0, 1 / 8.0), 1.0, detail=4, distortion=0.6)  # cleavage layers
    fac = nb.math("ADD", nb.math("MULTIPLY", m1.outputs["Fac"], 0.6), nb.math("MULTIPLY", m2.outputs["Fac"], 0.5))
    col = nb.mix(nb.maprange(fac, 0.35, 0.75), lin(a.get("color2", a["color"])), lin(a["color"]))
    if a["id"] == "slate":
        # faint lighter gray-green streaks and tiny mica sparkle (lower roughness specks)
        st = noise(nb, stretch(nb, P, 1 / 200.0, 1 / 200.0, 1 / 2.0), 1.0, detail=2)
        col = nb.mix(nb.math("MULTIPLY", nb.maprange(st.outputs["Fac"], 0.6, 0.75), 0.35), col, (0.075, 0.09, 0.08, 1.0))
    v = a.get("vein")
    if v:
        # marble veins: distorted diagonal sine bands, thin where the band value is near 0, faded by a broad noise
        wv = nb.n("ShaderNodeTexWave", wave_type="BANDS", bands_direction="DIAGONAL", wave_profile="SIN")
        nb.connect(wv.inputs["Vector"], P)
        wv.inputs["Scale"].default_value = 1.0 / max(200.0, 1000.0 * max(a.get("tileM", [0.6, 0.6])))
        wv.inputs["Distortion"].default_value = 9.0 * v["warp"]; wv.inputs["Detail"].default_value = 4.0; wv.inputs["Detail Scale"].default_value = 1.6
        band = nb.maprange(wv.outputs["Fac"], min(0.2, v["widthMm"] / 260.0), 0.0)
        fade = nb.maprange(noise(nb, P, 1 / 400.0, detail=2).outputs["Fac"], 0.3, 0.6)
        col = nb.mix(nb.math("MULTIPLY", nb.math("MULTIPLY", band, fade), v["amount"]), col, lin(v["color"]))
    spark = noise(nb, P, 1 / 0.25, detail=1)
    rough = nb.maprange(spark.outputs["Fac"], 0.66, 0.74, a["roughness"], a["roughness"] - 0.25)
    nrm = bevel_normal(nb, fac, a.get("bump", 0.1), 0.6)
    principled(nb, col, rough, 0.0, a, nrm)

def metal(mat, a):
    nb = NB(mat)
    tc, P = coords_mm(nb)
    aniso = a.get("anisotropy", 0)
    if aniso:
        br = noise(nb, stretch(nb, P, 1 / 40.0, 1 / 0.05, 1 / 0.05), 1.0, detail=2)
        rough = nb.maprange(br.outputs["Fac"], 0.3, 0.7, a["roughness"] - 0.08, a["roughness"] + 0.08)
        h = br.outputs["Fac"]
    else:
        mt = noise(nb, P, 1 / 25.0, detail=5)
        # polished metals without a patina (copper): near-constant roughness, like the view (no roughness map there)
        dr = (0.07, 0.09) if a.get("color2") else (0.02, 0.02)
        rough = nb.maprange(mt.outputs["Fac"], 0.3, 0.7, a["roughness"] - dr[0], a["roughness"] + dr[1])
        h = noise(nb, P, 1 / a.get("bumpMm", 1.0), detail=3).outputs["Fac"]
    col = lin(a["color"])
    if a.get("color2"):
        mot = noise(nb, P, 1 / 35.0, detail=4)
        col = nb.mix(nb.maprange(mot.outputs["Fac"], 0.4, 0.75, 0.0, 0.6), lin(a["color"]), lin(a["color2"]))
    nrm = bevel_normal(nb, h, a.get("bump", 0.02 if aniso or not a.get("color2") else 0.05), 0.2)
    p = principled(nb, col, rough, a["metallic"], a, nrm)
    if aniso:
        p.inputs["Anisotropic"].default_value = aniso
        tg = nb.n("ShaderNodeTangent", direction_type="UV_MAP")
        tg.uv_map = mat.get("uvname", "UVMap")
        nb.link(tg.outputs[0], p.inputs["Tangent"])

def plain(mat, a):
    nb = NB(mat)
    principled(nb, lin(a["color"]), a["roughness"], a["metallic"], a, bevel_normal(nb))

BUILD = {"wood": wood, "leather": leather, "fabric": fabric, "stone": stone, "metal": metal, "plastic": plain}
for m in bpy.data.materials:
    mk = maker(m)
    if not mk:
        continue
    a = APP.get(mk.get("id"), mk)
    BUILD[a["kind"]](m, a)
say("materials", len(bpy.data.materials))

for o in objs:
    for p in o.data.polygons:
        p.use_smooth = True  # normals come from the export; flat facets only where the export says so
    if o.data.uv_layers:
        for m in o.data.materials:
            if m is not None:
                m["uvname"] = o.data.uv_layers[0].name

# ---------------------------------------------------------------- bounds (+ animation range)
anim = None
if S["mode"] == "animation":
    acts = [a for a in bpy.data.actions]
    if acts:
        fr = [a.frame_range for a in acts]
        anim = (int(min(r[0] for r in fr)), int(max(r[1] for r in fr)))

def world_box(ids=None):
    lo, hi = Vector((1e9,) * 3), Vector((-1e9,) * 3)
    deps = bpy.context.evaluated_depsgraph_get()
    found = False
    for o in objs:
        mk = maker(o) or {}
        if ids and mk.get("id") not in ids and mk.get("group") not in ids:
            continue
        found = True
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
    return (lo, hi) if found else None

frames = [scene.frame_current]
if anim:
    frames = range(anim[0], anim[1] + 1, max(1, (anim[1] - anim[0]) // 6))
lo, hi = Vector((1e9,) * 3), Vector((-1e9,) * 3)
for f in frames:
    scene.frame_set(f)
    b = world_box()
    lo = Vector(map(min, lo, b[0])); hi = Vector(map(max, hi, b[1]))
scene.frame_set(anim[0] if anim else 1)
focus_box = world_box(set(S.get("focusIds") or [])) if S.get("focusIds") else None
target_box = focus_box or (lo, hi)
center = (target_box[0] + target_box[1]) / 2
size = target_box[1] - target_box[0]
say("bounds", tuple(round(v, 3) for v in lo), tuple(round(v, 3) for v in hi))

# ---------------------------------------------------------------- camera
cam_data = bpy.data.cameras.new("Camera")
cam = bpy.data.objects.new("Camera", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
cam_data.sensor_width = 36.0
cam_data.clip_start = 0.01; cam_data.clip_end = 200
W, H = S["width"], S["height"]
def three_to_blender(v):
    return Vector((v[0] / 1000.0, -v[2] / 1000.0, v[1] / 1000.0))
def look(eye, tgt):
    d = (tgt - eye).normalized()
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    cam.location = eye

def fit_distance(lens, half_w, half_h, depth):
    hfov = 2 * math.atan(18.0 / lens)
    aspect = W / H
    vfov = 2 * math.atan(math.tan(hfov / 2) / aspect) if aspect >= 1 else hfov
    if aspect < 1:
        hfov = 2 * math.atan(math.tan(vfov / 2) * aspect)
    return max(half_w / math.tan(hfov / 2), half_h / math.tan(vfov / 2)) + depth

if S["camera"] == "current" and S.get("view"):
    v = S["view"]
    eye, tgt = three_to_blender(v["eye"]), three_to_blender(v["target"])
    cam_data.sensor_fit = "VERTICAL"; cam_data.sensor_height = 24.0
    cam_data.lens = 12.0 / math.tan(math.radians(v["fovDeg"]) / 2)
    look(eye, tgt)
    focus_point = tgt
else:
    az, el = math.radians(CAMP["azDeg"]), math.radians(CAMP["elDeg"])
    lens = CAMP["lensMm"]
    cam_data.lens = lens
    # front of the model faces -Y in Blender (three.js +Z); az rotates toward +X (the lever side)
    d = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))
    # size of the box seen from d: project the 8 corners on the camera plane
    right = d.cross(Vector((0, 0, 1))).normalized() if abs(d.z) < 0.999 else Vector((1, 0, 0))
    up = right.cross(d).normalized()
    hw = hh = dep = 0
    for i in range(8):
        c = Vector((target_box[i & 1][0], target_box[(i >> 1) & 1][1], target_box[(i >> 2) & 1][2])) - center
        hw = max(hw, abs(c.dot(right))); hh = max(hh, abs(c.dot(up))); dep = max(dep, c.dot(d))
    margin = 1.18 if not focus_box else 1.35
    dist = fit_distance(lens, hw * margin, hh * margin, dep)
    aim = center.copy()
    if not focus_box:
        aim.z = lo.z + (hi.z - lo.z) * 0.47
    look(aim + d * dist, aim)
    focus_point = center
bpy.context.view_layer.update()  # matrix_world of the camera is used below (backdrop / lights / turntable)
if S["fstop"] > 0:
    cam_data.dof.use_dof = True
    cam_data.dof.aperture_fstop = S["fstop"]
    cam_data.dof.focus_distance = (cam.location - focus_point).length

if S["mode"] == "turntable":
    pivot = bpy.data.objects.new("TurntablePivot", None)
    scene.collection.objects.link(pivot)
    pivot.location = Vector((center.x, center.y, 0))
    mw = cam.matrix_world.copy()
    cam.parent = pivot
    cam.matrix_world = mw
    pivot.rotation_euler = (0, 0, 0); pivot.keyframe_insert("rotation_euler", frame=1)
    pivot.rotation_euler = (0, 0, 2 * math.pi); pivot.keyframe_insert("rotation_euler", frame=S["frames"] + 1)
    for fc in pivot.animation_data.action.fcurves:
        for kp in fc.keyframe_points:
            kp.interpolation = "LINEAR"
    scene.frame_start, scene.frame_end = 1, S["frames"]
elif anim:
    scene.frame_start, scene.frame_end = anim
else:
    scene.frame_start = scene.frame_end = scene.frame_current
scene.render.fps = S["fps"]

# ---------------------------------------------------------------- world, ground, lights
world = bpy.data.worlds.new("World"); scene.world = world
world.use_nodes = True
wt = world.node_tree; wt.nodes.clear()
env = wt.nodes.new("ShaderNodeTexEnvironment")
env.image = bpy.data.images.load(os.path.join(spec["hdriDir"], LIGHT["hdri"]))
mp = wt.nodes.new("ShaderNodeMapping"); tcw = wt.nodes.new("ShaderNodeTexCoord")
mp.inputs["Rotation"].default_value = (0, 0, math.radians(LIGHT["rotationDeg"]))
wt.links.new(tcw.outputs["Generated"], mp.inputs["Vector"]); wt.links.new(mp.outputs[0], env.inputs["Vector"])
bg = wt.nodes.new("ShaderNodeBackground"); bg.inputs["Strength"].default_value = LIGHT["strength"]
wt.links.new(env.outputs[0], bg.inputs["Color"])
outw = wt.nodes.new("ShaderNodeOutputWorld")
ground = S.get("ground") or LIGHT["ground"]
if LIGHT["showHdri"]:
    wt.links.new(bg.outputs[0], outw.inputs["Surface"])
else:
    # light from the HDRI, but the camera sees a soft neutral studio tone
    lp = wt.nodes.new("ShaderNodeLightPath")
    cam_bg = wt.nodes.new("ShaderNodeBackground"); cam_bg.inputs["Color"].default_value = (0.62, 0.61, 0.6, 1); cam_bg.inputs["Strength"].default_value = 1.0
    mixs = wt.nodes.new("ShaderNodeMixShader")
    wt.links.new(lp.outputs["Is Camera Ray"], mixs.inputs[0]); wt.links.new(bg.outputs[0], mixs.inputs[1]); wt.links.new(cam_bg.outputs[0], mixs.inputs[2])
    wt.links.new(mixs.outputs[0], outw.inputs["Surface"])

floor_z = lo.z
span = max(hi.x - lo.x, hi.y - lo.y, hi.z - lo.z)
if ground == "backdrop":
    # seamless cyclorama: floor curving up into a back wall behind the model (relative to the camera)
    import bmesh
    me = bpy.data.meshes.new("Backdrop"); bm = bmesh.new()
    R, Wd, depth, height = span * 0.9, span * 12, span * 7, span * 6
    prof = []
    for i in range(0, 25):
        t = i / 24 * (math.pi / 2)
        prof.append((depth - R + math.sin(t) * R, R - math.cos(t) * R))
    prof = [(-depth, 0.0)] + prof + [(depth, height)]
    rows = []
    for (yy, zz) in prof:
        rows.append([bm.verts.new((xx, yy, zz)) for xx in (-Wd / 2, Wd / 2)])
    for a_, b_ in zip(rows, rows[1:]):
        bm.faces.new((a_[0], a_[1], b_[1], b_[0]))
    bm.to_mesh(me); bm.free()
    bd = bpy.data.objects.new("Backdrop", me); scene.collection.objects.link(bd)
    for p in me.polygons:
        p.use_smooth = True
    # orient the wall behind the model as seen from the camera
    cdir = (cam.matrix_world.translation - center); cdir.z = 0
    ang = math.atan2(cdir.x, cdir.y) if cdir.length > 1e-6 else 0
    bd.rotation_euler = (0, 0, -ang + math.pi)
    bd.location = (center.x, center.y, floor_z)
    if S["mode"] == "turntable":
        bd.parent = scene.objects.get("TurntablePivot"); bd.matrix_parent_inverse = bd.parent.matrix_world.inverted()
    bm_ = bpy.data.materials.new("Backdrop"); nb = NB(bm_)
    p = nb.n("ShaderNodeBsdfPrincipled"); p.inputs["Base Color"].default_value = (0.58, 0.57, 0.555, 1); p.inputs["Roughness"].default_value = 0.85
    o_ = nb.n("ShaderNodeOutputMaterial"); nb.link(p.outputs[0], o_.inputs["Surface"])
    me.materials.append(bm_)
elif ground == "shadow-catcher":
    bpy.ops.mesh.primitive_plane_add(size=span * 40, location=(center.x, center.y, floor_z))
    gp = bpy.context.active_object; gp.name = "ShadowCatcher"; gp.is_shadow_catcher = True

if LIGHT["key"]:
    def area(name, loc, power, size, color=(1, 0.97, 0.93)):
        ld = bpy.data.lights.new(name, "AREA"); ld.energy = power; ld.size = size; ld.color = color
        ld.shape = "RECTANGLE"; ld.size_y = size * 0.6
        lo_ = bpy.data.objects.new(name, ld); scene.collection.objects.link(lo_)
        lo_.location = loc
        d_ = (center - Vector(loc)).normalized(); lo_.rotation_euler = d_.to_track_quat("-Z", "Y").to_euler()
        if S["mode"] == "turntable":
            lo_.parent = scene.objects.get("TurntablePivot"); lo_.matrix_parent_inverse = lo_.parent.matrix_world.inverted()
    c = cam.matrix_world.translation
    side = (c - center).cross(Vector((0, 0, 1))).normalized()
    s_ = span
    area("Key", center + side * (-1.4 * s_) + (c - center).normalized() * 0.8 * s_ + Vector((0, 0, 1.1 * s_)), 45 * s_ * s_, 1.6 * s_)
    area("Fill", center + side * (1.8 * s_) + (c - center).normalized() * 1.2 * s_ + Vector((0, 0, 0.6 * s_)), 14 * s_ * s_, 2.0 * s_, (0.93, 0.96, 1.0))
    area("Rim", center - (c - center).normalized() * 1.6 * s_ + side * 0.6 * s_ + Vector((0, 0, 1.4 * s_)), 45 * s_ * s_, 0.9 * s_)

# ---------------------------------------------------------------- render settings
scene.render.engine = "CYCLES"
cy = scene.cycles
cy.device = "CPU"
cy.samples = 1 if DRY else S["samples"]
cy.use_adaptive_sampling = True
cy.adaptive_threshold = 0.02
cy.use_denoising = bool(S["denoise"]) and not DRY
if cy.use_denoising:
    cy.denoiser = "OPENIMAGEDENOISE"
    try:
        cy.denoising_input_passes = "RGB_ALBEDO_NORMAL"
        cy.denoising_prefilter = "ACCURATE"
    except Exception:
        pass
cy.max_bounces = 8; cy.diffuse_bounces = 3; cy.glossy_bounces = 4; cy.transmission_bounces = 4; cy.transparent_max_bounces = 4
cy.caustics_reflective = False; cy.caustics_refractive = False
cy.sample_clamp_indirect = 8.0
cy.use_light_tree = True
scene.render.threads_mode = "AUTO"
scene.render.resolution_x = 96 if DRY else W
scene.render.resolution_y = 60 if DRY else H
scene.render.resolution_percentage = 100
scene.render.film_transparent = False
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Punchy"
scene.view_settings.exposure = 0.35 if LIGHT["id"] == "studio" else 0.0
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGB"
scene.render.image_settings.color_depth = "8"
try:
    scene.cycles.texture_limit_render = "OFF"
except Exception:
    pass

if DRY:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "scene.blend"))
    scene.frame_end = scene.frame_start
say("render-start", scene.frame_start, scene.frame_end, "samples", cy.samples)
t_frames = []
if S["mode"] == "still" or DRY:
    scene.render.filepath = os.path.join(OUT, S["name"] + ".png")
    t1 = time.time(); bpy.ops.render.render(write_still=True); t_frames.append(time.time() - t1)
else:
    fdir = os.path.join(OUT, "frames"); os.makedirs(fdir, exist_ok=True)
    for f in range(scene.frame_start, scene.frame_end + 1):
        dst = os.path.join(fdir, "%04d.png" % f)
        if os.path.exists(dst) and os.path.getsize(dst) > 0:
            say("skip-existing", f)
            continue
        scene.frame_set(f)
        scene.render.filepath = dst
        t1 = time.time(); bpy.ops.render.render(write_still=True); t_frames.append(time.time() - t1)
        say("frame-done", f, "of", scene.frame_end - scene.frame_start + 1, "%.1fs" % t_frames[-1])
json.dump({"seconds": time.time() - T0, "frameSeconds": t_frames, "samples": cy.samples, "width": scene.render.resolution_x, "height": scene.render.resolution_y,
           "frames": scene.frame_end - scene.frame_start + 1, "blender": bpy.app.version_string, "threads": scene.render.threads}, open(os.path.join(OUT, "timing.json"), "w"))
say("done", "%.1fs" % (time.time() - T0))
