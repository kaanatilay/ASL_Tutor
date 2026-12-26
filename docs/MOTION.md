# Motion practice design notes

## Milestone 6 roadmap (6B.2 complete · 6B.3.1 proposed)

Use J and Z to build targeted webcam practice from human reference through
attempt review. Keep static Free Practice working. Phrase practice is a
longer-term goal. Split each stage into small, separately approved steps.
After each review, record what passed, what changed and the next decision.

| Stage | Outcome |
| --- | --- |
| 6A | Edit motion targets (6A.1), then save and reopen them (6A.2). |
| 6B | Extract handshape, trajectory, orientation and timing measurements. |
| 6C | Generate, adjust and approve moving 3D demonstrations. |
| 6D | Compare evaluation methods on the same correct and incorrect attempts. |
| 6E | Capture a targeted webcam attempt and retain only the latest video and measurements in memory until the next attempt or session end. |
| 6F | Calibrate scores and explain specific differences to learners. |
| 6G | Validate tolerances, tracking quality and performance across signers and conditions. |

### 6A.1 · Motion target editor

J and Z default to Motion. The two modes share boundaries and retain separate
pose times for the loaded clip. Insert targets in any gap and remove all but
one. Targets may equal either boundary but must advance strictly. Unset marks
are allowed during preview. Replacing the clip or leaving Data preparation
discards unsaved edits.

181 tests passed. Chrome checks with a local A clip covered mode changes,
keyboard insertion, removal, invalid order, preview, tracking and wrapping at
1280 and 390 px. This verifies controls only. Review with an actual J or Z
before judging gesture annotation. Next proposed step is 6A.2 storage.

### 6A.2 · Recording storage

- 6A.2.1 introduces version 2 annotations. Static and motion share an ordered
  list of target poses. A read-only simulation across 38 existing recordings
  preserved demo measurements and Free Practice compatibility.
- 6A.2.2 migrated 38 static annotations after verifying a 276-file backup.
  The other 238 files were byte-identical. Recomputed recognition vectors
  and demo measurements matched all 38 recordings. Checked 46 links across
  drafts, approvals, archives and older playback pointers. A second audit
  found no pending upgrades. All 183 tests and lint passed.
- 6A.2.3 enables motion saves and reopening. Chrome with a temporary library
  and a simulated folder picker preserved an unset target across reload and
  saved the edited sequence under the same ID. The four real J and Z clips
  subsequently passed draft validation with four ordered targets each.

### 6B.0.1 · Source diagnostics

