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
5. In **Demonstrations**, turn the letter wheel and choose a reference. The recommendation
   prefers fewer excluded samples, more usable samples and then less palm
   variation. It cannot judge whether the sign is correct. **Create demo** runs
   the local generator. Use **Target pose** on both players to compare the
   recording and generated hand. Their clocks are independent.
6. Under **Gesture adjustments**, select a region on the illustrated hand or
   use the hand part menu. Green marks the selected region and dots indicate
   manual adjustments. Choose a finger preset or turn the palm
   around its upright axis. An edit pauses the hand at the target. **Play**
   resumes the loop. Use the individual **Auto** controls or **Reset to Auto**
   to restore the generated settings. The detected relationships describe
   the source. Choose a thumb placement or a fingertip to aim for. **Under
   fingers** exposes the exit gap and tip exposure controls. The percentage
   blends two calibrated reaches, so zero still leaves the thumb in the gap.
   Contact and exit presets coordinate the relevant automatic fingers.
   Explicit finger choices take priority and can prevent contact. **Reset
   thumb** preserves manual finger and palm edits. Check for gaps or overlaps
   throughout playback, especially when combining manual controls.
   **Finger curl** moves the selected finger between straight and folded.
   **Sideways movement** is a percentage of the lateral adjustment, with
   knuckle turn taking over as spread fades. **Fine adjustments** shows
   joint angles in degrees. Fine offsets persist when moving either main
   slider and can prevent full extension or closure until reset. **Reset
   angles** clears those offsets only. Changing the preset clears that
   finger's slider settings. Green guides show each movement against a
   gray reference. Fine guides isolate the selected joint. Spread fades
   as the base closes, even if the stored angle stays the same. Inspect
   the 3D playback for overlaps before approval. Guides do not test contact.
   **Finger spacing** and **Closure strength** are relative to the active
   pose. Their centers restore the original spacing and bend. Closure keeps
   straight fingers extended. The contact finger stays anchored unless you
   explicitly override its state. Tucked fingers have a smaller adjustment
   range to preserve the thumb exit. Relaxing or widening an outside fist
   gives the thumb additional clearance.
7. **Save draft** stores one editable snapshot per letter in
   `data/demonstrations/<letter>/draft.json`. Selecting a letter automatically
   restores its saved reference, motion and adjustments. Use **Load draft**
   to return to that snapshot after selecting a different recording. Discard keeps the last save.
   Changing letters or leaving with changes prompts you first. If the source
   is missing or outdated, the saved motion is still available for viewing.
   Back up both recordings and demonstrations together. Saving replaces the
   previous draft and does not approve or publish it. Existing Tutor
   playback and prior recording approvals remain available.

8. Choose **Approve demo** after saving and reviewing the draft. The local
   server copies its exact animation and settings into `approved.json` and
   a numbered archive, starting with `versions/v001.json`. Use **Preview approved demo** to
   inspect the active version independently. Later draft edits stay private
   to the editor. Confirm replacement to create another numbered version.
   Practice loads the latest approved animation when you select a letter.
   Reopen the letter after a replacement. Without an approved animation,
   Practice falls back to the built-in animation or a reviewed recording.
   Recorded demo remains selectable separately. History restoration is a future step.
   Back up the entire demonstrations folder, including versions.

Expand **Save draft files** or **Approval files** to check the next write.
**Local demo files** shows the current files between actions. Creating a
preview alone writes nothing. Reload references if another tab changed the
version history. The recording tree includes automatic demo measurements
when available and the counter used to reserve a new recording ID.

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
  demo-features.json
~~~

| Entry | What it preserves |
| --- | --- |
| `source.<extension>` | Original video bytes. The extension follows the uploaded file. |
| `metadata.json` | ID, letter, source SHA-256 fingerprint, original name, size and duration. |
| `annotation.json` | Letter, interval boundaries and optional target in milliseconds, plus draft review status. |
| `landmarks.json` | Tracker settings and timed frames, including missing hands, image and world points and handedness scores. |
| `features.json` | Optional versioned static features, target samples, exclusions and both matching vectors. |
| `demo-features.json` | Automatically derived hand shape, orientation, proximity and approach timing for a usable static target. |
| `.asl-recording-counter.json` | Library-wide numeric ID counter. IDs can have gaps. Preserve existing IDs when moving files. |
| `.demo-<letter>.json` | Legacy recording approval pointer. Practice can replay a reviewed 3D recording if its revision still matches. Generated approvals are stored separately. |

