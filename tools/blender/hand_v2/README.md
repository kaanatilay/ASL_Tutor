# ASL Tutor V2 right hand

The active source is [asl_hand_v2_web.blend](source/asl_hand_v2_web.blend). Use the Medium scene and play frames 1–445. For a web export from this source, skip to [GLB export](#glb-export). The stages below describe the Blender build sequence. The performance milestones are in [project progress](../../../docs/PROGRESS.md).

## Stage 1A | Skeleton

Open source/asl_hand_v2.blend in Blender 4.5.4. The dark joints and pale cylinders are rigid guides parented to bones. The orange caps end at the fingertip markers. Click the overlapping circles in the viewport header to toggle overlays. Orbit with the middle mouse button. Use the current frame field on the timeline to inspect each stop. Intermediate motion is interpolation between tests, with no collision correction.

| Frames | Review |
| --- | --- |
| 1, 205 | Relaxed open hand and reset. Look for a gentle fan and small resting bends. |
| 13, 25, 37, 49 | Index through pinky. The other digits should stay still. |
| 61, 73, 85 | Index base, middle and end hinge alone. Watch from the side. |
| 97, 109 | Together and spread. Check alignment, crossing and gaps. |
| 121, 133 | Hook and thumb opening away from palm. |
| 145, 157, 169, 181 | Thumb meets index through pinky. Orbit to inspect reach and approach angle. |
| 193 | Fist. Look for thumb clearance outside curled fingers. |

## Rig contract

One scene unit represents one millimeter. Wrist at origin, Palm fixed beneath Wrist. +Y runs toward fingers, +X toward thumb, +Z out of the palm. This right palm viewed from +Z has the thumb on screen right. The old asset places it on negative X. The viewer maps this difference in [liveHandRig.js](../../../src/liveHandRig.js).

Bone heads carry a landmark property. Wrist is 0. Thumb, Index, Middle, Ring and Pinky start at 1, 5, 9, 13 and 17. Each block maps to _1, _2, _3 and _Tip in order. Palm is an internal frame. Tip heads are the endpoints, never use their short display tails.

Finger local +Y follows each segment, +X rotation curls, base Z rotation spreads (positive toward -X in the unbent frame). Apply spread then curl relative to rest. Thumb base spread Z, lift X and roll Y are composed in its pre-roll frame. A fixed -105 degree roll orients its two downstream X hinges. Convert the base delta by conjugating with that roll as in test_poses.chain. Direct local quaternions drive the bones. No runtime constraints or thumb translation. Design angles are provisional, not measured anatomical limits.

test_poses.py computes positions and rotations. The contact search adjusts both digits to minimize tip distance and favor opposing directions. It does not infer pad twist from tracking. build_rig.py checks Blender poses against those positions, reflects the rig across X, repeats the checks and restores positive scale. Reflection only tests skeleton geometry. The separate skin and export checks below do not establish ASL accuracy.

## Rebuild

Run from the project root in PowerShell. Save manual edits under another name first. This regenerates the source file and numbered previews. Generated previews and review sheets stay local. Preview suffixes 0 through 3 mean palm, oblique, back and side.

~~~powershell
& 'C:\Program Files\Blender Foundation\Blender 4.5\blender.exe' -b --factory-startup --python-exit-code 1 -P tools/blender/hand_v2/build_rig.py
~~~


## Thumb review

Append `-- --thumb-review` to the build command to generate source/asl_hand_v2_thumb.blend separately. It opens at frame 277 and loops 205–445. Clear the preview range with Alt+P over the timeline to replay the whole sequence.

Inspect 229 (base lift), 277 (middle hinge +50 degrees), 325 (end hinge +55 degrees), 373 (both +50 degrees) and 421 (fold). Each trial returns to rest 24 frames later. These are visual test angles, not tracking limits.

## Stage 1B | Rest surface

Open source/asl_hand_v2_surface.blend. Use the Scene selector near the upper right (Medium) for Light, Medium, Brown, Deep, White and Yellow. All share editable mesh data. Edit Mode changes propagate, but object transforms and modifiers are per scene. Medium is the working scene with the hidden rig. In that scene use Alt+H and enable overlays to inspect the bones. No animation or skin binding is present. Compare the five nails, spacing between digits, thumb saddle, palm thickness and short wrist extension with previews/surface.

Run the following from the project root to regenerate the surface file and individual images. Save manual edits separately first. The two labeled sheets are snapshots. The script reads the thumb review skeleton and verifies closed surfaces, self-intersections, nail clearance, joint containment and tip distances at rest. It leaves the original animation files alone.

~~~powershell
& 'C:\Program Files\Blender Foundation\Blender 4.5\blender.exe' -b --factory-startup --python-exit-code 1 -P tools/blender/hand_v2/model.py
~~~

## Stage 1C | Animated surface

Open source/asl_hand_v2_skinned.blend and press Space over the hand. Each of the six scenes uses the same armature and action from frame 1 through 445 at 24 fps. The skeleton is hidden. To inspect it in the active scene, enable overlays and press Alt+H. Each color scene can retain its own playhead position.

The Stage 1A frame tables still apply. In particular compare 13 and 49 (individual curls), 97 and 109 (spacing), 145 through 181 (opposition every 12 frames), 193 (fist), 277 (thumb middle), 325 (thumb end), 373 (both), 421 (fold) and 445 (rest). Orbit at 181 and 421 to judge the crease and narrowing near the thumb web. Check the fist for knuckle shape and space between the thumb and curled fingers.

The script reads the surface file and appends the action through the diagnostic thumb rig. It uses the exact vertex ordering from model.py. Reassess the ring ranges if the surface topology changes. Each nail follows its last finger bone rigidly. Smooth subdivision precedes linear armature deformation. The lower wrist follows Palm through the hierarchy. The forearm is a short visual extension, not an independent tracked limb.

The skinned copy adjusts finger spacing at 97, pinky curl at 49 and 193, ring and pinky contact at 169 and 181, and the fold at 421 for pad thickness. Extra keys at 182, 186 and 200 separate the fingers during the transition. These are designed motion tests, not validated ASL or recorded tracking. Some subdivided vertices have five influences. At export compare four-influence normalization with the Blender result before accepting a browser asset.

Rebuild from the repository root after saving manual changes separately. The first command replaces the skinned copy and regenerates individual PNGs. The second opens the saved output read-only and compares all named poses in six scenes, then checks nonadjacent skin face crossings and nail-to-skin intersections at integer frames in Medium. The labeled sheet in previews/skin is a review snapshot.

~~~powershell
& 'C:\Program Files\Blender Foundation\Blender 4.5\blender.exe' -b --factory-startup --python-exit-code 1 tools/blender/hand_v2/source/asl_hand_v2_surface.blend -P tools/blender/hand_v2/skin.py -- --check --save --render
& 'C:\Program Files\Blender Foundation\Blender 4.5\blender.exe' -b --factory-startup --python-exit-code 1 tools/blender/hand_v2/source/asl_hand_v2_skinned.blend -P tools/blender/hand_v2/verify_skin.py
~~~

## Refined thumb web

From the project root, apply the reviewed weight adjustment to the skinned source. This writes the separate web source. Compare frames 181, 193 and 421. Save manual edits separately before rebuilding.

~~~powershell
New-Item -ItemType Directory -Force tools/blender/hand_v2/previews | Out-Null
& 'C:/Program Files/Blender Foundation/Blender 4.5/blender.exe' -b --factory-startup --python-exit-code 1 tools/blender/hand_v2/source/asl_hand_v2_skinned.blend -P tools/blender/hand_v2/refine_web.py -- save render
~~~

## GLB export

The approved input is source/asl_hand_v2_web.blend. The app uses this V2 export for live and recorded poses. Rebuild from the repository root with Blender 4.5.4 and project dependencies installed. The exporter writes public/models/asl_hand_v2.glb and public/models/asl_hand_v2.colors.json. It refreshes ignored Blender verification data locally. It never saves the input file.

~~~powershell
& 'C:\Program Files\Blender Foundation\Blender 4.5\blender.exe' -b --factory-startup -t 8 --python-exit-code 1 tools/blender/hand_v2/source/asl_hand_v2_web.blend -P tools/blender/hand_v2/export_hand.py
node tools/blender/hand_v2/verify-export.mjs
node tools/blender/hand_v2/verify-export.mjs --browser
~~~

The last command serves only the test resources on a temporary loopback port and starts headless Chrome with a separate temporary profile. Set CHROME_PATH for a different executable. It compares with Blender and checks that six material combinations produce six distinct WebGL outputs. It does not load the Tutor UI or use the webcam.

### Asset contract

- One right hand from the Medium scene, with one Hand mesh and five Nail_ meshes. Keep Skin and Nails as separate named materials. The sidecar default is Medium. Each preset stores linearRGB and roughness for both roles. Use material.color.fromArray(settings.linearRGB) directly without sRGB conversion. Clone materials per independently customizable hand. The viewer preserves the two material roles.
- Millimeters scales the rig by 0.001 so world distances are meters. Bone-local lengths are millimeters. Use the Wrist head for placement. The authored thumb is on positive Blender X. Check the viewer reflection mapping against both tracked hands.
- Wrist (0) → Palm → five digit chains. Each has _1, _2, _3 and _Tip. Thumb 1–4, Index 5–8, Middle 9–12, Ring 13–16 and Pinky 17–20. Read bone.userData.landmark and the _Tip node position instead of estimating lengths. Local finger X curls, base Z spreads. Use the rolled thumb frame described above.
- Selected objects only, Y-up GLB, custom properties, all bones including nondeforming markers, no extra leaf bones. Subdivision before linear skinning. Four normalized influences. The exporter fits 140 vertices with more influences against the 28 Blender poses. One scene animation sampled at 24 fps on frames 1–445, starting at zero seconds. Direct quaternion keys require no constraint solver in Three.js. The viewer leaves the embedded test animation stopped and drives the bones directly.
- Verification checks rest and all 28 named poses, including curl, spread and opposition. Maximum component difference in joint positions was 0.000044 mm. Maximum surface error was 0.931 mm on frame 37, with RMS 0.0054 mm. The 1 mm comparison threshold is a local engineering check. Unseen poses and between-frame collisions in Three.js remain unverified.