On demand, sample a separate decoder at the tracking cadence. The first
and last set motion targets select the closest samples on the Start-based
grid. Fall back to the interval or the full clip. Limit analysis to 12 s.
See [measurement limits](DATA.md#source-diagnostics). Leave sources,
target times and tracker settings unchanged.

| Clip | Distinct images / requests | Samples with no hand |
| --- | ---: | ---: |
| J 40 | 13 / 17 | 5 |
| J 41 | 13 / 17 | 2 |
| Z 42 | 19 / 25 | 12 |
| Z 43 | 21 / 27 | 7 |

Image counts matched the earlier full-resolution Chrome comparison.
Missing-hand counts come from the separate saved landmark audit. The user
prefers 41 and 43. Retain 40 and 42 as challenging comparisons. The second
J includes duplicate detections and side switches. Check continuity before
selecting a hand. Repeated images alone do not explain tracking loss.

### 6B.0.2 · Slow preview and mark navigation

The source player supports four rates, keyboard shortcuts, approximate
image stepping and separate jumps to saved marks. Chrome returned to the
same decoded thumbnail after stepping forward and back at a selected mark
in each J and Z clip and static A. The 0.5× preview stopped at End.
The thumbnail search is for inspection only. It does not supply source
frame timestamps for extraction. See [controls and limits](DATA.md#inspect-movement-and-revisit-a-mark).

### 6B.0.2.1 · Recording selection

Automatic local loading, previous/next arrows, a dropdown and an alternative
folder input support reference review. Chrome loaded all 42 saved recordings.
Verify the embedded browser experience with the user before continuing.

### 6B.0.3.1 · Frame timing investigation

Single local Chrome run, saved Start inclusive to End exclusive. Read the
final MP4 video sample tables (H.264, no edit lists or composition offsets).
Matched 20 Hz seeks to source images by comparing 160 × 90 thumbnails in
the same player at sample times and source frame midpoints. Cross-decoder
pixel hashes differed, so they were not used for matching.

| Clip | Requests | Distinct | Source timestamps | Missed | Seek / WebCodecs / playback ms |
| --- | ---: | ---: | ---: | ---: | --- |
| J 40 | 75 | 57 | 57 | 1 | 1194 / 251 / 3985 |
| J 41 | 69 | 53 | 52 | 0 | 830 / 175 / 3652 |
| Z 42 | 63 | 48 | 48 | 1 | 781 / 163 / 3384 |
| Z 43 | 57 | 44 | 43 | 0 | 716 / 155 / 3052 |
| A 01 | 54 | 41 | 41 | 1 | 704 / 129 / 2912 |
| D 04 | 82 | 63 | 62 | 0 | 1012 / 191 / 4301 |
| S 38 | 96 | 73 | 72 | 0 | 1155 / 222 / 4969 |

Each first seek included the frame already visible at Start. Only the last
frame was missed in three clips, outside the marked J/Z movements. Median
request minus frame time ranged from 31 to 35 ms per clip. WebCodecs decoded
all 375 expected timestamps at microsecond precision. Playback callbacks
also covered all 375 within 2 microseconds in this run. Times exclude file
loading, parsing and hand tracking. Direct decode included full clips with
thumbnail checks in the interval. Playback included a short lead-in and
only collected timestamps. No independent FFprobe check or new dependency.

### 6B.0.3.2 · Experimental source tracking

[trackSourceInterval](../src/sourceTracking.js) takes a File, Start and End
in milliseconds, an AbortSignal and an optional progress callback. Run only
in a secure browser context with WebCodecs and the existing MediaPipe assets.
It returns in-memory webcodecs-avc-v1 results. No UI, file writes or changes
to Track. The [MP4 reader](../src/sourceMp4.js) supports the tested AVC
layout with a single video track, 32-bit chunk offsets and simple timing.
It reads the file into memory. Unsupported codecs, fragmented MP4, edit
lists and reordered presentation require separate evaluation.

All 42 local files parsed. Chrome decoded and tracked J 40/41, Z 42/43 and
A 01, D 04, S 38 with 58/53, 49/44 and 42/63/73 outputs respectively.
All seven include the frame already visible at Start with its original
timestamp. This gives 382 outputs versus 375 timestamps strictly within
the intervals. Earlier keyframes used for decoding do not enter tracking.
End is exclusive. Empty hand lists remain in the result. Cancellation was
tested during J 41. Do not pass these results to the fixed-rate draft writer.
194 tests and lint passed. Build passed with the existing size warning.

### 6B.0.3.3 · Paired tracking comparison

Two local headless Chrome passes, alternating method order by clip and
reversing on pass two. Timed tracker calls including setup and inference,
excluding editor, metadata loading and saving. Seven clips took 34.090 and
34.537 s at 20 Hz versus 22.622 and 23.660 s with WebCodecs (32.6% less
time overall). Motion clips alone took 18.544 and 18.409 s versus 12.118
and 12.679 s. No changes to saved recordings or default tracking.

Hold each result until the next timestamp, clipped to T1–T4. Usable means
one right hand with handedness confidence ≥0.8 and valid normalization.
Use the last sample at or before each mark. Both passes agreed on coverage
and target classifications. These are availability proxies, not accuracy.

| Clip | Usable time 20 Hz / source | Longest no-hand gap ms | Usable targets |
| --- | --- | --- | --- |
| J 40 | 61.1% / 64.7% | 250 / 208 | 2 / 2 |
| J 41 | 68.7% / 84.0% | 100 / 128 | 3 / 3 |
| Z 42 | 42.4% / 43.0% | 261 / 304 | 2 / 3 |
| Z 43 | 69.0% / 69.0% | 200 / 144 | 4 / 4 |

Across 4.095 s of marked motion, usable time rose from 59.4% to 63.3%.
No hand fell from 30.8% to 28.9%, left-only and multi-hand time each
fell from 4.9% to 3.1%, and uncertain right-hand time rose from zero to
1.6%. J 41 traded an ambiguous T4 for a missing T3. A, D and S had 100%
usable time across their full intervals with both methods.

Across all clips, 496 requests mapped to 379 distinct source timestamps.
Requests followed frame onset by 33.5 ms on average (79.1 ms max).
All 382 source outputs used original timestamps by construction.
Only 24 adjacent in-motion pairs were usable by both methods, matching
the first fixed sample per source frame. On J 41 peak pinky displacement
fell from 115 to 104 px but peak palm normal change rose from 21.7° to
22.9°. On Z 43 peak index displacement rose from 120 to 128 px with peak
palm change near 32.5° for both. Motion and jitter are mixed in these
measures. No clear stability winner.

### Better-lit references before 6B.0.3.4

Repeated the paired test twice per method on J 41/44 and Z 43/45.
Both new clips had 100% usable time and 4/4 usable targets each with both
methods in both passes. Earlier J had 68.7% fixed / 84.0% source coverage,
and earlier Z had 69.0% with either method. Coverage cannot establish
landmark precision or linguistic correctness.

At 1280 × 720, average video rate rose from about 15 to 30 fps. Mean
thumbnail brightness rose from 61 to 143 for J and 60 to 145 for Z.
Background and lighting changed together. J also took 1.32 vs 0.80 s
between targets, Z 1.44 vs 1.29 s. Prefer these conditions for future
captures. Preserve older clips as difficult cases.

On the new clips, 20 Hz vs source yielded 28 vs 41 distinct frame times
for J and 29 vs 44 for Z overlapping T1–T4. Combined full interval time
averaged 11.08 vs 12.31 s per pass. Direct decoding now processes more
images and is not uniformly faster. Consider fidelity and cost separately.

### 6B.0.3.4 · Motion extraction selector

Auto prefers WebCodecs for supported motion clips. Fixed 20 Hz remains
available and static extraction is unchanged. See [workflow](DATA.md#motion-drafts).
Chrome saved and reopened temporary J 40/41/44 and Z 42/43/45 copies
with 58/53/113 and 49/44/104 samples. Tested cancellation, forced fixed
sampling, blocked source selection and automatic compatibility fallback.
198 tests passed. Original library unchanged.

### 6B.0.3.5A · Static timing

Verified a fresh backup of 300 files, rehearsed on a copy and added
fixed timing to 38 static landmark files after checking every timestamp.
The other 262 files matched the backup byte for byte. All 44 drafts
reopened. Recomputed recognition and demo features matched all 38 static
exports. All 44 demonstration links, two legacy links and 14 active
approvals matched their sources or archives. All 198 tests passed.

### 6B.0.3.5B · Source timing migration

Retracked all six references on copies and verified the saved drafts against
the source timestamps. Only their landmarks.json files changed. Videos,
IDs, annotations and metadata matched the 5A backup. Coverage uses the
6B.0.3.3 definition and measures availability, not signing accuracy.

| Role | Clip | Source samples | Usable time | Missing or unreliable targets |
| --- | --- | ---: | ---: | --- |
| Primary | J 44 | 113 | 100% | None |
| Primary | Z 45 | 104 | 100% | None |
| Secondary | J 41 | 53 | 84.0% | T3 (T4 recovered) |
| Secondary | Z 43 | 44 | 69.0% | None |
| Difficult | J 40 | 58 | 64.7% | T2, T3 |
| Difficult | Z 42 | 49 | 43.0% | T4 |

### 6B.0.4.1 · Tracking quality analysis

`analyzeMotionQuality(landmarks, timesMs)` returns per-sample spans, target
statuses and separate elapsed-time summaries for the whole interval and
first through last set mark. Fewer than two marks leave motion undefined
in the UI (the function returns null). The default expects one right hand.
Longest gap combines missing and uncertain tracking until usable tracking
resumes. In the table above, longest gaps in ms were J44 0, Z45 0, J41 128,
Z43 208, J40 208 and Z42 304. All six coverage and target counts matched.
202 tests passed. No recording or UI changes.

### 6B.0.4.2 · Motion diagnostics panel

Tracked motion previews show coverage, usable marks, longest gap and full
interval sample count. With fewer than two marks, coverage and gaps use
the full interval. The slider pauses and seeks only the tracked preview.
Faded areas show context. Crowded labels hide while their ticks remain.
Chrome component checks covered J44, J41, Z43, incomplete marks, collapse,
seeking, 320 px width and static A. All 202 tests passed.

### 6B.0.4.3 · Target reliability cards

After Track, inspect each target before saving or on a reopened draft.
Click a timed card to pause and seek the tracked preview. Unset cards stay
disabled. Chrome checks covered all six references, static A, unset cards,
narrow widths and an unsaved J44 target edit followed by retracking.

### 6B.0.4.3 follow-up · Instant target updates

Motion target edits now reuse the current interval and extraction settings.
Invalid order hides diagnostics and saving until corrected. Changing a
boundary still clears the track. Chrome checks covered all six references,
static A and J44 slot edits, invalid order recovery and a mock save with
updated times and unchanged frame data. The current J41 draft has 52
samples, 85.1% coverage and T3 missing. Earlier comparisons describe
the previous draft.

**Jump to pose** now sits beside **Preview interval** in the editor.
Chrome checks on static A and motion J44 verified paused jumps during
interval playback for Start, End and a target, plus disabled unset marks.

### 6B.0.4.4 · Fingertip paths

Complete and progressive overlays use raw image coordinates between the
first and last marks. Unusable spans break the line. Only usable targets
receive numbered markers. J44 yielded 41 points and Z45 yielded 44, each
in one segment. The revised J41 has four usable targets and a 128 ms gap
between them. Chrome checks covered all six motion references and static A.
205 tests passed. These paths are for inspection, not scoring.

### 6B.0.4.5 · Six-reference review

The user rated the primary Z path perfect and the primary J path pretty
good. Keep both raw paths as the baseline. All six clips passed checks
for target-to-frame alignment and breaks over unreliable tracking. J40,
J41, J44 had 3, 2, 1 segments. Z42, Z43, Z45 had 3, 4, 1 respectively.
Some alternate landmarks put numbered badges across the image edge.
Inset the badge only and point back to the measured location. Canvas
geometry checks passed for six landmarks per clip at 280, 480 and 960 px.
206 tests passed. This review does not establish gesture accuracy.

### 6B.1.1 · Read-only normalization comparison

Opened all six 1280 × 720 sources and used 130 usable samples across
marked segments. No interpolation across gaps. Image x and y were scaled
by width and height respectively. The experimental depth-aware estimate
uses image landmark z times width as a proxy, without assuming metric depth.
For each sample take the root mean square (RMS) of the ten pairwise
distances among wrist and finger bases (0, 5, 9, 13, 17). Use one median
size over the usable samples of each attempt. Subtract the wrist at the
first mark from each 2D point and divide by this size. Keep the existing
local 3D handshape and orientation separately. All six first marks were
usable. Flag an unavailable origin rather than quietly skipping a prefix.

| Clip | Usable samples | Width spread | Depth-aware RMS spread | Median size | T1–2 / T2–3 / T3–4 distances in size units |
| --- | ---: | ---: | ---: | ---: | --- |
| J40 | 9 | 63.0% | 5.4% | 74.6 | — / — / — |
| J41 | 12 | 46.6% | 19.1% | 77.6 | 1.66 / 1.98 / 0.40 |
| J44 | 41 | 44.6% | 14.5% | 71.5 | 1.61 / 2.17 / 2.18 |
| Z42 | 9 | 26.5% | 9.3% | 82.9 | 3.73 / 4.36 / — |
| Z43 | 15 | 22.5% | 13.5% | 88.4 | 3.12 / 3.24 / 2.72 |
| Z45 | 44 | 11.1% | 14.9% | 79.9 | 3.14 / 3.76 / 3.21 |

Distances are endpoint chords, not observed paths through gaps. Spread
is (90th percentile minus 10th percentile) / median within each clip.
Median spreads across clips were 35.5% for 2D palm width, 18.3% for 2D
pairwise RMS, 15.4% for longest 2D palm distance and 14.0% for depth-aware
RMS. Rotating each initial estimated palm rigidly about its vertical axis
in 30° steps from 0° to 150° preserved 3D distances by construction.
Real depth estimates still fluctuate. Keep the longest 2D distance as a
comparison candidate and test other signers and distances before settling.

Synthetic coordinate checks, without rerunning detection:

- Translation (+110, −65 px) changed raw positions by 127.8 px. An initial
  wrist origin removed it but retained a mean per-clip RMS difference of
  50.5 px under uniform scaling by 0.7 or 1.3. With the median size
  divisor, worst RMS difference across scale and translation trials was
  below 1e-12 size units. Depth was scaled along with the image.
- Reducing wrist travel by 25% while keeping the local pose fixed left
  local features unchanged and produced a mean 0.425 size-unit difference
  in the global path. Separately translating each whole hand to make the
  fingertip trace 75% or 125% of its extent preserved both ratios on
  all six clips. These are sensitivity checks, not acceptance thresholds.
- Preserve relative segment proportions and overall extent in hand units.
  Calibrate tolerances separately on labeled attempts, with tracking
  gaps distinguished from motion mistakes. Avoid rescaling each stroke
  to fit the target or imposing these four author marks on every learner.

### 6B.1.1.1 · Open-hand calibration feasibility

Reprocessed all 814 full-video frames in memory with the source tracker.
The user described relaxed open hands before and often after signing.
Search outside T1–last only. Use the first qualifying window on each
side. Do not include the transition or calibration in gesture measurements.
Use the wrist at T1 for the origin, independently of calibration position.

Exploratory checks for these right-hand clips: one usable right hand,
palm normal z at least 0.85, each non-thumb finger base-to-tip distance
at least 87% of its joint chain length, gaps at most 100 ms, RMS size
spread at most 10%, wrist bounding-box diagonal at most 25% of median
size. These gates detect candidates, not verified poses or scoring limits.
Compare the same depth-aware size estimator as 6B.1.1 in both phases.

| Clip | First stable lead-in (s) | Open size | End size | Saved motion size | Open spread |
| --- | --- | ---: | ---: | ---: | ---: |
| J40 | 1.456–1.904 | 98.41 | — | 74.60 | 2.89% |
| J41 | 1.664–2.112 | 98.91 | — | 77.57 | 1.02% |
| J44 | 1.360–1.792 | 88.41 | 88.01 | 71.48 | 4.33% |
| Z42 | — | — | — | 82.90 | — |
| Z43 | 1.328–1.792 | 95.19 | 98.90 | 88.39 | 2.80% |
| Z45 | 1.568–2.000 | 84.16 | 84.37 | 79.86 | 2.01% |

Minimum 400 ms. Five lead-ins and three endings passed. None of the
saved tracks alone supplied a qualifying lead-in. At 500 ms four lead-ins
passed (J44 dropped out), at 750 ms none passed. Z42 had a shorter
candidate at 2240–2512 ms. No need to overwrite tracks or require an ending.
The two primary start/end scales agreed within 0.5%. Motion medians from
the full-video rerun were 71.20 and 79.86 for J44 and Z45. Open windows
were selected for stability, so spread alone cannot prove accuracy.
Distance changes, pose and tracker bias are confounded. No cross-signer
or real distance validation yet.

### 6B.1.2.1 · Shared open-hand detector

`src/openHandCalibration.js` accepts captured frames in timestamp order.
Use a fresh detector per targeted motion attempt, including one per phrase.
The reference helper stops before T1. Both paths use the same first stable
400 ms window, baseline size and readiness reasons. A failed check describes
the current window, not necessarily the entire clip. The calibration pose
is a relaxed open hand for every gesture. Exclude the transition into the
starting handshape and establish movement origin at the gesture itself.

Full-source Chrome replay and incremental input agreed across all six clips.
Z42 had no qualifying hold. Both primary clips calibrated. Real webcam
integration and left-hand validation are pending. No saved schema changes.

### 6B.1.2.2 · Paired scale selection

`estimateMotionScales` in `src/motionScale.js` retains an independent
open-hand baseline and a median across valid usable samples from first
through last mark. Both use the same palm-size and spread definitions.
Provide each track's own dimensions, hand side and attempt-specific
calibration. Resolution or hand changes invalidate that baseline.

`selectMotionScales` returns two fixed scales using one method. Prefer
paired open hands. Otherwise use both motion medians and report why.
If a median is required but missing, withhold both values. Selection
does not alter the locked calibration. Scale availability alone does
not establish sufficient movement coverage for scoring.

Verified all six full-video calibrations and saved track medians against
the 6B.1.1.1 table. Across 36 ordered pairs including self-pairs, 25 used
open hands and all 11 involving Z42 used medians. These checks tested
selection only. 215 tests, lint and build passed. No saved schema changes.

### 6B.1.2.3 · Movement normalization

`normalizeMovement` in `src/motionNormalization.js` uses the wrist visible
at the first gesture mark and the selected fixed divisor. Subtract that
wrist in image coordinates, multiply x by width and y by height, and divide
both by the same hand size. This preserves the image axes and proportions.
Hand-relative depth cannot provide absolute travel toward the camera.
Retain clipped visibility times, original frame timestamps and explicit
gaps. Target slots link to usable samples by index. Missing boundaries
or an unreliable origin prevent normalization.

All 36 pairings passed using saved tracks and the earlier measured calibration
scales. All 130 usable frames and 21 usable targets matched trajectory
extraction. The three other targets stayed unavailable. Synthetic checks
covered camera shift, zoom, shorter wrist travel and missing data. 220 tests,
lint and build passed. No UI or recording changes.

**Proposed reference storage for 6B.4.** After validating the method,
generate versioned derived measurements for trusted motion references.
Reuse saved landmarks for gesture frames and recover calibration from the
source lead-in where needed. Keep one continuous normalized sequence with
target time/index links, gap reasons, origin and both scale estimates.
Record which divisor produced the sequence so a paired fallback can rescale
it without retracking. Tie the export to source, annotation, tracking and
algorithm revisions, and invalidate stale measurements after edits.
Decide the exact schema and backup/reprocessing workflow at that milestone.
Learner attempts remain temporary.

### 6B.1.2.4 · Combined motion measurements

`normalizeMotion` returns the movement sequence with local 3D handshape
and palm axes from the same quality-checked frame. Each usable sample has
21 image-plane movement points and 21 wrist-relative 3D points. Missing
or uncertain samples retain timing and reason with all three channels null.
Target indices still refer to this sequence. The movement-only API remains
available. No storage, UI or scoring changes.

Verified all 36 scale pairings using the previously measured baselines.
Across six references, 130 usable samples and 21 of 24 targets matched
the original track. Reconstructed 3D positions from the local coordinates,
axes and original wrist and palm width within 1e-10 m of tracker output.
This checks numerical consistency only. Synthetic tests separated travel,
rotation and articulation. 223 tests, lint and build passed.

### 6B.1.3.1 · Controlled position and scale checks

Replayed the six full sources for calibration and used saved gesture
tracks. Applied 11 image-coordinate transforms to both phases per clip.
Moved by ±160 px horizontally or ±90 px vertically, zoomed by 0.7 or
1.3 around center, fit to 640×360, 1920×1080 or 960×720 with aspect
ratio preserved, and combined shifts with zoom and resizing. Scaled image
depth consistently with width. World landmarks, times and detections
remained fixed. No simulated cropping, redetection or perspective change.

For each transform, tested all four calibration availability combinations
on the five qualifying clips and the actual fallback on Z42. All 231
comparisons passed (55 open-hand, 176 paired medians). Peak 2D error
across 113,883 landmark comparisons was below 3e-15 hand-size units.
Target links, gaps, local handshape, palm axes and calibration windows
were unchanged. This establishes coordinate consistency only.

Control on the five calibrated clips: applying ±10% apparent scale change
only after calibration changed visible fingertip path length by ±10%.
Do not interpret camera-distance drift as gesture error without evidence.

### 6B.1.3.2 · Real camera variation

Eight new 1280 × 720 source-timed drafts opened with verified video hashes.
All 32 targets and 400 in-motion samples were usable with no tracking gaps.
Full-source replay found opening and closing calibration in all eight.
Conditions follow the user's upload order. No centered repeats were recorded.

| Clip | Condition | Samples | Opening size | Closing change | Raw / median / open path difference (%) |
| --- | --- | ---: | ---: | ---: | --- |
| J46 | Center | 35 | 95.40 | +7.65% | Reference |
| J47 | Near | 40 | 186.31 | −7.87% | 49.2 / 26.1 / 28.1 |
| J48 | Far | 53 | 78.46 | +0.95% | 34.4 / 44.3 / 44.3 |
| J49 | Offset | 32 | 84.65 | +5.71% | 202.1 / 30.2 / 30.6 |
| Z50 | Center | 65 | 87.82 | −2.27% | Reference |
| Z51 | Near | 61 | 154.62 | −6.53% | 68.5 / 32.4 / 32.1 |
| Z52 | Far | 63 | 67.99 | +2.66% | 39.4 / 27.9 / 27.9 |
| Z53 | Offset | 51 | 96.80 | −1.73% | 165.8 / 21.3 / 21.4 |

Resampled pinky (J) and index (Z) paths at 101 equal fractions of traveled
distance per clip. Report RMS point separation divided by RMS displacement
from the centered clip's first fingertip point. These are descriptive
differences, not scores. Mean over six comparisons: raw 93.22%, initial
wrist translation only 47.30%, paired median 30.37%, paired open 30.75%.
Both helped in five of six cases. J48 retained a smaller final upturn.
Mean local handshape RMS separation at the four targets ranged from
0.20–0.48 palm widths for J and 0.08–0.13 for Z. Mean palm rotation
differences ranged from 12–26° for J and 10–16° for Z. Timing, execution,
mark placement and camera effects remain confounded. No scoring cutoffs.

Retain J44/Z45 as primary. Their opening/closing size changes were −0.45%
and +0.25%. Mean calibrated path RMS distance to the other four clips of
the same letter was 0.57 versus 0.80 for J46 and 0.36 versus 0.47 for Z50
in hand-size units. Keep J46/Z50 as centered comparison references.
Revisit same-condition repeats before tuning tolerances.

### 6B.1.4 · Meaningful movement preservation

The user confirmed J44 and Z45 as primary references. Tested the ten
continuous tracks (44–53) with measured opening scales from 6B.1.3.2 and
independently recomputed motion medians. Each clip had six shared edits
and one letter-specific edit. All 140 in-memory comparisons passed at
1e-9 numerical tolerance. These are coordinate perturbations with fixed
detections, not learner attempts or evidence for scoring thresholds.

| Edit | Verified result |
| --- | --- |
| Translate each hand to contract its signing fingertip path around T1 | 75% of original path length |
| Contract Z after T3 | Earlier samples unchanged, final stroke 60% of original |
| Hold J fingertip height after the lowest point | Final upturn removed, horizontal path retained |
| Reverse measured poses in the original time slots | Reversed step vectors and unchanged total length |
| Add vertical sinusoidal detours between target samples | All four target poses unchanged, intermediate deviation about 0.5 calibrated units |
| Rotate the middle fingertip 45° around its last joint in both coordinate planes | Local handshape changed while signing fingertip path and palm axes stayed fixed |
| Roll the palm 30° about the wrist in the image and world planes | Orientation changed 30°, local handshape stayed fixed and fingertip movement changed |
| Stretch timestamps to 150% duration | Same geometry, longer timing |

J48 rose 0.160 calibrated units from the low point at peak and finished
only 0.077 above it. J44 rose and finished 0.270 above it. Evaluate turns
throughout the path rather than relying solely on endpoints.

Additional timing control: doubled the T3–T4 sample interval sequence
by repeating each frame once before the next frame and stretching the
timestamps. Geometry and calibrated path length were unchanged. Median
fallback path lengths varied −1.25% to +1.85% because holds reweight
the size estimate. Keep calibration primary. Revisit before setting
tolerances. For scoring, distinguish related signals to avoid duplicate
penalties, especially fingertip displacement caused by palm rotation.

### 6B.1.5 · Normalization architecture review

Keep the current math and separate channels. The [in-memory contract](NORMALIZATION.md#motion-normalization-contract)
defines inputs, units and readiness limits. Storage remains deferred to 6B.4.

Audit of 14 tracks with motion medians found 530 usable samples, 53 of 56
usable targets and 22 continuous runs. J40 had one isolated point. Of 42
adjacent target pairs, 32 had continuous observations, six had gaps between
usable endpoints and four lacked an endpoint. J41 had a gap between T2
and T3. All three Z43 intervals had gaps. Joining across them would add
148% to the observed index path length in a deliberately naive calculation.

Two marks can resolve to the same image. At exactly 75 ms in a sparse
legacy fixed track, normalization can retain a zero-duration origin while
median estimation skips it. Explicit 20 Hz grids and all 14 WebCodecs
tracks are unaffected. Preserve boundary points for inspection and define
which intervals support timing measurements.

### 6B.1.5.1 · Continuous runs and interval reliability

Implemented [interval analysis](NORMALIZATION.md#continuous-observations-and-target-intervals)
and shared mark-boundary selection. Verified all 22 runs against preview
sample timestamps and all 42 interval classifications against the prior
audit (32 complete, six interrupted, four missing an endpoint). Tests also
cover singletons, repeated times, unset slots, shared frames, unavailable
origins and the exact 75 ms fixed boundary. 226 tests, lint and build passed.

### 6B.2.1 · Displacement and traveled distance

Implemented [distance measurements](NORMALIZATION.md#motion-distances) in memory.
Recalculated all 21 landmarks from saved coordinates for 14 motion-median
and 13 open-hand tracks. All 16,212 numerical and availability checks passed.
With open-hand scaling, J44 pinky displacement was 2.33 versus 6.49 traveled,
and Z45 index displacement was 3.38 versus 9.77 traveled. Both were complete.
Z43 index displacement was 3.24 with 4.75 observed across separate runs.
The full path length remains unknown. These examples are diagnostic only.

### 6B.2.2 · Direction and turns

Checked 21,210 landmark steps across 14 motion-median and 13 open-hand
tracks, including turn comparisons using vector cross and dot products.
Rounded target interval headings in source image degrees were −178, 82, 19
for J44 pinky and −169, 37, −176 for Z45 index.

Across 14 signing fingertips (open hand where available, median for Z42),
short-step exclusion changed the available evidence as follows.

| Minimum length | Headings | Turns | Absolute turns ≥90° |
| --- | ---: | ---: | ---: |
| 0 | 508 | 487 | 37 |
| 0.01 | 497 | 472 | 32 |
| 0.02 | 471 | 434 | 22 |
| 0.05 | 403 | 364 | 12 |

These counts cannot distinguish jitter from genuine turns. Keep the default
at zero and compare candidate turns against marked poses before tuning.

### 6B.2.3 · Turning points and curvature

Checked 28,939 supported angle estimates at spans of 0.25 and 0.5 hand
units across 14 median and 13 open-hand tracks. For comparison with marks,
use open-hand where available and median for Z42. Rank signing fingertip
peaks by absolute angle, then order the strongest two by time.

On Z45 and Z50–53 both peaks were within one sample of the two interior
target samples at both spans. Z42 and Z43 lacked two supported peaks.
On J44 and J46–49 only 3/10 interior marks were within one sample at
0.5 and 0/10 at 0.25. J44 had a late 177° reversal candidate at 0.25
that dropped out of the strongest pair at 0.5. Its cause is unverified.
J40 lacked interior endpoint data and J41 lacked a pair of peaks.
Keep marks independent. Evaluate J as a distributed bend before considering
any automatic suggestions. These are descriptive results on one dataset.

### 6B.2.4 · Movement extent and segment proportions

Checked 1,764 complete landmark ranges across 14 motion-median and 13
open-hand tracks. Aspect ratios and stroke shares agreed between scales.
Stretching timestamps to 150% preserved measurements on identical samples.
Actual speed variation and changes in sampling density remain untested here.
J40–41 and Z42–43 lacked whole gesture bounds and stroke shares.
Any individually complete intervals retained their own measurements.

Open-hand results for complete pinky (J) and index (Z) paths. Shares are
percentages of traveled distance between successive marks, rounded separately.

| Clip | Condition | Width | Height | W/H | Shares (%) |
| --- | --- | ---: | ---: | ---: | --- |
| J44 | Primary | 2.72 | 2.59 | 1.05 | 20.8 / 41.9 / 37.3 |
| J46 | Center | 3.14 | 2.91 | 1.08 | 16.1 / 59.0 / 24.9 |
| J47 | Near | 2.02 | 2.30 | 0.88 | 31.9 / 50.2 / 17.9 |
| J48 | Far | 2.21 | 2.16 | 1.02 | 31.5 / 41.1 / 27.4 |
| J49 | Offset | 2.77 | 2.61 | 1.06 | 23.6 / 56.9 / 19.5 |
| Z45 | Primary | 3.10 | 2.18 | 1.42 | 30.6 / 37.4 / 32.1 |
| Z50 | Center | 3.37 | 2.12 | 1.59 | 31.2 / 39.9 / 29.0 |
| Z51 | Near | 2.70 | 1.39 | 1.95 | 33.6 / 33.7 / 32.7 |
| Z52 | Far | 3.39 | 2.15 | 1.57 | 30.1 / 35.4 / 34.5 |
| Z53 | Offset | 2.33 | 1.81 | 1.29 | 30.4 / 39.6 / 30.0 |

Investigate stroke shares for Z and overall aspect for J. Variation may
include execution, mark placement and jitter. Avoid scoring cutoffs.

### 6B.2.5 · Noise and smoothing investigation

Tools-only replay in tools/motionSmoothing.js. Call compareSmoothing(track,
landmark) with a normalized track and pinky tip 20 for J or index tip 8 for Z.
Replayed 14 median and 13 calibrated tracks with input equality checks.
Report calibrated tracks except Z42 (median). All methods reset at gaps.

| Method | Sharp turns across 14 after holds collapsed | Mean path change on 10 complete clips | Z corners within one sample | J44 / J48 final upward recovery |
| --- | ---: | ---: | ---: | ---: |
| Raw | 37 | 0% | 10/10 | .270 / .160 |
| Hold until .02 units from last accepted point | 31 | −0.32% | 10/10 | .249 / .160 |
| Trailing three samples | 14 | −3.50% | 7/10 | .258 / .110 |
| Adaptive exponential, 80 to 8 ms | 17 | −1.85% | 9/10 | .244 / .141 |

Use the 6B.2.3 strongest pair at span .5. Recovery measures the greatest
rise from a prior low during the final interval. The threshold yielded only
21 adjacent turns ≥90° before collapsing holds. Ten reappeared after skipping
duplicate positions. Fewer turns alone cannot establish noise removal.
Across five Z clips, mean per-stroke population standard deviation of
shares was 1.87, 1.90, 1.84 and 1.86 percentage points respectively.
J aspect ratio spread stayed around .07–.08. No clear consistency gain.

Controlled 20 Hz replay, 41 samples alternating ±.008 units at rest:
apparent travel .640, 0, .213, .205 respectively. For steady ramps of
0.1 / 1 / 5 units per second, mean position lag over the last 21 samples
in ms was raw 0/0/0, threshold 88/0/0, average 50/50/50, adaptive 54/30/<1.
These are synthetic position offsets divided by speed, not webcam latency.
Keep raw authoritative. Carry threshold and adaptive into validation only.

### 6B.2.6 · Controlled trajectory validation

Call validateTrajectory(landmarks, times, selected, letter) in
tools/motionValidation.js for a complete four-mark J or Z. Checked clips
44–53 with both open-hand and motion-median scales. Clips 40–43 separately
retained null whole-path lengths. The following results use open-hand
scales and compare each method with its own original signing fingertip.

| Probe | Raw | Threshold | Adaptive |
| --- | ---: | ---: | ---: |
| 1.5× timestamps, maximum absolute length change | 0% | 0% | 0.47% |
| Periodic ±.008 per axis, mean absolute length change | 0.93% | 1.03% | 0.39% |
| Alternate samples removed except marks, mean length change | −1.46% | −1.31% | −0.86% |
| Reverse coordinates, maximum heading error from 180° | 0° | 0.22° | 1.80° |
| Half J final vertical motion, mean recovery retained | 50% | 49.11% | 49.16% |
| Shorten Z middle stroke 30%, mean share change in percentage points | −7.87 | −7.87 | −7.96 |

Shrinking image coordinates about frame center and calibration by 20%
preserved all 20,370 normalized landmark positions to 1e-9. Removing a
middle observation withheld full length and shares for every method.
Sparse replay shortened raw length up to 6.05% even with marks protected.
These probes isolate geometry and timing. They cannot reproduce tracker
errors from a real change in signing speed, depth or camera frame rate.

Keep raw geometry authoritative. Adaptive remains a candidate for display
because it reduced jitter sensitivity but changed timing-dependent results.
No default filter, scoring thresholds or persistent features introduced.

Proposed next steps, each subject to review:

1. 6B.3.1 audit palm orientation continuity and reliability on J/Z.
2. Continue 6B.3–6B.5 with orientation and timing, reusable measurements
   and validation.

Defer 6B.0.5 and 6B.0.6 until experiments or new clips justify revisiting
format compatibility, lighting, capture speed, preprocessing and defaults.

### Deferred until the full Milestone 6 plan is complete

- [ ] After 6G, investigate initial camera-session calibration across all
  practice modes. Test whether a few guided poses improve person-specific
  hand measurements and tracking readiness enough to justify the setup.
  Keep this separate from the brief open-hand hold before each motion
  attempt. Preserve uninterrupted static Free Practice between letters.

Revisit the Data Preparation layout with the user after hands-on use.
Identify frequently used controls and which video, targets and diagnostics
need to stay visible together without scrolling before rearranging panels.

Schedule a project-wide maintenance review after 6G. Audit data integrity,
links between recordings and derived files, backups, redundant files and
obsolete artifacts. Review findings with the user before removing anything.

### Planned module boundaries

- Recognizer identifies an unknown gesture or reports uncertainty.
- Scorer compares an attempt with a known target and reports differences
  and tracking quality. Targeted practice can call it directly.
- Tutor handles selection, demonstrations, attempts, feedback and review.

Share tracking and measurement code. Keep scoring independent of the UI
so recorded attempts and live practice can use the same evaluation logic.
The standalone motion scorer is future work.

## Agreed direction

Start with J and Z as test cases for targeted live webcam practice. Keep
alphabet Free Practice available. The learner chooses the target, sees a
demonstration, clicks Start, waits three seconds, signs and manually stops.
Begin with feedback after the attempt. Aim for an overall score, specific
feedback and eventually live highlighting. Tune tolerances through testing.
Consider a hands-free start later.

Authors upload one or more human references and freely add as many ordered
target poses as the gesture needs. Preserve full timed tracks. Allow review
and correction of the teaching demonstration. Decide separately how approved
edits affect scoring.

For phrases, let learners choose a meaningful section, a growing sequence
or the whole phrase directly. Keep a complete signed example with marked
ranges so transitions survive. English words need not correspond one-to-one
to ASL signs. Review facial cues, body position, multiple hands and context
before claiming phrase-level correctness. See [Lifeprint on names](https://www.lifeprint.com/asl101/pages-signs/01/you-name.htm)
and [greetings](https://www.lifeprint.com/asl101/pages-signs/h/how-are-you.htm).

## Proposed experiments

Keep timestamped learner hand points in memory for the attempt. No saved
learner video is needed for comparison. Preserve movement relative to the
start alongside wrist-centered handshape and palm orientation.

1. Compare ordered target poses and their relative positions as a baseline.
2. Compare the same attempts with dynamic time warping (DTW), which aligns
   continuous samples in order while allowing speed differences.
3. Test geometric checks for direction, turns and extent. Try a hybrid with
   pose checkpoints and DTW between them if it improves results.
4. Retain learned models as an option when diverse labeled examples exist.

Test slower correct attempts, wrong paths through correct targets, missed
turns, unrelated motion and tracking gaps. Measure false acceptance and
rejection before assigning percentages. Check whether feedback identifies
the actual error. Keep the same test attempts across methods.

## Open questions and results

Decide how to mark an instant versus a hold, exclude button movements,
handle lost tracking, combine references and separate meaningful timing
from natural variation. Measure the tracking cost of temporary video replay.

Tracking experiments are recorded above. Motion scoring experiments have
not started. Record data, method, findings, limitations and
reasons to revisit rejected options here. Summarize completed milestones
in [project progress](PROGRESS.md).