### Generated demonstrations and backups

The local [demo storage adapter](../tools/demoDraftStorage.js) keeps generated
motion separate from the source recordings. For example, after the first
approval of a letter the folder contains these files.

~~~text
data/demonstrations/D/
  draft.json
  approved.json
  versions/
    v001.json
~~~

| File | Purpose |
| --- | --- |
| `draft.json` | One editable snapshot. Contains the original generated pose, adjustments, resulting animation, source ID and revisions, model, generator and extraction versions. |
| `approved.json` | Active, self-contained copy of the reviewed motion and settings. Practice requests only the animation and version. |
| `versions/vNNN.json` | Numbered archive written before switching the active copy. Occupied numbers are skipped. The interface does not yet restore past versions. |

These schema version 1 records target `asl_hand_v2`. The generator version
is `v2-static-motion-v1`. The browser renders the motion instructions without
a new video export. Approval preserves the animation even if later edits
or missing source files prevent reproducing it from the original recording.
A changed source requires review before saving or approving a new motion.
If a file is unreadable or a different tab saved first, check the files and
reload references before trying again.

For a portable local backup, finish any pending saves and copy both
`data/recordings/` and `data/demonstrations/` in full, including hidden files
and history. Restore them under the same relative paths in a compatible
checkout. Keep recording IDs intact. Run `npm run demo:features` for a
read-only measurement audit, then compare a known approved letter in
Practice with **Preview approved demo**. The audit checks measurements
only. Regenerating them cannot reconstruct manual edits or approval history.

### Demo measurements

Saving a tracked draft runs [demo extraction](../src/demoFeatures.js) even
when the separate recognition export is off. Incomplete drafts and motion
letters J and Z can still be saved. Saving without a usable static target
removes a previous demo measurement file. Approval and playback are separate.

Run `npm run demo:features` to audit the local library without writing.
Use `npm run demo:features -- --write` to create missing files or replace
outdated demo measurements. Run the audit again to verify. The tool checks
video identity, annotations and tracking before regenerating. Invalid inputs
are reported and left untouched. Keep manual edits outside this derived file.

The static-demo-v1 format contains one key pose and one hand in arrays
reserved for future sequences and additional hands. The source revision
covers parsed metadata, annotation and landmarks. Bump the extraction version
when changing the recipe. Finger order is index through pinky. Thumb gaps
are palm widths, and the nearest tip is a suggestion, not proof of contact.
Approach distances are hundredths of a palm width in thumb-to-pinky order.
Times are milliseconds relative to the target. A null halfway time means
there was insufficient travel or no sustained crossing. The estimated palm
yaw is in radians, and finger bends and fan angles are in degrees.

### Generating a draft animation

After checking that the recording's demo features are current, pass the parsed
file to [generateDemo](../src/demoGenerator.js). The function returns plain
JSON-compatible data in memory. It does not save a draft or approve playback.

~~~js
const draft = generateDemo(features)
const sample = createGesturePlayer(draft.animation, fingers, thumb, thumbRestPosition)
sample(1.8) // Seconds from the start of the five-second teaching cycle.
~~~

The draft includes its source revision, generator version, inferred
relationships, review hints and V2 animation instructions. A measured fallback
keeps individual joint estimates when a calibrated hand shape does not match.
Treat every result as a candidate for visual review. Proximity and handedness
confidence cannot guarantee intended contact or collision-free motion.

The [player](../src/gestureAnimation.js) takes V2 joint records containing
each bone and its original local rotation. Keep the original thumb position
when changing drafts on one loaded rig. Apply `animation.yawRad` as a viewing
angle in the renderer. Sampling sets joint transforms only. Practice uses
`createGesturePlayer` for approved definitions and `createGesture` for
built-in fallbacks. A reviewed recording uses a separate playback path.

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
  recording root including hidden files and the generated demonstrations
  folder outside Git. Local recordings, demonstrations, derived data and
  datasets are ignored. A Git push does not back them up.
- Preserve source permissions, consent and review status separately when
  collecting examples. Check redistribution rights before publishing media.
  Keep evaluation takes separate from the reference bank and exclude duplicates.
- Performance exports contain aggregate timings and counts. The separate
  recognition test exports per-update decisions and reference identifiers.
  Neither replaces labeled evaluation or stores webcam video.
