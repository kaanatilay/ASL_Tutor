# Offline recognition benchmark · 4A.2

Run `npm run benchmark` from the project root with dependencies installed and
the local recording library restored. No browser, camera or network is needed.
Use this check before live testing changes to normalization, matching or timing.

## What the command tests

1. Read static drafts under `data/recordings/<letter>/<recording ID>/`.
   Skip J/Z and drafts without features. Verify source SHA-256, IDs and timing.
   Invalid or incompatible inputs stop the run with the failing ID.
2. Recalculate target samples and vectors from saved landmarks in memory for
   both test and reference sides. Report differences from saved feature vectors.
   The command never writes to the library or runs MediaPipe on the videos.
3. Hold out each recording once. Exclude all copies of its source hash across
   all letters. Skip the fold if its intended letter has no independent example.
4. **Target** ranks the short annotated pose against the remaining library.
   Report the nearest letter before acceptance, best and runner-up distances,
   rejection flags and distances to individual same-letter references.
5. **Replay** starts tracking and confirmation from scratch for each clip.
   Use saved timestamps (currently 20 Hz), hand-presence checks, rolling
   normalization and confirmation. Run the diagnostic pose matcher through
   the same timing rules separately. Score raw decisions before display smoothing.
   No simulated camera cost or rendering delay is included.

A replay hit is at least one correct confirmation in the full interval.
A clip can contain both a hit and a wrong confirmation. First hit times start
at the annotation boundary and include the approach to the pose. Frame counts
include transitions. Unavailable covers tracking loss, collection and missing
measurements. Inspect the state changes for details.

## Local reports

- `data/derived/benchmark/baseline.json` is created only on the first run.
  Back it up with the library. Both reports stay outside Git.
- `data/derived/benchmark/latest.json` is replaced each run. `changes` compares
  with the baseline, including per-recording target and replay changes.
  A different input fingerprint or report schema disables comparison.
  For a new baseline, archive the existing baseline separately first.
- `results.joints` and `results.pose` each include target and replay tables.
  In `matrix`, rows are intended letters, columns are decisions and missing
  cells mean zero. `nearestMatrix` counts the closest raw letter before gating.
  `folds` holds the per-recording evidence, excluded IDs and replay changes.
  `manifest` identifies input hashes and whether rebuilt vectors match disk.

## First baseline · 2026-12-18

38 unique source files, 18 letters, no skipped folds. All rebuilt vectors
matched the saved vectors. Both methods used the existing Free Practice limits.

| Metric | Normalized joints | Pose summary |
| --- | ---: | ---: |
| Target ranked first | 37/38 | 38/38 |
| Target accepted correctly | 24/38 | 20/38 |
| Target accepted incorrectly | 0 | 0 |
| Target unsure | 14 | 18 |
| Replay clips with a correct confirmation | 28/38 | 28/38 |
| Replay clips with a wrong confirmation | 0 | 0 |

Joint targets rejected C, D, G, H, P and Q. Q rec-00035 ranked P first
and rejected it. Compare H rec-00017 against the two other H takes and
review the Q pair. Estimated palm widths vary across takes. Inspect source
pose, landmark quality and normalization separately before attributing cause.

These are development comparisons within a small library. A held-out source
can share a signer with other examples. Most letters have only one remaining
reference per fold. Keep independent signers and unknown gestures for later
validation. See [current rules](NORMALIZATION.md) and [progress](PROGRESS.md).

## Scale analysis

Stage 4B.1 · 2026-12-18

Read-only analysis of 228 target samples and 3,473 valid single-right-hand
frames with handedness score ≥0.8 across 38 recordings. Compare the distance
from landmark 5 to 17 with the mean of the four distances from the wrist
to landmarks 5, 9, 13 and 17. Use 3D world points for both.

| Median of per-clip target means | H/P/Q (8 takes) | Other letters (30 takes) |
| --- | ---: | ---: |
| Estimated width | 39.4 mm | 69.2 mm |
| Mean wrist-to-knuckle distance | 88.8 mm | 93.4 mm |

All eight narrowest target widths were H/P/Q. Across their full intervals,
standard deviation divided by mean ranged from 15–49% for width and 3–12%
for wrist-to-knuckle distance. Full clips include motion. Across all 38 clips,
median width variation was 2.5% and length variation 3.3%. The alternative
is worth testing rather than assuming it will help every pose.

For each same-letter pair of mean joint vectors a and b, divide the squared
difference of their Euclidean lengths by the squared distance between them.
This magnitude component contributed 89–96% of squared mismatch for H,
68% for Q and 8–22% for P. Vector length also depends on articulation.
This decomposition cannot isolate tracking error or prove a scaling fix.
In C, thumb landmarks 1–4 contributed 64% of squared distance.

## Temporary normalization experiments

Stage 4B.2 · Reviewed 2026-12-19. These results came from in-memory experiments.
`npm run benchmark` still runs the active width-based recipe. No alternative
code, converted reference files or candidate reports were saved.

Each row uses the same 38 held-out sources. Only the remaining references
supplied scale conversions and standard segment lengths. The same transformation
was applied to both sides. Entries are counts out of 38. The pose matcher is
diagnostic. A replay hit requires at least one correct confirmation in the clip.

| Scale and segment treatment | Joint targets | Joint replay hits | Pose targets | Pose replay hits |
| --- | ---: | ---: | ---: | ---: |
| Current palm width | 24 | 28 | 20 | 28 |
| Mean wrist-to-knuckle length | 29 | 32 | 25 | 28 |
| Equal width and length blend | 28 | 31 | 25 | 29 |
| Median of five calibrated measures | 29 | 32 | 25 | 27 |
| Stability-weighted width and length | 26 | 31 | 25 | 29 |
| Width plus standard segments | 24 | 30 | 24 | 30 |
| Length plus standard segments | 31 | 33 | 25 | 29 |
| Equal blend plus standard segments | 29 | 32 | 25 | 30 |

Length used the mean of four wrist-to-knuckle distances, multiplied by the
median width-to-length ratio from reference target samples. The five-measure
median used width and four individually calibrated distances. The adaptive
blend weighted width and length by inverse relative variance over the preceding
400 ms, adding 0.02² to each variance. Standardization replaced 15 finger
segment lengths with their reference medians while keeping directions and bases.

Length accepted all three H targets and two of three P targets. Adding standard
segments also accepted both G targets, but lost one Q replay hit relative to
length alone. Neither approach accepted the two marked Q targets. No method
confirmed a wrong letter in this set. The median distance to the nearest wrong
letter also fell from 0.353 to 0.297 with length plus standard segments.
The unchanged numeric cutoff therefore needs independent validation.

For the next aggregation experiment, holding out one take leaves just one
same-letter example for 16 of 18 letters. Only H and P retain two. Separate
labeled evaluation inputs would let us compare averaging against the full
reference bank. Keep this baseline intact for regression checks.
