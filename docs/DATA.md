# ASL Tutor recording workflow

See [project progress](PROGRESS.md) for milestones and
[normalization and matching](NORMALIZATION.md) for the current feature recipe.
The earlier selected-target experiments are preserved in Git at `885911c`.

## Local setup

Run `npm ci` on a fresh checkout, then `npm run dev`. The local Vite plugin
in [localRecordingStorage.js](../tools/localRecordingStorage.js) handles draft
storage, vocabulary loading and demonstration approvals. A static production
build does not include the private library or those development endpoints.
MediaPipe downloads its runtime and model. Tracking runs in the browser.

## Prepare a recording

1. In **Data preparation → Recordings**, upload a video or choose **Open draft**
   and select its recording ID folder in a browser supporting folder selection.
2. Choose the letter, mark the start and end, and place Target pose inside the
   interval for a static example. Preview the interval, track it and check the
   skeleton, hand side and timing. The start is inclusive and the end exclusive.
3. Generate features for a static pose and review usable samples and exclusions.
   Save the draft. A draft can exist without features. It needs compatible
   features to participate in Free Practice.
4. Reopen a saved draft to verify the clip and marks. Return to Practice and
   enable Free Practice to refresh the local vocabulary. Use just the right
   hand for recognition. The 3D viewer can mirror either hand or both.
5. In **Demonstrations**, review the source and 3D playback together. Check
   play, pause, scrubbing, Target pose and the thumb and fingertip positions.
   Approve the intended demonstration version. Selecting an available letter
   in the Tutor plays its approved interval. Return to Live mirror to resume.

## Files and identity

Example layout under `data/recordings/` for a saved static example:

~~~text
.asl-recording-counter.json
.demo-A.json
A/rec-00001/
  source.mp4
  metadata.json
  annotation.json
  landmarks.json
  features.json
~~~

| Entry | What it preserves |
| --- | --- |
| `source.<extension>` | Original video bytes. The extension follows the uploaded file. |
| `metadata.json` | ID, letter, source SHA-256 fingerprint, original name, size and duration. |
| `annotation.json` | Letter, interval boundaries and optional target in milliseconds, plus draft review status. |
| `landmarks.json` | Tracker settings and timed frames, including missing hands, image and world points and handedness scores. |
| `features.json` | Optional versioned static features, target samples, exclusions and both matching vectors. |
| `.asl-recording-counter.json` | Library-wide numeric ID counter. IDs can have gaps. Preserve existing IDs when moving files. |
| `.demo-<letter>.json` | Optional approval pointer with recording ID, revision and video or 3D version. A changed revision needs review again. |

[Draft handling](../src/recordingDraft.js) ties files to one recording and
source fingerprint. The tracker samples the saved interval at 20 Hz in
[intervalTracking.js](../src/intervalTracking.js). Live tracking has its own
schedule. The two paths share landmark conventions and normalization.
Keep timing, original coordinates and palm orientation for future motion work.

## Validation and privacy

- Free Practice checks matching IDs, letters, hashes, interval, target, feature
  versions, right-hand samples and finite vectors. Inspect skipped drafts before
  regenerating features. Demo approval and recognition eligibility are separate.
- Keep original clips, marks and timed tracks together. Back up the entire
  recording root including hidden files outside Git. Local recordings, derived
  data and datasets are ignored. A Git push does not back them up.
- Preserve source permissions, consent and review status separately when
  collecting examples. Check redistribution rights before publishing media.
  Keep evaluation takes separate from the reference bank and exclude duplicates.
- Performance exports contain aggregate timings and counts. The separate
  recognition test exports per-update decisions and reference identifiers.
  Neither replaces labeled evaluation or stores webcam video.
