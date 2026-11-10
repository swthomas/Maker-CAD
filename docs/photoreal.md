# Photoreal rendering (Blender / Cycles) and the realistic view (three.js)

## Install (box)
- Blender 4.5.14 LTS, the official tarball, unpacked to `/workspace/tools/blender-4.5.14-linux-x64/` (`findBlender()` picks the newest `blender-*` there, or `$BLENDER`).
- CC0 HDRIs from Poly Haven, 2k, in `/workspace/tools/hdri/`: studio_small_09, brown_photostudio_02, lebombo, small_empty_room_3, kiara_interior. 1k copies of studio_small_09 and kiara_interior are in `public/hdri/` for the realtime view.
- ffmpeg (`/usr/bin/ffmpeg`) encodes the videos to H.264.

## In the app
- **Export → Photoreal → Render…** opens a dialog with these settings:
  - output: still, turntable, or recline video (when the recliner is shown);
  - camera preset; lighting (studio / photo studio / living room / loft / empty room); ground (backdrop / shadow catcher / none);
  - quality: draft / standard / high / print; frames; DOF and f-stop; edge bevel; denoise.
- It exports the visible model as .glb with grain-oriented UVs and materials (`extras.maker`) and POSTs it to the dev server's `/__render` endpoint. Blender then runs in the background, one job at a time.
- The dock's "Photoreal render" section shows progress (frame, sample, ETA) and then the image or video. **Render queue** opens that section.
- **Inspect → Display → Shaded / Edges / Realistic** switches the view. Realistic mode uses PBR materials, an HDRI environment, VSM soft shadows, GTAO and ACES tone mapping. **Appearance…** sets one body's material (17 looks); the choice is saved in the project and can be undone.

## Default-view colour targets
The default (lite) view is measured against two targets: the design JSON's slot colour (`#RRGGBB`, docs/import-format.md) and the reference photo (Gauge's boxes, CIEDE2000).
- **Wood: the photo wins.** Seth's ruling (2026-11-02): "The photo wins on wood colour." When a wood look's JSON colour and the photo disagree, the render is matched to the photo. A change may move a wood look away from its JSON colour; it may not make any wood box measured against the photo worse.
- **Stone, metal, fabric and leather:** unchanged by wood work; a wood change must not move them. Copper patina is parked.

## CLI
`npx tsx tools/photoreal.mts still <camera> [samples] [W H] [lighting] [fstop]` · `recline [frames] [samples] [W H]` · `turntable …` · `glb` · `dry`.
This renders the paneled recliner 7-P and copies the result to `media-dev/photoreal/`. Jobs are kept in `media-dev/render-jobs/<id>/` (scene.glb, job.json, status.json, frames, timing.json), and every job is logged in `media-dev/render-jobs/render-log.jsonl`.
The dev server shows jobs that the CLI started while they run. A job whose process died is shown as "interrupted"; re-running it keeps the frames already finished.

## Files
src/render/{materials,renderScene,gltf,job,threeMaterials,realisticView,client}.ts · tools/blender/photoreal.py · scripts/lib/{renderJobs,renderServer}.ts · src/ui/{renderPanel,photorealUI}.ts · tests: scripts/test-photoreal.ts, scripts/ui-photoreal.mts.

## Machine and render times (8× Intel Xeon vCPU, 16 GB, CPU Cycles + OIDN)
See the table in docs/CHANGELOG.md (photoreal entry) and render-log.jsonl.
