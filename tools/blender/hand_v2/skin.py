"""Bind the Stage 1B control cage to the Stage 1A action in a separate file."""
import bpy, sys, numpy as np
from pathlib import Path
from mathutils import Vector,Matrix
from mathutils.bvhtree import BVHTree
root=Path(__file__).resolve().parent
sys.path.insert(0,str(root))
from test_poses import digits,chain,poses,thumb_tests
scene=bpy.context.scene
assert bpy.app.background and Path(bpy.data.filepath).name=='asl_hand_v2_surface.blend'
rig=next(o for o in scene.objects if o.type=='ARMATURE')
# Read just the action via its armature, keeping the approved surface skeleton.
with bpy.data.libraries.load(str(root/'source/asl_hand_v2_thumb.blend')) as (src,dst):
    dst.objects=[n for n in src.objects if n.startswith('Right •')]
source,=dst.objects
for b in source.data.bones:
    assert (rig.data.bones[b.name].head_local-b.head_local).length<.001
anim=rig.animation_data_create()
anim.action=source.animation_data.action
anim.action_slot=source.animation_data.action_slot
bpy.data.objects.remove(source,do_unlink=True)
rig.name='Right hand | movement tests'
stops=dict(zip([1+12*i for i in range(18)]+[229+24*i for i in range(10)],list(poses())+list(thumb_tests())))
assert len(stops)==28 and anim.action.frame_range[:]==(1.,445.)
# Retain the original movement library; adjust only the skinned copy for pad thickness.
def fit(frame,n,angles):
    scene.frame_set(frame)
    for i,delta in enumerate(chain(n,angles)[2]):
        bone=rig.pose.bones[f'{n}_{i+1}']
        q=Matrix(delta.tolist()).to_quaternion()
        q.make_compatible(bone.rotation_quaternion)
        bone.rotation_quaternion=q
        bone.keyframe_insert('rotation_quaternion',frame=frame,group=n)
for n,angle in zip(list(digits)[1:],[2,1,0,-.5]):
    fit(97,n,(-2,-3,-2,angle-digits[n][2],0))
for f in (49,193):
    fit(f,'Pinky',(73,100,45,0,0))
fit(421,'Thumb',(53,30,27,72,-53))
# A small opening at the base knuckle allows for the rounded pads in opposition.
for f in (169,181):
    n=list(stops[f][1])[1]
    a=list(stops[f][1][n])
    a[0]-=.55
    fit(f,n,a)
# Lift the thumb away from the pinky before folding the fingers. Keep it
# clear of the index while opening the fist. These keys are between stops.
fit(182,'Pinky',list(stops[181][1]['Pinky']-np.array([.55,0,0,0,0])))
for f in (186,200):
    for n in list(digits)[1:]:
        fit(f,n,(73 if n=='Pinky' else 78,100,45,0,0))
    fit(f,'Thumb',(61,9,7,56,-47))
scene.frame_set(1)
models=[o for o in scene.objects if o.type=='MESH']
hand=next(o for o in models if o.name.startswith('01'))
assert len(hand.data.vertices)==2136
rest={n:chain(n)[:2] for n in digits}

def ramp(t):
    """Clamped linear falloff avoids an abrupt switch inside tightly bent joints."""
    return min(1,max(0,.5+.5*t))

