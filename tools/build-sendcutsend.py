"""Build media/sendcutsend/: SCS-ready DXFs (reaming pilots for precision bores), manifest.csv, README.md, and a zip.
Input: media/fab/recliner/metal/*.dxf + manifest.csv from `npm run export:fab`."""
import csv, os, re, shutil, zipfile
ROOT = '/workspace/maker-cad/media'
SRC = f'{ROOT}/fab/recliner'; OUT = f'{ROOT}/sendcutsend'; PILOT = 0.4
KEEP = {7.0, 8.3, 9.0, 21.0, 32.5, 36.5}  # clearance / weld-socket holes stay nominal
SCS = {  # model material/thickness -> SendCutSend stock
    ('steel-A36', 6.35): ('A36/A1018 HRP&O steel', '.250" (6.35 mm)'),
    ('steel-A36', 7.95): ('A36/A1018 HRP&O steel', '.313" (7.95 mm)'),
}
WELD = {'crank', 'spring-arm', 'spring-anchor-base-plate', 'spring-anchor-cheek', 'side-plate-right', 'back-pivot-plate', 'ratchet-sector', 'recline-lever'}
if os.path.isdir(OUT): shutil.rmtree(OUT)
os.makedirs(f'{OUT}/dxf')
rows = [r for r in csv.DictReader(open(f'{SRC}/manifest.csv')) if r['process'] == 'laser']
man = []
for r in rows:
    dxf = next(f for f in r['files'].split() if f.endswith('.dxf'))
    stem = os.path.basename(dxf).split('_')[0]
    t = float(r['thickness_mm']); assert r['material'] == 'steel-A36', r
    k = next((k for k in (6.35, 7.95) if abs(t - k) < 0.1), None); assert k, f"non-stock plate {r['part'] if 'part' in r else r}: {t} mm"
    mat, th = SCS[('steel-A36', k)]
    lines = open(f'{SRC}/{dxf}').read().split('\n')
    pilots, kept = [], []
    i = 0
    while i < len(lines):
        if lines[i].strip() == 'CIRCLE':
            j = i + 1
            while lines[j].strip() != '40': j += 2
            d = round(2 * float(lines[j + 1]), 2)
            if d in KEEP: kept.append(d)
            else: lines[j + 1] = f'{(d - PILOT) / 2:.4f}'; pilots.append(d)
            i = j + 2; continue
        i += 1
    name = f'{stem}__A36-HRPO-{th.split()[0].strip(chr(34))}in__qty{r["qty"]}.dxf'
    open(f'{OUT}/dxf/{name}', 'w').write('\n'.join(lines))
    post = []
    if pilots: post.append('ream ' + ', '.join(f'Ø{d:g} H7' for d in sorted(set(pilots))) + f' (cut Ø{PILOT} mm under)')
    if stem == 'back-bracket': post.append('countersink 3 × Ø9 90° by hand on the OUTER face (SCS does not countersink steel)')
    if stem == 'pawl': post.append('case-harden tip (Kasenit/carburise) after reaming; crown tip R50')
    if stem in ('ratchet-sector', 'recline-lever'): post.append('file 6 mm keyway to fit the key')
    if stem in WELD: post.append('weld per drawing, then finish')
    man.append({'file': f'dxf/{name}', 'part': r['part'], 'qty': r['qty'], 'scs_material': mat, 'scs_thickness': th,
                'model_thickness_mm': r['thickness_mm'], 'bbox_mm': r['bbox_mm'], 'scs_services': 'Laser cut + Tumbling (deburr)',
                'finish': 'none from SCS (raw tumbled HRP&O); after reaming/welding: degrease + satin-black enamel or cold blue; keep reamed bores and bushing seats bare + oiled',
                'tap': 'none', 'countersink': 'by hand (see post-ops)' if stem == 'back-bracket' else 'none', 'bend': 'none',
                'post_ops': '; '.join(post) or '—', 'holes_kept_nominal': ' '.join(f'Ø{d:g}' for d in kept) or '—'})
with open(f'{OUT}/manifest.csv', 'w', newline='') as f:
    w = csv.DictWriter(f, fieldnames=list(man[0].keys())); w.writeheader(); w.writerows(man)
pcs = sum(int(m['qty']) for m in man)
open(f'{OUT}/README.md', 'w').write(f"""# Mission recliner rev 7 — SendCutSend package

{len(man)} part kinds, {pcs} pieces. Units: mm (DXF $INSUNITS = 4), 1:1, one part per file, closed outlines, all holes as CIRCLE entities.

* Material: A36/A1018 HRP&O steel. links and plates -> order **.250\"**; ratchet sector and pawl -> **.313\"**.
* Services: laser cut + tumbling only. No tapping, bending or countersinking ordered (SCS countersinks aluminium/plastics only).
* Precision bores (bushing / sleeve / press-fit / shoulder-bolt seats) are drawn **{PILOT} mm under** nominal as reaming pilots — laser tolerance is ±.005\" (±0.13 mm), which cannot hold H7. Ream after delivery (see manifest post_ops). Clearance holes (Ø7, Ø8.3, Ø9), the Ø21 clearance, the Ø32.5 weld socket and the Ø36.5 housing seat are nominal.
* Before ordering: in the SCS uploader confirm each part's Min Hole / Min Bridge / Min Hole-to-Edge for the chosen thickness (smallest hole here is Ø7.6 pilot; thinnest web ≥ 6.25 mm).
* Rev 7: the model itself is laid out at .250\" / .313\" stock with 3 mm thrust gaps — no washer change needed.
* No prices are quoted here — get the instant quote in the SCS uploader.
""")
z = f'{ROOT}/recliner-sendcutsend.zip'
with zipfile.ZipFile(z, 'w', zipfile.ZIP_DEFLATED) as zf:
    for base, _, files in os.walk(OUT):
        for fn in files: p = os.path.join(base, fn); zf.write(p, os.path.relpath(p, OUT))
print(z, len(man), 'kinds', pcs, 'pcs')
