"""Export a single animated hand and write Blender references for Three.js."""
import bpy,json,numpy as np
from pathlib import Path
from mathutils import Matrix
root=Path(__file__).resolve().parent
out=root.parents[2]/'public/models'
ref=root/'verification'
ref.mkdir(exist_ok=True)
scene=bpy.context.scene
assert bpy.app.background and scene.name=='Medium' and Path(bpy.data.filepath).name=='asl_hand_v2_web.blend'
rig=next(o for o in scene.objects if o.type=='ARMATURE')
meshes=sorted([o for o in scene.objects if o.type=='MESH'],key=lambda o:o.name)
assert len(meshes)==6
# Read Blender's linear colors directly. Keep nail tints and finish independent.
def surface(mat):
    shader=mat.node_tree.nodes.get('Principled BSDF')
    return dict(linearRGB=list(shader.inputs['Base Color'].default_value[:3]),
                roughness=shader.inputs['Roughness'].default_value)
palette={name:{'Skin':surface(bpy.data.materials[name]),'Nails':surface(bpy.data.materials[name+' nails'])}
         for name in ('Light','Medium','Brown','Deep','White','Yellow')}
colors=dict(default='Medium',presets=palette)
(out/'asl_hand_v2.colors.json').write_text(json.dumps(colors,indent=2)+'\n')
# Store evaluated vertices and joint frames in Blender millimeters, before export.
frames=sorted(m.frame for m in scene.timeline_markers)
data=dict(frames=frames,fps=scene.render.fps,bones={},counts={})
for b in rig.data.bones:
    data['bones'][b.name]=dict(parent=b.parent.name if b.parent else None,landmark=b.get('landmark'),poses=[])
with (ref/'positions.bin').open('wb') as stream:
    for frame in frames:
        scene.frame_set(frame)
        graph=bpy.context.evaluated_depsgraph_get()
        for obj in meshes:
            mesh=obj.evaluated_get(graph).data
            data['counts'][obj.name]=len(mesh.vertices)
            xyz=np.empty(len(mesh.vertices)*3,dtype='<f4')
            mesh.vertices.foreach_get('co',xyz)
            xyz.tofile(stream)
        for bone in rig.pose.bones:
            data['bones'][bone.name]['poses'].append([list(row) for row in bone.matrix])
(ref/'reference.json').write_text(json.dumps(data))
scene.frame_set(1)
# Standard Three.js skinning allows four bone influences. Fit affected vertices
# against the original motion instead of simply dropping the smallest weight.
from itertools import combinations
hand=meshes[0]
hand.data=hand.data.copy()
bpy.context.view_layer.objects.active=hand
bpy.ops.object.modifier_apply(modifier=hand.modifiers[0].name)
transforms={n:np.array(b['poses'])@np.linalg.inv(np.array(rig.data.bones[n].matrix_local))
            for n,b in data['bones'].items()}
changed=0
for v in hand.data.vertices:
    entries=[(hand.vertex_groups[g.group],g.weight) for g in v.groups if g.weight>0]
    if len(entries)<=4:
        continue
    # Each column is this vertex's trajectory if driven entirely by one bone.
    xyz=np.array([*v.co,1])
    paths=np.stack([(transforms[g.name]@xyz)[:,:3].ravel() for g,w in entries],axis=1)
    target=paths@np.array([w for g,w in entries])
    best=float('inf')
    for subset in combinations(range(len(entries)),4):
        block=paths[:,subset]
        # Eliminate the last coefficient to enforce a sum of one.
        first=np.linalg.lstsq(block[:,:3]-block[:,3:],target-block[:,3],rcond=1e-6)[0]
        fitted=np.r_[first,1-first.sum()]
        fitted=np.maximum(0,fitted)
        fitted/=fitted.sum()
        err=np.linalg.norm((block@fitted-target).reshape(-1,3),axis=1).max()
        if err<best:
            best=err
            solution=dict(zip(subset,fitted))
    for i,(group,_) in enumerate(entries):
        group.add([v.index],float(solution.get(i,0)),'REPLACE')
    changed+=1
print('Fitted vertices',changed,flush=True)
# Use a meter conversion above the rig to preserve bone-local rotation conventions.
bpy.ops.object.select_all(action='DESELECT')
rig.hide_set(False)
rig.hide_render=False
unit=bpy.data.objects.new('Millimeters',None)
scene.collection.objects.link(unit)
unit.scale=(.001,)*3
rig.parent=unit
rig.name='ASL_Right'
for obj in [unit,rig]+meshes:
    obj.select_set(True)
for i,obj in enumerate(meshes):
    obj.active_material.name='Nails' if i else 'Skin'
    obj.name='Nail_'+obj.name.split()[0] if i else 'Hand'
bpy.context.view_layer.objects.active=rig
bpy.context.view_layer.update()
# Apply subdivision before skinning. Preserve nondeforming tip markers and wrist.
result=bpy.ops.export_scene.gltf(filepath=str(out/'asl_hand_v2.glb'),export_format='GLB',
    use_selection=True,export_apply=True,export_extras=True,export_yup=True,
    export_def_bones=False,export_leaf_bone=False,export_influence_nb=4,
    export_all_influences=False,export_skins=True,export_animations=True,
    export_animation_mode='SCENE',export_frame_range=True,export_frame_step=1,
    export_anim_slide_to_zero=True,export_force_sampling=True,export_optimize_animation_size=False)
assert 'FINISHED' in result