def weights(v):
    """Ring IDs follow model.py. Never bleed distal weights into adjoining fingers."""
    p=v.co
    idx=v.index
    if idx>=520 and not 536<=idx<552:
        # Thumb has one extra saddle ring between the first two shaft rings.
        j=max(0,(idx-536)//320)
        n=list(digits)[j]
        pts,axes=rest[n]
        w=digits[n][3]
        fractions=[]
        for k in (1,2):
            d=p-Vector(pts[k])
            inside=d.dot(Vector(axes[k][:,2]))/w
            width=(1.32 if k==1 else .97)*w*(1+.28*inside)
            fractions.append(ramp(d.dot(Vector(axes[k][:,1]))/width))
        a,b=fractions
        return {n+'_1':1-a,n+'_2':a-b,n+'_3':b}
    if 536<=idx<552:
        # Blend into the thumb pad, protecting the index side of the web.
        amount=min(.9,max(.075,.73+.015*(p.x-44)-.008*(p.y-40)+.023*p.z))
        return {'Palm':1-amount,'Thumb_1':amount}
    if idx<431:
        amount=1.0*ramp((p.x-14)/26)*ramp((78-p.y)/47)*ramp((p.y-10)/22)*ramp((p.z+14)/24)
        if p.y>70 and p.x>29:
            amount+=.13*ramp((p.z-6)/6)
        return {'Palm':1-amount,'Thumb_1':amount}
    # Shared web and raised knuckle loops split influence between nearest rays.
    values={}
    for n in list(digits)[1:]:
        base=Vector(rest[n][0][0])
        side=abs(p.x-base.x)
        support=ramp((10-side)/12)
        values[n+'_1']=support*ramp((p.y-base.y+(2 if n=="Pinky" else 11))/21)
    if p.x>6 and p.y<98:
        values['Thumb_1']=.36*ramp((p.x-23)/15)*ramp((95-p.y)/16)
    total=sum(values.values())
    if total>1:
        return {n:x/total for n,x in values.items()}
    return {**values,'Palm':1-total}

# Mesh data and group indices are shared by the six material variants.
for obj in models:
    if obj==hand:
        groups={b.name:obj.vertex_groups.new(name=b.name) for b in rig.data.bones if b.use_deform}
        for v in obj.data.vertices:
            values=weights(v)
            assert abs(sum(values.values())-1)<1e-5 and min(values.values())>=0
            for name,value in values.items():
                if value>0:
                    groups[name].add([v.index],float(value),'REPLACE')
    else:
        # Rigid nail plates inherit only the last segment rotation.
        obj.vertex_groups.new(name=obj.name.split()[0]+'_3').add(list(range(len(obj.data.vertices))),1,'REPLACE')

for target in bpy.data.scenes:
    if target!=scene:
        target.collection.objects.link(rig)
    rig.hide_render=True
    rig.hide_set(True,view_layer=target.view_layers[0])
    target.frame_start,target.frame_end=1,445
    target.render.fps=24
    target.sync_mode='NONE'
    for f,(label,_) in stops.items():
        target.timeline_markers.new(label,frame=f)
    for obj in target.objects:
        if obj.type!='MESH':
            continue
        assert obj.vertex_groups
        # Subdivide before linear skinning so the evaluated weights match an export.
        mod=obj.modifiers.new('Linear skin','ARMATURE')
        mod.object=rig
        mod.use_deform_preserve_volume=False
        obj.parent=rig
    target.frame_set(1)

def geometry(o):
    """Capture actual evaluated Blender geometry, including subdivision."""
    mesh=o.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
    coords=np.empty(len(mesh.vertices)*3,dtype=np.float32)
    mesh.vertices.foreach_get('co',coords)
    return coords.reshape(-1,3),[tuple(p.vertices) for p in mesh.polygons]

def inspect():
    """Report intersecting nonadjacent faces and nail penetration per stop."""
    basis,_=geometry(hand)
    for f,(label,pose) in stops.items():
        if not pose:
            continue
        scene.frame_set(f)
        points,faces=geometry(hand)
        tree=BVHTree.FromPolygons(points,faces)
        hits=[i for i,j in tree.overlap(tree) if i<j and set(faces[i]).isdisjoint(faces[j])]
        nails=[]
        for obj in models:
            if obj!=hand:
                nail=BVHTree.FromPolygons(*geometry(obj))
                if nail.overlap(tree):
                    nails.append(obj.name)
        if f in [25,97,181,421,193] and '--details' in sys.argv:
            pairs=[(i,j) for i,j in tree.overlap(tree) if i<j and set(faces[i]).isdisjoint(faces[j])]
            for i,j in pairs[::max(1,len(pairs)//6)]:
                print(f,np.round(basis[faces[i][0]]),np.round(basis[faces[j][0]]))
        centers=np.array([points[faces[i][0]] for i in hits])
        print('CHECK',f,label,len(hits),np.round(centers.mean(axis=0)) if hits else '',nails,flush=True)
if '--transition' in sys.argv:
    stops={f:(str(f),True) for f in range(181,206)}
    inspect()
if '--check' in sys.argv:
    inspect()

def previews():
    """Use a temporary studio after saving the editable model."""
    out=root/'previews/skin'
    out.mkdir(exist_ok=True)
    def angle(direction):
        z=Vector(direction).normalized()
        x=Vector((0,1,0)).cross(z).normalized()
        return Matrix((x,z.cross(x),z)).transposed().to_euler()
    bpy.ops.object.camera_add()
    cam=scene.camera=bpy.context.object
    cam.data.type='ORTHO'
    cam.data.ortho_scale=246
    cam.data.clip_end=2000
    scene.world=bpy.data.worlds.new('Fill')
    scene.world.color=(.39,.42,.52)
    for direction,power in [((-.6,.7,-1),2.45),((1,.45,.8),2.2),((-.6,-.2,.5),.52)]:
        bpy.ops.object.light_add(type='SUN',rotation=angle(direction))
        bpy.context.object.data.energy=power
        bpy.context.object.data.angle=.30
    scene.render.engine='CYCLES'
    scene.cycles.samples=3
    scene.cycles.use_denoising=True
    scene.render.resolution_x=scene.render.resolution_y=360
    scene.render.resolution_percentage=100
    scene.render.film_transparent=True
    for f in [181,421,193,13,97,145,109,121,277,373,1,25,37,49,157,169]:
        scene.frame_set(f)
        for view,d in enumerate([(0,0,1),(.94,-.14,.52),(0,0,-1)]):
            if view and f not in [181,193,145,421,13]:
                continue
            cam.location=Vector((16,81,16))+Vector(d).normalized()*480
            cam.rotation_euler=angle(d)
            scene.render.filepath=str(out/f'{f}_{view}.png')
            bpy.ops.render.render(write_still=True)
# Start on the palm. Playback spans the original rig and the thumb review.
for target in bpy.data.scenes:
    target.frame_set(1)
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        area.spaces.active.region_3d.view_rotation=(1,0,0,0)
if '--save' in sys.argv:
    bpy.ops.wm.save_as_mainfile(filepath=str(root/'source/asl_hand_v2_skinned.blend'))
if '--render' in sys.argv:
    previews()

























