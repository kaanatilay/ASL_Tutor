"""Run in a fresh Blender 4.5 background process. No source assets imported."""
import bpy, sys, math
from pathlib import Path
from mathutils import Vector, Matrix
root = Path(__file__).resolve().parent
sys.path.insert(0,str(root))
from test_poses import digits, chain, poses, thumb_tests
thumb_review = '--thumb-review' in sys.argv
assert bpy.app.background and not bpy.data.filepath
for folder in ['source','previews']:
    (root/folder).mkdir(exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.unit_settings.scale_length = .001
scene.render.fps = 24
data = bpy.data.armatures.new('Right hand')
rig = bpy.data.objects.new('Right • mechanics',data)
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
rig.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')

def bone(name,start,end,parent=None,z=(0,0,1),deform=True):
    """Keep local Y along the segment. Roll sets the bend plane."""
    b = data.edit_bones.new(name)
    b.head,b.tail = Vector(start),Vector(end)
    b.align_roll(Vector(z))
    b.use_deform = deform
    if parent:
        b.parent = data.edit_bones[parent]
    return name

bone('Wrist',(0,0,0),(0,15,0),deform=False)
bone('Palm',(0,15,0),(0,90,0),'Wrist')
landmarks = ['Wrist']
for n in digits:
    pts,frames,_ = chain(n)
    parent = 'Palm'
    for i,f in enumerate(frames):
        parent = bone(f'{n}_{i+1}',pts[i],pts[i+1],parent,f[:,2])
        landmarks.append(parent)
    landmarks.append(bone(n+'_Tip',pts[-1],pts[-1]+4*f[:,1],parent,f[:,2],False))
bpy.ops.object.mode_set(mode='OBJECT')
data.display_type = 'STICK'
rig.show_in_front = True
for i,name in enumerate(landmarks):
    data.bones[name]['landmark'] = i
bpy.context.view_layer.update()

# Rigid shells reveal segment thickness without simulating skin deformation.
def material(label,rgb):
    m = bpy.data.materials.new(label)
    m.diffuse_color = (*rgb,1)
    return m
shell = material('Phalanges',(.59,.81,.89))
joint = material('Hinges',(.032,.23,.31))
tip = material('Tips',(1,.38,.065))
base = material('Palm',(.12,.38,.47))
def attach(parent,mat):
    """Bone parenting preserves the authored world transform at rest."""
    obj = bpy.context.object
    obj.name = parent+' • '+mat.name
    obj.data.materials.append(mat)
    world = obj.matrix_world.copy()
    obj.parent, obj.parent_type, obj.parent_bone = rig,'BONE',parent
    obj.matrix_world = world
    for face in obj.data.polygons:
        face.use_smooth = True

def ball(parent,p,r,mat):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24,ring_count=16,radius=r,location=p)
    attach(parent,mat)

def rod(parent,a,b,r,mat):
    """Rounded cylindrical proxy between two points."""
    a,b = Vector(a),Vector(b)
    bpy.ops.mesh.primitive_cylinder_add(vertices=32,radius=r,depth=(b-a).length,
        location=(a+b)/2,rotation=(b-a).to_track_quat('Z','Y').to_euler())
    bevel = bpy.context.object.modifiers.new('Soft ends','BEVEL')
    bevel.width,bevel.segments = r*.48,4
    attach(parent,mat)

# Tapered palm block, deliberately separate from the finger volumes.
outline = [(-23,0),(23,0),(34,29),(37,93),(9,100),(-19,96),(-37,85),(-36,44)]
mesh = bpy.data.meshes.new('Palm envelope')
mesh.from_pydata([(x,y,z) for z in [-10,10] for x,y in outline],[],
    [tuple(reversed(range(8))),tuple(range(8,16))]+[(i,(i+1)%8,(i+1)%8+8,i+8) for i in range(8)])
palm = bpy.data.objects.new('Palm block',mesh)
scene.collection.objects.link(palm)
bpy.context.view_layer.objects.active = palm
bevel = palm.modifiers.new('Round','BEVEL')
bevel.width,bevel.segments = 8,6
attach('Palm',base)
palm.modifiers.new('Normals','WEIGHTED_NORMAL')
ball('Wrist',(0,0,0),11,joint)
for n,(_,_,_,radius) in digits.items():
    pts,frames,_ = chain(n)
    for i,f in enumerate(frames):
        parent = f'{n}_{i+1}'
        r = radius*(1-.09*i)
        ball(parent,pts[i],r*.93,joint)
        rod(parent,pts[i]+3*f[:,1],pts[i+1]-3*f[:,1],r,shell)
    ball(n+'_Tip',pts[-1]-3*f[:,1],3,tip)

