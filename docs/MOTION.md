# Motion practice design notes

## Milestone 6 roadmap (6B.0.4.2 accepted · 6B.0.4.3 proposed)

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

Proposed next steps, each subject to review:

1. 6B.0.4.3 add numbered cards below the timeline with time, status and
   reason. Selecting a marked card pauses and seeks the tracked preview.
   Keep unset slots visible and inactive. Verify against J44, J41, Z43
   and an incomplete draft. Follow with
   complete and progressive fingertip paths (.4), then six-clip review (.5).
2. Continue 6B.1–6B.5 with normalization, trajectories, orientation and
   timing, reusable measurements and validation.

Defer 6B.0.5 and 6B.0.6 until experiments or new clips justify revisiting
format compatibility, lighting, capture speed, preprocessing and defaults.

### Deferred until the full Milestone 6 plan is complete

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
