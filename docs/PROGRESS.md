# ASL Tutor progress

**2026-12-17 · V2 hand and live performance work complete on the tested setup.**
The next milestone is a preprocessing experiment. No image filters or batch
reprocessing have been applied. Start with `npm ci` and `npm run dev`.
A fresh checkout needs a separate local recording library for recognition and demos.

## From V1 to V2

| Checkpoint | What changed |
| --- | --- |
| Early 3D viewer · `e2add3f` | Added relative hand movement and calibration to the original hand. |
| Pipeline V1 · `885911c` | Established recording IDs, timed landmarks, normalization, A/S/B guides and selected-target comparisons. Two distance methods each identified 9/9 held-out recordings in a small same-user experiment. |
| Pipeline V2 · `1c5245f` through `a6442ba` | Added reopenable drafts, static features, right-hand Free Practice, an adjustable cutoff and reviewed demonstrations in the Tutor. The old silhouette and comparison screens are historical. |
| Hand V2 | Built a right hand from scratch in Blender, refined thumb webbing and skin weights, and integrated a single skinned model for live mirroring and demo playback. Six color presets. Both hand sides can be displayed. V1 remains available for rollback. |
| Live performance · 1A–1D | Moved tracking off the UI thread, fixed sample delivery and confirmation timing, smoothed the live display, and enabled GPU-first tracking with CPU fallback. The user reported improved stability and a positive final webcam test. |

## Evidence for the performance decisions

Local webcam runs alternated mirroring on, off and on with Free Practice active.
Rendering FPS covers mirror-on periods. The other rates cover the whole run.

| Run | Rendering FPS | Tracking FPS | Comparisons/s | Tracking results compared |
| --- | ---: | ---: | ---: | ---: |
| Original synchronous tracker | 20.4 | 14.06 | 5.07 | 36.0% |
| 1A · CPU worker | 60.2 | 12.04 | 8.28 | 68.8% |
| 1B · direct delivery and time-based confirmation | 60.2 | 11.95 | 11.91 | 99.6% |
| 1D · GPU worker and latest-frame scheduling, including 1C | 60.2 | 26.95 | 26.62 | 98.8% |

- **1A–1B.** The worker freed the viewer, but the old window averaged 3.49 samples
  against a four-sample minimum. Processing each result directly with fixed,
  more forgiving timing recovered most missed comparisons.
- **1C.** Adjusted smoothing and bridged brief uncertainty on screen. Automated
  tests covered 8–60 tracking FPS and 10–120 display FPS. Demo seeking bypasses smoothing.
- **1D.** A controlled Chrome replay on Intel Iris Xe with the viewer active
  reached 15–16 updates/s on CPU and 23–24 on GPU with immediate frame pickup.
  Forced GPU startup failure recovered in a CPU worker. In the final 120.3 s
  webcam run, the GPU worker stayed active. Mean submission-to-result time fell
  from 68.1 ms in 1B to 34.6 ms. No tracking gap reached 150 ms.
- The last run compared 3,202 of 3,242 results. About 20.8% of comparisons were
  unsure. The report has no intended-letter labels. Different takes, transitions
  and lighting limit comparisons. These measurements do not establish accuracy.

## Remaining questions and planned work

1. **Preprocessing experiment.** Compare unchanged recordings with modest
   exposure, shadow and blur treatments. Measure stability, latency and false
   matches on separate takes before choosing anything for the live pipeline.
2. **Shared processing.** If the experiment warrants it, version the recipe and
   rebuild candidate features from preserved videos alongside the originals.
   Recheck affected demo approvals.
3. **Recognition.** Compare nearest recording, per-letter average and hybrid
   scoring. In a 12 FPS replay of eight A–D clips, each excluded from its own
   reference bank, both A and both B clips confirmed. C and D stayed outside
   the cutoff. C still ranked first throughout its comparisons. Investigate
   reference variation before changing thresholds.
4. **Validation and delivery.** Check other browsers, devices and signers,
   distribution of approved data, and which development diagnostics to retain.
   Moving letters J/Z and teaching feedback require separate validation.

**Deferred model review.** The wrist can appear tilted with the back of the hand
facing the camera. Synthetic rotation kept the authored palm upright within
0.4°. Compare Straight-on and Room angle with real tracking before changing the
rig. The forearm follows the palm. Fingertip contact and pose fidelity still
need visual review.

## Where to look

- [Recording workflow and local storage](DATA.md)
- [Current recognition rules and feature definitions](NORMALIZATION.md)
- [Blender assets, source history and verification](../tools/blender/README.md)

Run `npm test`, `npm run lint` and `npm run build` from the repository root.
At this checkpoint 125 tests passed, lint passed and Vite built with a large
bundle warning. Update this history at milestone reviews. Keep current values
in the technical guides so historical numbers stay tied to the run that produced them.
