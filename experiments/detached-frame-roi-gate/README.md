# Detached cold replay frame/ROI gate

Consumes artifacts from an already-built detached JVM replay. No game
files, images, saved games, private manifests, or build dependencies are
included. There is no ROM access and no compilation.

Use separate output directories for positive and negative-control replays,
with fresh Headless stdout logs. Record a target completed frame and anchor
regions using independent, already-observed positive and control references.
Each directory (including references) must have the relevant
`frame-NNNN.ppm`; images must be the exact Headless/mGBA P6 profile
(240×160 RGB, 255 maximum, fixed LF header). Comparisons use the high five
bits per component, not raw eight-bit differences. A plan may be:

```json
{"frame":2,"anchors":[
  {"name":"marker","box":[11,12,2,2],"min_delta":1},
  {"name":"static_label","box":[0,0,2,2],"min_delta":0}
]}
```

Coordinates are zero-based x,y,width,height, upper edges excluded. Errors
against each independent reference default to zero; optional per-anchor
`max_positive_error` and `max_control_error` are pixel counts.
At least one anchor must demand a positive/control difference. Include
stable context anchors so a cursor-shaped patch on a different screen
does not certify the intended UI.

```sh
python3 experiments/detached-frame-roi-gate/verify.py \
  --plan anchors.json --positive active --control neutral \
  --reference ref-active --control-reference ref-neutral \
  --positive-log active.txt --control-log neutral.txt
```

Both candidate logs need a single READY and COMPLETE with a full,
ordered range of completed FRAME markers including the target. The tool
does not launch a replay or attest that logs and screenshots come from
the same run or revision: use fresh isolated replay directories and
preserve provenance separately. It asserts visual ROIs only, not input
timing, hidden game state, cartridge persistence, gameplay, APK, or
compatibility. Keep any real trajectories, regional coordinates and
references private if they represent restricted data.

`PYTHONDONTWRITEBYTECODE=1 python3 experiments/detached-frame-roi-gate/test.py`
runs synthetic image/log positives and negative controls, including the
CLI. No external libraries.
