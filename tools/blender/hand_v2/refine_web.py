"""Stage 1C weight-only comparison. Run from the original skinned file."""
import bpy, sys
from pathlib import Path
from mathutils import Matrix,Vector
from mathutils.bvhtree import BVHTree
from math import exp
root=Path(__file__).resolve().parent
assert bpy.app.background and Path(bpy.data.filepath).name=='asl_hand_v2_skinned.blend'
s=bpy.context.scene
hand=next(o for o in s.objects if o.name.startswith('01'))
assert len(hand.data.vertices)==2136
args=sys.argv[sys.argv.index('--')+1:]
out=root/'previews/web'
out.mkdir(exist_ok=True)
def blend(t):
    """Smoothly fade a local correction at the edge of the affected area."""
    t=min(1,max(0,t))
    return t*t*(3-2*t)

def refine():
    """Rebalance the back of the thumb web while retaining inner fold support."""
    groups=hand.vertex_groups
    for v in hand.data.vertices[:520]:
        x,y,z=v.co
        weights={groups[g.group].name:g.weight for g in v.groups}
        thumb=weights.get('Thumb_1',0)
        index=weights.get('Index_1',0)
        # Keep more of the dorsal palm stationary as the thumb crosses it.
        mask=blend((y-18)/42)*blend((x-8)/20)*blend((5-z)/11)
        release=thumb*mask*.83
        # Bring the outside of the index root along with its first segment.
        follow=max(0,.59-index)*blend((x-29)/9)*blend((y-88)/13)*blend((108-y)/6)*blend((8-z)/8)
        if not (release or follow):
            continue
        if release:
            groups['Thumb_1'].add([v.index],thumb-release,'REPLACE')
        if follow:
            groups['Index_1'].add([v.index],index+follow,'REPLACE')
        palm=weights.get('Palm',0)+release-follow
        assert palm>=0
        groups['Palm'].add([v.index],palm,'REPLACE')
    hand.data.update()
    bpy.context.view_layer.update()

def check():
    """Screen the most demanding poses before the full playback test."""
    for f in (13,97,145,157,169,181,186,193,198,199,200,421):
        s.frame_set(f)
        mesh=hand.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
        faces=[tuple(p.vertices) for p in mesh.polygons]
        tree=BVHTree.FromPolygons([v.co[:] for v in mesh.vertices],faces)
        hits=[i for i,j in tree.overlap(tree) if i<j and set(faces[i]).isdisjoint(faces[j])]
        print('TEST',f,len(hits),[tuple(round(x) for x in mesh.polygons[i].center) for i in hits[:1]],flush=True)
    s.frame_set(1)

def render(label):
    """Recreate the supplied back and side views with fixed lights and framing."""
    if not s.camera:
        bpy.ops.object.camera_add()
        s.camera=bpy.context.object
        s.camera.data.type='ORTHO'
        s.camera.data.ortho_scale=257
        s.camera.data.clip_end=1500
        s.world=bpy.data.worlds.new('Fill')
        s.world.color=(.5,.55,.65)
        for d,energy in [((1,1,-1),1.8),((.3,-1,-.4),1.2),((-1,0,.7),1.1)]:
            bpy.ops.object.light_add(type='SUN',rotation=Vector(d).to_track_quat('Z','Y').to_euler())
            bpy.context.object.data.energy=energy
            bpy.context.object.data.angle=.38
        s.render.engine='CYCLES'
        s.cycles.samples=3
        s.cycles.use_denoising=True
        s.render.resolution_x,s.render.resolution_y=600,460
        s.render.resolution_percentage=100
        s.render.film_transparent=True
    for f,d in [(181,(1,.1,-.76)),(193,(.82,.78,-1)),(421,(.92,.48,-1))]:
        s.frame_set(f)
        z=Vector(d).normalized()
        x=Vector((0,-1,0)).lerp(Vector((.72,-1,0)),.31 if f==181 else 1)
        y=z.cross(x).normalized()
        s.camera.location=Vector((4,58 if f==193 else 67,12))+z*500
        s.camera.rotation_euler=Matrix((y.cross(z),y,z)).transposed().to_euler()
        s.render.filepath=str(out/f'{label}_{f}.png')
        bpy.ops.render.render(write_still=True)
if 'before' in args:
    render('before')
else:
    refine()
    check()
    if 'save' in args:
        bpy.ops.wm.save_as_mainfile(filepath=str(root/'source/asl_hand_v2_web.blend'))
    if 'render' in args:
        render('after')