# Use direct local rotations, with no Blender-only constraint solver at playback.
tests = list(poses())
frames = [1+12*j for j in range(len(tests))]
if thumb_review:
    # Give each bend and release a full second. Preserve the old timeline.
    extra = list(thumb_tests())
    start = frames[-1]
    frames.extend(start+24*(j+1) for j in range(len(extra)))
    tests.extend(extra)
scene.frame_end = frames[-1]
for j,(label,pose) in enumerate(tests):
    frame = frames[j]
    scene.timeline_markers.new(label,frame=frame)
    for n in digits:
        for i,m in enumerate(chain(n,pose.get(n,(0,)*5))[2]):
            b = rig.pose.bones[f'{n}_{i+1}']
            q = Matrix(m.tolist()).to_quaternion()
            q.make_compatible(b.rotation_quaternion)
            b.rotation_quaternion = q
            b.keyframe_insert('rotation_quaternion',frame=frame,group=n)

def check(reflected):
    """Compare Blender-evaluated joints to the design, including reflected world space."""
    rig.scale.x = reflected
    for j,(label,pose) in enumerate(tests):
        scene.frame_set(frames[j])
        assert (rig.matrix_world@rig.pose.bones['Wrist'].head).length < .001
        for n in digits:
            pts,axes,_ = chain(n,pose.get(n,(0,)*5))
            for i,suffix in enumerate(['1','2','3','Tip']):
                b = rig.pose.bones[n+'_'+suffix]
                actual = rig.matrix_world@b.head
                expected = Vector(pts[i])
                expected.x *= reflected
                assert (actual-expected).length < .001,(label,n,i,actual,expected)
                if i<3:
                    assert (b.z_axis-Vector(axes[i][:,2])).length < .001
        if label.startswith('Touch'):
            gap = (rig.pose.bones['Thumb_Tip'].head-rig.pose.bones[label.split()[1]+'_Tip'].head).length
            print(label,round(gap,4),'mm')
            assert gap < .1
check(-1)
check(1)
print('Verified',len(tests),'stops on both sides')
scene.frame_set(277 if thumb_review else 1)
if thumb_review:
    scene.use_preview_range = True
    scene.frame_preview_start,scene.frame_preview_end = start,frames[-1]
bpy.ops.object.select_all(action='DESELECT')
bpy.context.view_layer.objects.active = rig
rig.select_set(True)
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        space = area.spaces.active
        space.region_3d.view_location = (12,94,5)
        space.region_3d.view_distance = 320
        space.region_3d.view_rotation = (1,0,0,0)
        space.region_3d.view_perspective = 'ORTHO'
        space.shading.color_type = 'MATERIAL'
        space.overlay.show_floor = space.overlay.show_axis_x = space.overlay.show_axis_y = False
        space.overlay.show_relationship_lines = False
bpy.context.preferences.filepaths.save_version = 0
filename = 'asl_hand_v2_thumb.blend' if thumb_review else 'asl_hand_v2.blend'
bpy.ops.wm.save_as_mainfile(filepath=str(root/'source'/filename))

# Render only in memory after saving, keeping camera and lights out of the source.
scene.render.engine = 'CYCLES'
scene.cycles.samples = 7
scene.cycles.use_denoising = False
scene.render.resolution_x = scene.render.resolution_y = 480
scene.render.resolution_percentage = 100
scene.render.film_transparent = True
scene.world = bpy.data.worlds.new('Studio')
scene.world.color = (.64,.69,.78)
bpy.ops.object.light_add(type='SUN',rotation=(.55,-.6,0))
bpy.context.object.data.energy = 2.4
bpy.ops.object.camera_add()
cam = scene.camera = bpy.context.object
cam.data.type = 'ORTHO'
cam.data.ortho_scale = 226
cam.data.clip_end = 2000
for j,(label,pose) in enumerate(tests[:-1]):
    if thumb_review and (frames[j]<start or (frames[j]>start and not pose)):
        continue
    scene.frame_set(frames[j])
    for view,direction in enumerate([(0,0,1),(.96,-.32,.65),(0,0,-1),(-1,0,.02)]):
        if view>0 and (thumb_review or j not in [0,8,9,10,12,13,14,15,16]):
            continue
        cam.location = Vector((12,94,18))+Vector(direction)*500
        z = Vector(direction).normalized()
        x = Vector((0,1,0)).cross(z).normalized()
        cam.rotation_euler = Matrix((x,z.cross(x),z)).transposed().to_euler()
        image_name = f'thumb_{frames[j]}.png' if thumb_review else f'{j:02}_{view}.png'
        scene.render.filepath = str(root/'previews'/image_name)
        bpy.ops.render.render(write_still=True)


