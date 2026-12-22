"""Read-only playback regression check. Run against the saved Stage 1C file."""
import bpy, numpy as np
from mathutils.bvhtree import BVHTree
scene=bpy.context.scene
assert scene.name=='Medium' and scene.frame_current==1
window=bpy.context.window
def positions(o):
    mesh=o.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
    a=np.empty(len(mesh.vertices)*3,np.float32)
    mesh.vertices.foreach_get('co',a)
    return a.reshape(-1,3)
def mesh_objects(s):
    return sorted((o for o in s.objects if o.type=='MESH'),key=lambda o:o.name)
hand=mesh_objects(scene)[0]
# Check that linked colors animate identically down to the nail surfaces.
ref={}
for target in [scene]+[s for s in bpy.data.scenes if s!=scene]:
    window.scene=target
    assert len(target.timeline_markers)==28 and target.frame_end==445
    objects=mesh_objects(target)
    assert len(objects)==6 and all(o.material_slots[0].material.name.startswith(target.name) for o in objects)
    for m in target.timeline_markers:
        target.frame_set(m.frame)
        a=np.vstack([positions(o) for o in objects])
        if target==scene:
            ref[m.frame]=a
        else:
            assert np.allclose(ref[m.frame],a,atol=.001)
    print('Verified',target.name,flush=True)
assert np.max(abs(ref[1]-ref[193]))>50
window.scene=scene
scene.frame_set(1)
# Cache face indices once. Sample all animation frames for triangle crossings.
objects=mesh_objects(scene)
faces={o:[tuple(p.vertices) for p in o.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.polygons] for o in objects}
issues={}
for f in range(1,446):
    scene.frame_set(f)
    skin=BVHTree.FromPolygons(positions(hand),faces[hand])
    hits=sum(1 for i,j in skin.overlap(skin) if i<j and set(faces[hand][i]).isdisjoint(faces[hand][j]))
    nails=[o.name for o in objects[1:] if skin.overlap(BVHTree.FromPolygons(positions(o),faces[o]))]
    if hits or nails:
        issues[f]=(hits,nails)
    assert f not in ref or f not in issues,(f,issues.get(f))
print('Transition findings',issues,flush=True)
