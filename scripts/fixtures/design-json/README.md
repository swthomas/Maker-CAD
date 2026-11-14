# Design JSON fixtures

Test and audit inputs (`npm test`, `scripts/dim-audit.mts`). Most are byte copies of Bench / Gauge files; the folder
says which round they came from (`gauge-r18/`, `bench-r5/`, …).

## Naming rule (2026-10-19, Gauge r18b): no real session ids

A file from a real customer session is copied to a **`qa-<name>`** id before it is added here:

- the file name is `qa-<name>.tcf.json` (e.g. `gauge-r18/qa-rb1-table.tcf.json`, `qa-rb1-table.brief.tcf.json`), never
  the session UUID or its 8-hex prefix;
- inside our copy, every occurrence of the session UUID (`source.sessionId`, `source.url`, the `tcf-<uuid>-…` design id)
  is replaced by the same `qa-<name>`. The source under `/workspace/exports` or `/workspace/qa` is left as it is;
- the commit message and CHANGELOG name the qa id, not the session.

Renamed on 2026-10-19 (git history before those commits still has the old names and ids; not rewritten). The old
names are not listed here: they were session ids.

| now | what it is |
|---|---|
| `gauge-r18/qa-rb1-table.tcf.json`, `qa-rb1-table.brief.tcf.json` | Bench's rb1 re-export with the shop copper bar (Gauge r18) |
| `gauge-r18/qa-bed.tcf.json` | Bench's r17 bed (the far-plane repro) |
| `gauge-r5/qa-bed-walnut.tcf.json` | the Gauge r5 walnut bed |
| `../../../docs/samples/qa-sofa-v1.json`, `qa-sofa-v1.live-2026-10-11-table.json` | the import sample and its live table |
| `bench-1.0/qa-{walnut-dining-table,hickory-bed,oak-sofa,walnut-bench,walnut-chair,lounge-chair}.json` | Bench 1.0 session exports (r18c) |
| `gauge-r11/qa-sofa-crest-arch.tcf.json` | the sofa's arched crest rail (Gauge r4 copy) (r18c) |
| `bench-r5/qa-rb1-r5.tcf.json` | Bench r5's rb1 table (r18c) |
| `gauge-r22/qa-rb1-r20c.tcf.json` | Bench r20c's rb1 table, 0.56 mm copper leg sleeves (r22; session UUID → `qa-rb1-r20c`) |

r18c (Gauge): the session UUIDs inside every tracked file outside the protected set were replaced by the qa ids above
(`qa-rb1`, `qa-bed`, `qa-sofa`, `qa-walnut-dining-table`, `qa-oak-sofa`, `qa-walnut-bench`, `qa-walnut-chair`,
`qa-lounge-chair`), including `bench-1b2/exports/*`, `cutlist-live/*`, `gauge-r5/r9/r10/*` and the served copies in
`public/examples/bench-1b2/`. They are no longer byte copies of Bench's published files.
r18d (Gauge): `bench-1b2/exports/bed-stone-accent` (and its `public/examples` copy) came from the sofa's session, so the
per-session mapping labelled the bed `qa-sofa`; it is now `qa-bed-accent` (`source.sessionId`, `source.url`, design id).
New r18c fixtures: `gauge-r18c/qa-sofa-r17.tcf.json`, `gauge-r18c/qa-bed-r17.tcf.json` (Gauge's r17 sofa and bed builds).

The two rev7 hash-locked files `media/import-sample.json` and `media/import-live-table.json` were scrubbed in
b24ec98: their `source` fields now name `docs/samples/qa-sofa-v1.json` and
`docs/samples/qa-sofa-v1.live-2026-10-11-table.json`. They no longer hold a session UUID. Nothing reads that
field or the old path (the files carry their own parts and bbox), so no copy is kept at the old path: it
would put the UUID back in a file name. The pre-scrub contents remain in local git history only.
