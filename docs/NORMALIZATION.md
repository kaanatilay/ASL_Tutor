# ASL Tutor normalization and pose features

This is the reference for how tracked hand landmarks become comparable features.
[DATA.md](DATA.md) describes the wider recording pipeline.

[Project progress](PROGRESS.md) records the V1 to V2 milestones, live tests and outstanding work.

**Decision · 2026-12-19.** Keep wrist centering, palm-width scaling and the
existing palm axes for both live and reference inputs. The [offline alternatives](BENCHMARK.md#temporary-normalization-experiments)
remain experimental. For future comparisons, preserve this recipe as a
fallback and keep actual fingertip relationships and orientation available
before standardizing segment lengths.

## Motion normalization contract

This describes the 6B.1.5 single-hand interface in memory. The static
matcher remains independent. See [motion experiments](MOTION.md) for
validation, pending safeguards and future reference storage.

### Inputs and scale selection

1. Supply validated chronological frames, unmirrored video dimensions and
   ordered marks in milliseconds on the same clip clock. Source frames
   remain visible until their successor. Fixed samples expire after 75 ms.
   Attempts need only gesture boundaries. Normalization requires both
   outer slots. Unset interior slots keep their indices. Diagnostics can
   preview partial drafts using the first and last assigned marks.
2. Use a fresh detector for each attempt. Reference calibration uses only
   frames before the first mark. Lock the first stable 400 ms hold.
   Closing calibration is an experimental check only.
3. Run `estimateMotionScales` per track and `selectMotionScales` per pair.
   Each track keeps its own fixed divisor. Use two open-hand baselines
   if available, otherwise two motion medians. A missing pair blocks
   comparison. Preserve fallback reasons. Recompute after tracking or
   boundary edits. Callers must associate scales with the correct attempt.
4. Pass each selected scale to `normalizeMotion`. An unreliable initial
   wrist blocks normalization. Do not shift the origin to a later frame.
   Handedness conversion and absolute depth travel remain future work.

### Output and interpretation

| Field | Meaning |
| --- | --- |
| `origin` | Wrist in fractional image coordinates on the frame visible at the first mark |
| `selected` | Fixed palm scale, method, dimensions and signing side |
| `samples[].points` | 21 positions relative to the initial wrist. Multiply fractional offsets by width and height respectively and divide by the same hand scale. X right, Y down |
| `samples[].handshape` | 21 local 3D points relative to the current wrist in current palm-width units |
| `samples[].palmOrientation` | Three palm axes in the tracker's world coordinate system |
| `sampleMs` | Original frame time, possibly before the first mark, or null for absent observations |
| `timeMs`, `untilMs` | Visibility clipped to gesture bounds. A final target sample can have zero duration |
| `targets[]` | Exact time, status, reason and sample index. Multiple marks can share a frame |

Readiness applies only to the stage returning it. A normalized track may
contain gaps or a single observation. Unusable samples retain timing and
reason with all three measurements null. Keep targets with null sample
indices. Derive trajectories only within uninterrupted usable runs.
Two usable endpoints allow displacement but cannot establish the path
through a gap. A single point has no observed step. Avoid division by
zero for identical times and undefined direction for stationary steps.
Never turn missing tracking evidence into a learner error.

### Continuous observations and target intervals

Pass a normalized track to `analyzeMotionIntervals` in `src/motionIntervals.js`.
It propagates failures and returns inclusive sample-index ranges for usable
runs. Visit only steps within each range. A single observation has zero
steps. Use elapsed time between distinct observations for rates. A final
observation with zero remaining hold time can still finish a step.

Adjacent slots keep one-based target numbers and zero-based sample indices.
Elapsed time is available when both marks are set. Use `canMeasurePath`
for a complete interval and `canMeasureDisplacement` for a measured pair.

| Status | Available motion evidence |
| --- | --- |
| complete | Continuous path and displacement |
| interrupted | Displacement and separate observed runs |
| missing-endpoint | Partial observations only |
| insufficient-samples | No distinct step between marks |
| unset | No interval between assigned times |

Preview, normalization and scale estimation share the same boundary
selection. A fixed sample visible at exactly 75 ms can supply a target
and one size observation. Its visibility does not extend through the gap.

## Free Practice decision rule

Normalized joints is the primary matcher. It computes the root mean square of
the 21 joint-position differences in palm widths. Each letter takes the
distance of its closest compatible reference recording. The best candidate
must pass the adjustable distance cutoff (default `0.15`) and, when a
runner-up is available, beat it by more than 15% of the runner-up's distance.
Pose summary appears in backup diagnostics and test exports. Test exports
also capture the active cutoff and timestamped cutoff changes.

### Current live timing · Stage 1D · 2026-12-17

Live tracking requests MediaPipe GPU in a worker, then retries CPU in a fresh
worker on failure. CPU on the page is the final fallback. Backend selection
responds to failures, not measured speed. Saved video processing is unchanged.
Only one request runs at once. When the video advances during inference,
the next capture reads the newest available image immediately after completion.
Skipped frames count superseded presentations. Frame-to-result delay starts
at submission, so it excludes camera exposure and waiting for the worker.
The development panel and export include the selected backend and fallback reason.

Each completed tracker result goes directly to Free Practice. Use one trusted
right hand. All devices use the same rules in [freeRecognition.js](../src/freeRecognition.js).

| Rule | Current behavior |
| --- | --- |
| Collect | Keep the last 400 ms of normalized points. Require at least 3 distinct samples spanning at least 150 ms. |
| Confirm | Start with the first eligible match. Display the same candidate after at least 200 ms of consistent matches, on a fresh result only. |
| Restart confirmation | A different candidate, an unsure result or insufficient evidence restarts the wait. |
| Clear samples | Missing or invalid hand, second live hand, cutoff change, or at least 250 ms without an update. |

Time is measured at result delivery. Collection and confirmation take separate
time. The earliest confirmation from an empty window is 350 ms, often longer
at low frame rates. Saved target windows and demo playback are unchanged.

Performance export v4 counts decisions per interval, including collecting,
interrupted, missing, unavailable, unsure, pending and confirmed. A confirmed
update can repeat a letter. It does not measure correctness. The baseline
gap counter still uses 150 ms. The second counter uses the reset threshold.
Mean window size now samples incoming results instead of timer polls.
### Labeled live tests

In development enable Free Practice and expand **Recognition diagnostics**.
Choose a target, form the pose and press Start or Resume. Each resume creates
a take. Switching targets, disabling the camera or Free Practice, or hiding
the tab pauses recording. Pause to export all takes as one JSON. Exporting
keeps the session. Reset clears it. Leaving Practice or refreshing loses it.

- Version 5 records each take's reference IDs, label, active time and cutoff
  changes. Observations retain both rankings, raw state, displayed label and
  hold flag. Labels never reach the matcher. No images or landmarks are saved.
- Correct, incorrect and unsure percentages count raw confirmed or unsure
  updates. Longer holds and faster devices contribute more updates. Pending,
  collecting and unavailable updates are separate. Tracking availability is
  the share of logged updates outside missing, interrupted or unavailable states.
- Unknown scores rejection versus a confirmed false accept. Rest is logged
  without scoring. Neither contributes to letter totals.
- First hit is measured from Start or Resume to the first correct confirmation,
  averaged across successful takes only. Recognition continues while paused,
  so a previously confirmed pose can produce a short delay. Losses count exits
  from a correct state within a take, including tracking loss.
- Labels express signer intent. Results alone cannot validate sign formation.

### Live display

After confirmation, the overlay and headline retain the last letter for up to
150 ms of continuous uncertainty. Repeated unsure results cannot extend it.
If the same candidate returns in time, it stays visible during reconfirmation.
A different candidate or invalid hand clears the held letter immediately.
Raw decisions still drive diagnostics. See [recognitionDisplay.js](../src/recognitionDisplay.js).

The [live rig](../src/liveHandRig.js) blends wrist position and palm, finger
and thumb rotations using elapsed display time. Larger corrections converge
faster than small corrections. These display changes never feed back into
recognition. Demo poses still apply immediately at the selected video time.

The current export records rankings and decisions. It cannot reconstruct
the input vectors for a new matcher. Capturing these inputs is proposed for
Stage 4C.1 and would require a separate opt-in.

## Shared frame normalization (pipeline-v001)

1. Read the 21 estimated 3D hand points from MediaPipe's `worldLandmarks`.
   These describe the hand's geometry. Image landmarks use a separate coordinate
   system for overlays and the wrist's location in the video.
2. Subtract point 0, the wrist, from each point. The wrist is the origin.
3. Divide by the distance from the index base (5) to the pinky base (17).
   Distances are now in palm widths. A collapsed width or length makes the
   sample invalid. V1 uses a minimum length of `0.00001` meters.
4. Define the local up axis from the wrist toward the average of points 5, 9,
   13, and 17. Project the index-base-to-pinky-base direction perpendicular to
   that axis to get the across axis. Take their cross product for the third axis.
   V1 rejects a degenerate palm plane when the sine between the source across
   and up directions is below `0.12`. Express each point in these palm axes.
5. Store the original orientation axes and palm width alongside the normalized
   points. Preserve the image wrist, handedness label and confidence, timestamp,
   and validity warnings. V1 does not mirror hands, smooth points, or invent
   samples for tracking gaps.

Handedness confidence describes the tracker’s left/right classification.

## Backup pose features (pose-vector-v001)

| Feature group | Per-frame measurement | Entries |
| --- | --- | --- |
| Finger bends | Two unsigned bends per finger, each measured between consecutive segments. A straight segment pair is 0°. | 10 |
| Finger directions | Three unit directions per finger, with X, Y, and Z values for each direction. | 45 |
| Relative distances | Adjacent fingertip gaps (8–12, 12–16, 16–20), thumb tip to each other fingertip (4–8, 4–12, 4–16, 4–20), and thumb tip to index base (4–5). All use palm-width units. | 8 |

Measure each frame before summarizing. For each bend or distance, use the median
over usable frames. For each direction, average the unit direction vectors and
normalize the result back to length one. If the directions cancel, report the
measurement as unavailable. The detailed summaries also keep valid and invalid
counts and a 90th-percentile spread around the center.

The ordered vector holds **63 values for one recording**. Divide bend angles by
180, then multiply each group by one over the square root of its entry count
(`1/√10`, `1/√45`, and `1/√8`). This balances the contribution of groups with
different sizes under the V1 recipe. Palm orientation, variation, sample counts,
and time order stay outside this vector. A vector can summarize a steady hold.
Preserve the full timed sequence for examining moving letters.

Implementation references: [frame normalization](../src/normalization.js),
[pose measurements](../src/poseMeasurements.js), and
[vector assembly](../src/poseVector.js).

## V2 feature recipe and review

`static-pose-v2.1` uses the V1 coordinate recipe and accepts single-hand
samples within 150 ms on either side of the marked target. It requires at least
three usable samples with consistent handedness and a usable sample within
75 ms of the target. It retains sample times, palm orientation, image wrist,
normalized coordinates, and reasons for excluding nearby samples. The direct
joint vector uses the mean X, Y, and Z of each normalized point over those
samples, in landmark order. The V1 pose vector and detailed measurements use
the same samples. J and Z are reserved for a motion recipe.

Checks to do on real drafts:

- Start with the V1 coordinate recipe. Keep the raw track, normalized shape,
  source orientation, image position, and sample timing available separately.
- Compare the nearest usable frame with the short window around the marked
  target. Check the sample count, exclusions, and measurement spread. Revise
  the starting window and sample rules if the recordings show a need.
- Review raw and normalized skeletons from several V2 drafts. Try the same
  letter at different image positions or wrist angles, and a different letter.
  Check which differences shrink after normalization, which finger differences
  remain, and whether the separate orientation captures the wrist turn.
- Compare normalized joint positions with the V1 measurement vector using the
  same examples and selected frames. Keep each approved recording as its own
  example. Include a separate attempt for evaluation when available.
- Begin with same-hand comparisons. Evaluate a documented left/right mirroring
  rule on paired examples before combining those references. For J and Z, retain
  the timed motion and decide separately which path measurements are useful.

## Motion distances

`measureMotionDistances(track)` reports all 21 landmarks for each continuous
run, adjacent target interval and the whole marked gesture. In the selected
2D hand-size units, `dx` and `dy` are end minus start and `displacement`
is their straight-line magnitude. Valid endpoints suffice even across gaps.

`observedDistance` sums consecutive steps within runs. Assign each step
to the interval containing its arrival time (start excluded, end included).
`traveledDistance` requires a complete path. No observed step yields null,
while a stationary observed step yields zero. Sampling can miss curves and
tracking jitter can add length. No smoothing or scoring is applied.

## Motion directions

`measureMotionDirections(track, minStep = 0)` measures clockwise degrees
from image right (+90 down, −90 up) for each observed step and each net
target or gesture displacement. Net headings may span gaps. Turns use
adjacent steps in one run, with the shared sample at the new step's
`fromIndex`. Signed changes wrap into (−180, 180]. Exactly 180 has no
inferred turn side. Missing endpoints, stationary vectors and lengths
below the optional hand-unit floor have null headings and cannot form turns.
Measured headings carry no guarantee of reliability.

## Turning points and curvature

`measureMotionTurns(track, span)` walks each landmark within each run.
It keeps the first observation of exact holds and locates points one span
of traveled distance before and after each sample by linear interpolation
inside observed steps. The signed angle between the two resulting chords
uses the image convention above. Curvature is this angle in radians divided
by span, a scale-dependent estimate in inverse hand units. Missing support
or a collapsed chord yields null. A peak requires both neighboring estimates
and an absolute angle larger than the previous and at least as large as the
next. Small fluctuations can qualify. Peaks are exploratory only.

## Motion proportions

`measureMotionProportions(track)` uses the distance module's complete
intervals and gesture. Width and height span all included observations
in image axes, in normalized hand units. Aspect ratio is width divided
by height, null for zero height. Each landmark's interval pathShare is
its traveled distance divided by its whole path length. A zero total or
any incomplete interval leaves all shares null. Complete ranges retain
their own bounds even if other ranges have gaps.

## Maintaining the recipe

Record decisions and observed results here as we review V2. Version a recipe
when inputs, affected landmarks, axes, scale, frame selection, feature order, or
weights change. Record the recipe version and settings alongside any generated
features so comparisons can use compatible inputs and features can be rebuilt
from the saved track. Keep recognition decisions such as ranking, uncertainty,
and acceptance criteria for the Free Practice design review.
