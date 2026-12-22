# ASL Tutor normalization and pose features

This is the reference for how tracked hand landmarks become comparable features.
[DATA.md](DATA.md) describes the wider recording pipeline.

[Project progress](PROGRESS.md) records the V1 to V2 milestones, live tests and outstanding work.

**Decision · 2026-12-19.** Keep wrist centering, palm-width scaling and the
existing palm axes for both live and reference inputs. The [offline alternatives](BENCHMARK.md#temporary-normalization-experiments)
remain experimental. For future comparisons, preserve this recipe as a
fallback and keep actual fingertip relationships and orientation available
before standardizing segment lengths.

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

## Maintaining the recipe

Record decisions and observed results here as we review V2. Version a recipe
when inputs, affected landmarks, axes, scale, frame selection, feature order, or
weights change. Record the recipe version and settings alongside any generated
features so comparisons can use compatible inputs and features can be rebuilt
from the saved track. Keep recognition decisions such as ranking, uncertainty,
and acceptance criteria for the Free Practice design review.
