# ASL Tutor hand assets

**Current hand** · [V2 source and rebuild instructions](hand_v2/README.md).
Open [asl_hand_v2_web.blend](hand_v2/source/asl_hand_v2_web.blend) in Blender
4.5 LTS for the refined, animated hand. The web viewer loads
[the V2 GLB](../../public/models/asl_hand_v2.glb) and
[its six material presets](../../public/models/asl_hand_v2.colors.json).

V1 established finger bends, thumb tracking, wrist placement, two-hand display
and calibration. V2 replaces the prototype mesh and rig and adds explicit tip
markers, finger spread, a short forearm and adjustable colors. Live mirror and
recorded demonstrations share the same V2 model.

The original [GLB](../../public/models/ASLTutor_hand_model_clean.glb) and
prototype scripts remain for comparison. The older rig has different thumb
geometry and reflection assumptions. For the matching V1 viewer and instructions,
inspect commit `a6442ba` in Git. The app has no V1 selector.

See [project progress](../../docs/PROGRESS.md) for performance results,
known limitations and the next milestone.
