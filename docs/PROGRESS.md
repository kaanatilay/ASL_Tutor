# ASL Tutor progress

**[Trajectory measurements 6B.2](MOTION.md) complete through 6B.2.6.**
Eight controlled probes on ten complete recordings support retaining raw
geometry. All four incomplete tracks retained unavailable full lengths.
252 tests, lint and build passed. Next proposed step is 6B.3.1, a palm
orientation audit. No reference data was changed.

Verified [extent and stroke proportions](NORMALIZATION.md#motion-proportions)
on 14 recordings, including controlled timestamp stretching.

Compared [turns and curvature](NORMALIZATION.md#turning-points-and-curvature)
with manual marks. Peaks aligned consistently on five well-tracked Z clips.
J needs further study.

Verified [headings and turns](NORMALIZATION.md#motion-directions) across
14 recordings. Short-step exclusion remains experimental.

Verified [displacement and traveled distance](NORMALIZATION.md#motion-distances)
against all 14 J/Z recordings. Of 42 target intervals, 32 were complete,
six interrupted and four missing an endpoint.
All eight new clips had complete tracking and calibration on both ends.
Use J46/Z50 for same-session comparisons. Keep J44/Z45 primary.
All 140 controlled movement checks passed. Repeated frames during one
stroke shifted median-based path length by up to 1.85%. The open-hand
baseline stayed fixed. Reference
storage is proposed for 6B.4. At 6B.1.2.4 all 223 tests,
lint and build passed. Initial camera-session calibration across modes
is a separate to-do after 6G. Tolerances still need labeled attempts.
The engine reproduced coverage and target counts on the original six motion drafts.
Motion previews now include the summary and seekable quality timeline.
Motion target edits refresh diagnostics without retracking the same interval.
Jump to pose pauses the source preview at the selected static or motion mark.
The primary paths were accepted. Edge badges now stay inside the image.
At 6B.0.4.5, 206 tests, lint and build passed.
Revisit layout and scrolling after Milestone 6 based on actual usage.
All 38 static tracks declare fixed 20 Hz timing. All 14 J/Z drafts now
use WebCodecs source timing. Use J 44 and Z 45 as primary development
references. Both retained all four targets. Backup details are in the local handoff.
WebCodecs reduced total tracking time by 32.6% across two seven-clip passes.
Coverage gains varied by clip. Auto prefers source timing for supported
motion recordings. Static references still use fixed 20 Hz.
All 38 static recordings and 14 motion drafts use version 2 annotations.
The editor supports source diagnostics, slow playback, approximate image
stepping and jumps to marked times.
Milestone 5 completed through 5F.5 with the Demo Prep layout accepted.
The static workflow runs from recording through approval to
Practice. Recognition experiments remain separate and paused at 4B.2.

Start with `npm ci` and `npm run dev`. Restore the private recordings and
demonstrations folders separately on a fresh checkout. See the
[storage and backup guide](DATA.md#generated-demonstrations-and-backups).
The V2 hand and pipeline labels describe project checkpoints. The package
version remains `0.0.0`.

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

## Recognition checkpoints

- **4A.1 · Live benchmark.** [Recognition diagnostics](NORMALIZATION.md#labeled-live-tests) labels
  manual takes without changing the matcher. Chrome replay verified one export
  containing A, two B takes, Unknown and Rest. The first labeled webcam session had
  19 takes, 16 with a correct hit and zero wrong confirmations. H, P and Q never
  confirmed. No unknown gestures were tested. Intent labels are self-reported.
- **4A.2 · [Offline benchmark](BENCHMARK.md).** All 38 recordings tested against
  independent source files. Joint ranking found 37 intended letters first,
  accepted 24 and rejected 14. Timed replay confirmed 28 clips at least once.
- **4B.1–4B.2.** [Scale analysis](BENCHMARK.md#scale-analysis) found narrow
  estimated palm widths for H, P and Q. In [temporary experiments](BENCHMARK.md#temporary-normalization-experiments),
  palm length plus standardized finger segments accepted 31 of 38 marked
  targets. Keep the original recipe until more signers and negative examples
  can test whether those gains generalize.

## Hand V2 and teaching demonstrations

After the December 19 benchmarks, work shifted to hand fidelity and the
teaching workflow. The recognition matcher still uses palm width and the
nearest recording for each letter. The display changes do not establish
improved recognition accuracy.

- **Pose mapping.** Reduced unwanted curl and spacing on straight fingers
  while retaining intentional spread. Coordinated closure and improved
  middle finger alignment for both tight fists and relaxed fingertips
  pointing toward the wrist. Refined thumb motion, palm pad movement,
  webbing and palm deformation. Webcam feedback supported the finger
  changes. Small gaps and some skin deformation remain visible.
- **Demo direction.** Tracking alone was unreliable for hidden thumb
  positions and precise contact. Reviewed authored A, B and S motions
  established the initial examples. B uses a diagonal reach across the
  palm. These animations remain available as fallbacks.
- **Generation.** Existing timed tracks and new recording saves use the
  same static demo extraction. A local generator infers pose relationships
  and approach timing for a five-second V2 animation. M and N informed
  the under-finger controls for thumb exit and exposure. Inferred contact
  still requires review. No external generation service is needed.

### Milestone 5 · Completed local workflow

| Checkpoint | Outcome |
| --- | --- |
| Preparation through 5D | Reuse the letter wheel, recommend or choose a reference, compare the video with the generated hand, and adjust finger presets, thumb relationships, palm rotation, spacing and closure. |
| 5E.1 | One editable draft per letter, automatic loading, unsaved-change prompts and checks for changed sources or stale saves. |
| 5E.2 | Freeze the reviewed animation on approval, preview it separately and archive numbered versions before replacement. |
| 5E.3 | Practice opens the latest approved motion first. Built-in and reviewed recorded demos remain fallbacks. Draft edits stay separate. |
| 5F.1 | Shared collapsible file trees preview recording and demo destinations, including preserved versions. |
| 5F.2 | Select a finger, thumb or palm on the illustrated hand or by menu. Global controls stay visible. |
| 5F.3 | Individual curl and sideways controls plus five joint adjustments per non-thumb finger. Fine offsets survive changes to the main sliders. |
| 5F.4 | Seven live movement guides and guidance when spread fades. Manual overrides remain available. |
| 5F.5 | User accepted the current layout at review. Further layout changes deferred. |

**Verification.** Chrome checks covered saving, reopening, approval,
replacement and Practice playback. Desktop and narrow layouts were checked.
Two recordings each of D, M, N and S were swept through the curl range at
three lateral settings. The largest joint change per percentage step was
under 2 degrees after refinement. These checks measure continuity only.
Inspect the full motion for contact, clipping and sign fidelity.

## Open decisions

The following static recognition work remains
available for discussion when that track resumes.

1. **4C.1 · Reusable evaluation samples, proposed.** Discuss opt-in capture
   of numerical recognition inputs for labeled takes. Keep evaluation data
   separate so every reference remains available when testing averages.
2. **4C.2–4C.3 · Reference aggregation.** Compare nearest example, per-letter
   average, representative example and a hybrid using the same normalization.
   Review results before changing the default. Retain individual recordings.
3. **Broader evaluation.** Revisit normalization with varied signers. Check
   persistent confusions before adding distinctive features (4D), tuning
   acceptance (4E) or evaluating with independent signers and unknown gestures (4F).

## Deferred work

- **Demo review.** Numbered archives exist. A history restoration interface
  and automatic detection of severe overlap are deferred. Save and Approve
  rely on human review of intended contact and unintended intersections.
- **Deployment.** Continue local development and testing. Hosting, external
  storage, accounts and trusted editor permissions require a separate
  decision. The local editor is not a deployed access-control system.
- **Deferred stages 2–3.** Revisit exposure, shadows, motion blur and filtering
  if evidence points to tracking quality. Keep current clips and features intact.
  Reprocess from source only if a changed extraction recipe warrants it.
- **Validation and delivery.** Check other browsers, devices and signers,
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
Use `npm run benchmark` with the local library to compare recognition results.
At the December 19 checkpoint 134 tests passed. At Milestone 5 completion,
179 tests passed, lint passed and Vite built with a large bundle warning.
At 6B.0.4.2, 202 tests and lint passed. The build retained the bundle warning.
Update this history at milestone reviews. Keep current values
in the technical guides so historical numbers stay tied to the run that produced them.
