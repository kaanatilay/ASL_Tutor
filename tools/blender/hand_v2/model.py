"""Stage 1B. Loft a connected right hand using the approved rest skeleton (mm)."""
import bpy, bmesh, sys
from pathlib import Path
from math import pi, sin, cos, exp
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
import numpy as np
root = Path(__file__).resolve().parent
sys.path.insert(0,str(root))
from test_poses import chain, digits, rotation
assert bpy.app.background and not bpy.data.filepath
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.unit_settings.scale_length = .001
# Link no geometry or animation from the diagnostic model.
with bpy.data.libraries.load(str(root/'source/asl_hand_v2_thumb.blend')) as (src,dst):
    dst.objects = [s for s in src.objects if s.startswith('Right •')]
rig, = dst.objects
scene.collection.objects.link(rig)
rig.animation_data_clear()
for b in rig.pose.bones:
    b.matrix_basis = Matrix.Identity(4)
rig.name = 'Right hand | rest skeleton'
rig.hide_set(True)
bpy.context.view_layer.update()

verts,faces = [],[]
def point(p):
    verts.append(Vector(p))
    return len(verts)-1

def bridge(a,b,skip=()):
    """Connect matching rings. Omit a palm patch for the thumb."""
    assert len(a)==len(b)
    for i in range(len(a)):
        j=(i+1)%len(a)
        if i not in skip:
            faces.append((a[i],a[j],b[j],b[i]))

def cap(loop):
    faces.append(tuple(loop))

def finish(name):
    """Recalculate outward normals and retain an editable subdivision cage."""
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(verts,[],faces)
    bm=bmesh.new()
    bm.from_mesh(mesh)
    # Discard unused interior samples from the thumb opening.
    bmesh.ops.delete(bm,geom=[v for v in bm.verts if not v.link_edges],context="VERTS")
    bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
    assert all(e.is_manifold for e in bm.edges)
    bm.to_mesh(mesh)
    bm.free()
    obj=bpy.data.objects.new(name,mesh)
    scene.collection.objects.link(obj)
    for poly in mesh.polygons:
        poly.use_smooth=True
    sub=obj.modifiers.new('Smooth contours','SUBSURF')
    sub.levels=sub.render_levels=2
    verts.clear()
    faces.clear()
    return obj

# Each palm row has 16 intervals across the back and front plus four on each edge.
# Cross sections narrow at the wrist and rise into the pads on the palm side.
rows=[]
def palm_row(y,w,d,shift=0):
    ring=[]
    for i in range(40):
        side=i//20
        j=i%20
        u=min(j,16)/8-1
        if side: u=-u
        x=shift+w*u
        z=(1 if side else -1)*d*(1-.22*u*u)
        if j>16:
            angle=(j-16)*pi/4
            x=shift+(1 if not side else -1)*(w+4.3*sin(angle))
            z*=cos(angle)
        # Arch the palm and build volume over the thumb and little finger pads.
        fullness=exp(-((y-39)/31)**2)
        z+=fullness*(2.3*u*u+1.5*u)
        if side and j<=16:
            z+=fullness*(10*exp(-((u-.59)/.39)**2)+5*exp(-((u+.72)/.38)**2)-2.7)
        ring.append(point((x,y,z)))
    return ring

for y,w,d,shift in [(-68,30,21,-1),(-67,31,22,-1),(-64,31,22,-1),
                     (-38,28,19,0),(-12,25,16,0),(0,25,15,0),
                     (12,28,15,0),(26,31,15,0),(43,34,14,0),
                     (59,35,13,0),(73,35,12,0)]:
    row=palm_row(y,w,d,shift)
    if rows:
        bridge(rows[-1],row,range(16,20) if 7<=len(rows)<=10 else ())
    else:
        cap(row[::-1])
    rows.append(row)

# Raise the back above each knuckle. The scalloped rim separates into four
# loops which share a short bridge down the center of each finger web.
order=['Pinky','Ring','Middle','Index']
boundaries=[-40,-21,-1,19,40]
rim_y=[92,99,106,107,101]
def rim(knuckle):
    ring=[]
    for i in range(40):
        front=i>=20
        j=i%20
        k=min(j,16)
        if front: k=16-k
        group=min(3,k//4)
        t=k/4-group
        x=boundaries[group]*(1-t)+boundaries[group+1]*t
        y=rim_y[group]*(1-t)+rim_y[group+1]*t
        z0=np.interp(k,[0,2,6,10,14,16],[5,4,1,0,1,2])
        bump=sin(pi*t)**2
        if knuckle:
            y=74+(y-74)*.54
            x*=.91
            depth=9.8+3.6*bump
        else:
            depth=6.5+3.6*bump
        z=(1 if front else -1)*depth
        if j>16:
            x+=(1 if not front else -1)*sin((j-16)*pi/4)*(3 if knuckle else 1.8)
            z*=cos((j-16)*pi/4)
        ring.append(point((x,y,z+z0)))
    return ring

knuckles=rim(True)
edge=rim(False)
bridge(rows[-1],knuckles)
bridge(knuckles,edge)
webs=[edge[0:1]+edge[39:35:-1]]
for k in (4,8,12):
    a,b=edge[k],edge[36-k]
    webs.append([a]+[point(verts[a].lerp(verts[b],i/4)+Vector((0,-3*sin(i*pi/4),0))) for i in (1,2,3)]+[b])
webs.append(edge[16:21])
loops={}
for i,n in enumerate(order):
    k=4*i
    loops[n]=edge[k:k+4]+webs[i+1][:-1]+edge[32-k:36-k]+webs[i][:0:-1]

# The thumb emerges from a 4 by 4 opening in the radial side of the palm.
opening=rows[6][16:20]+[r[20] for r in rows[6:10]]+rows[10][20:16:-1]+[r[16] for r in rows[10:6:-1]]
def section(n,segment,distance,radius,depth):
    """Elliptical sections follow the three rest axes with a slightly flatter nail side."""
    pts,frames,_=chain(n)
    f=frames[segment]
    center=pts[segment]+distance*f[:,1]
    ring=[]
    for i in range(16):
        a=(i-6)*pi/8
        z=sin(a)
        # Keep the sides smooth while lightly indenting the flexion lines.
        at_joint=(segment==0 and distance==digits[n][1][0]) or (segment==1 and distance==digits[n][1][1])
        crease=(.86 if z>0 else .54)*z**6 if at_joint else 0
        arc=.65*cos(a)**2 if at_joint else 0
        ring.append(point(center+arc*f[:,1]+radius*cos(a)*f[:,0]+
                          (depth-crease)*z*(1 if z>0 else .92)*f[:,2]))
    return ring

for n,(_,lengths,_,r) in digits.items():
    a,b,c=lengths
    if n=='Thumb':
        first=section(n,0,28,13.8,14)
        # Match roll to the aperture by minimizing total bridge length.
        candidates=[q[i:]+q[:i] for q in (opening,opening[::-1]) for i in range(16)]
        loop=min(candidates,key=lambda l: sum((verts[u]-verts[v]).length_squared for u,v in zip(l,first)))
        # Broaden the thumb saddle toward the index and build a rounded thenar pad.
        saddle=[]
        for u,v in zip(loop,first):
            mid=verts[u].lerp(verts[v],.46)
            mid.y+=max(0,mid.y-50)*.44
            mid.z+=max(0,mid.z-6)*.12
            saddle.append(point(mid))
        bridge(loop,saddle)
        bridge(saddle,first)
        prev=first
    else:
        prev=loops[n]
        first=section(n,0,17,r*1.05,r*1.11)
        bridge(prev,first)
        prev=first
    # Support rings either side of each hinge, then taper to a padded fingertip.
    for seg,s,w,h in [(0,a-8,1,1),(0,a-3,1.025,1.04),(0,a-.95,1.04,1.06),(0,a,1.045,1.06),(1,.95,1.04,1.06),
                      (1,3,1.01,1),(1,7,.945,.94),(1,b-5,.87,.87),
                      (1,b-2,.91,.93),(1,b-.9,.92,.94),(1,b,.92,.94),(2,.9,.92,.94),(2,2,.89,.89),
                      (2,c*.34,.855,.86),(2,c*.59,.84,.85),(2,c*.78,.77,.74),
                      (2,c*.91,.58,.51),(2,c*.978,.32,.26),(2,c,.12,.1)]:
        ring=section(n,seg,s,r*w,r*h)
        bridge(prev,ring)
        prev=ring
    cap(prev)
# Relax the palm-side saddle across neighboring rows, keeping all hinges fixed.
neighbors=[set() for p in verts]
for face in faces:
    for i,a in enumerate(face):
        neighbors[a].update((face[i-1],face[(i+1)%len(face)]))
for _ in range(4):
    relaxed=verts.copy()
    for i,p in enumerate(verts):
        amount=.56*exp(-((p.x-36)/14)**2-((p.y-48)/22)**2)
        if neighbors[i] and amount>.02 and p.z>5:
            avg=sum((verts[j] for j in neighbors[i]),Vector())/len(neighbors[i])
            relaxed[i]=p.lerp(avg,amount)
    verts=relaxed
hand=finish('01 | Hand and forearm')
bpy.context.view_layer.update()

def validate(obj):
    """Reject open seams and non-neighboring face intersections after subdivision."""
    graph=bpy.context.evaluated_depsgraph_get()
    bm=bmesh.new()
    bm.from_object(obj,graph)
    tree=BVHTree.FromBMesh(bm)
    bm.faces.ensure_lookup_table()
    hits=[(i,j) for i,j in tree.overlap(tree) if i<j and
          not set(bm.faces[i].verts).intersection(bm.faces[j].verts)]
    print('CHECK',obj.name,len(bm.faces),'faces',len(hits),'intersections',
          [bm.faces[i].calc_center_median() for i,j in hits[:3]])
    assert not hits and all(e.is_manifold for e in bm.edges)
    bm.free()
    return tree

skin=validate(hand)
# Cast rays toward each fingertip to fit slightly domed nail plates.
# Their rounded borders sit just above the surface, with a thin closed underside.
nails=[]
for n,(_,lengths,_,r) in digits.items():
    pts,frames,_=chain(n)
    f=frames[-1]
    # Turn the thumb plate toward the back while retaining the approved hinge axes.
    if n=='Thumb':
        f=f@rotation(1,48)
    normal=Vector(-f[:,2])
    origin=Vector(pts[-1]-f[:,1]*lengths[-1]*.435)
    def nail_point(x,y,h):
        p=origin+Vector(f[:,0])*x+Vector(f[:,1])*y
        hit=skin.ray_cast(p+normal*14,-normal,16)[0]
        assert hit is not None
        return point(hit+normal*h)
    grids=[]
    for top in [False,True]:
        grid=[]
        for j in range(11):
            v=j/5-1
            row=[]
            for i in range(11):
                u=i/5-1
                x=u*r*.575*(1-.12*v**4)
                y=v*lengths[-1]*.295*(1-.16*u**4)
                row.append(nail_point(x,y,.38+.28*(1-v*v)*(1-u*u) if top else .18))
                if i and j:
                    faces.append((grid[j-1][i-1],grid[j-1][i],row[i],row[i-1]))
            grid.append(row)
        grids.append(grid[0][:-1]+[a[-1] for a in grid[:-1]]+grid[-1][:0:-1]+[a[0] for a in grid[:0:-1]])
    bridge(*grids)
    nail=finish(n+' | nail')
    nail.modifiers[0].levels=nail.modifiers[0].render_levels=1
    nails.append(nail)
    assert not validate(nail).overlap(skin),n
    # The three interior articulation centers should lie inside the skin.
    for p in pts[:3]:
        hit,no,_,dist=skin.find_nearest(Vector(p))
        assert (Vector(p)-hit).dot(no)<0,(n,p)
    print('CHECK tip',n,skin.find_nearest(Vector(pts[-1]))[-1])


# Linked mesh data keeps the six viewing scenes identical as the shape changes.
# Object-level materials let the scene selector swap skin and nail tones together.
palette={'Light':'F2C5A0','Medium':'C98B59','Brown':'925434','Deep':'543326',
         'White':'FFFFFF','Yellow':'FFD90F'}
def material(label,rgb,roughness):
    mat=bpy.data.materials.new(label)
    mat.diffuse_color=(*rgb,1)
    mat.use_nodes=True
    shader=mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value=mat.diffuse_color
    shader.inputs['Roughness'].default_value=roughness
    shader.inputs['Specular IOR Level'].default_value=.28
    return mat

def preset(label):
    rgb=np.array([int(palette[label][i:i+2],16)/255 for i in (0,2,4)])
    rgb=np.where(rgb<=.04045,rgb/12.92,((rgb+.055)/1.055)**2.4)
    nail_rgb=rgb*.82+np.array([1,.61,.51])*.18
    if label in ('White','Yellow'):
        nail_rgb=rgb*.92+.08
    return material(label,rgb,.57),material(label+' nails',nail_rgb,.37)

models=[hand]+nails
scenes={}
for label in ['Medium','Light','Brown','Deep','White','Yellow']:
    target=scene if label=='Medium' else bpy.data.scenes.new(label)
    target.name=label
    target.unit_settings.system='METRIC'
    target.unit_settings.scale_length=.001
    scenes[label]=target
    mats=preset(label)
    for original in models:
        obj=original
        if target!=scene:
            obj=original.copy()
            target.collection.objects.link(obj)
        else:
            obj.data.materials.append(None)
        obj.material_slots[0].link='OBJECT'
        obj.material_slots[0].material=mats[int(original!=hand)]

# Save a clean back view with the fingertips and short forearm visible.
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':
        space=area.spaces.active
        space.region_3d.view_location=(24,64,6)
        space.region_3d.view_distance=420
        space.region_3d.view_rotation=(0,0,1,0)
        space.region_3d.view_perspective='ORTHO'
        space.shading.color_type='MATERIAL'
        space.shading.light='STUDIO'
        space.overlay.show_overlays=False
bpy.context.view_layer.objects.active=hand
bpy.context.view_layer.update()
if '--quick' not in sys.argv:
    bpy.ops.wm.save_as_mainfile(filepath=str(root/'source/asl_hand_v2_surface.blend'))

# Studio setup is temporary. The saved file contains only the model and rest rig.
out=root/'previews/surface'
out.mkdir(exist_ok=True)
def camera_angle(direction):
    z=Vector(direction).normalized()
    x=Vector((0,1,0)).cross(z).normalized()
    return Matrix((x,z.cross(x),z)).transposed().to_euler()
bpy.ops.object.camera_add()
cam=bpy.context.object
cam.data.type='ORTHO'
cam.data.ortho_scale=296
cam.data.clip_end=2000
world=bpy.data.worlds.new('Soft fill')
world.color=(.38,.42,.52)
lights=[]
for direction,power in [((-.6,.7,-1),2.45),((1,.45,.8),2.2),((-.6,-.2,.5),.52)]:
    bpy.ops.object.light_add(type='SUN',rotation=camera_angle(direction))
    lamp=bpy.context.object
    lamp.data.energy=power
    lamp.data.angle=.30
    lights.append(lamp)

for label in (['Medium'] if '--quick' in sys.argv else palette):
    target=scenes[label]
    if target!=scene:
        for o in [cam]+lights:
            target.collection.objects.link(o)
    target.camera=cam
    target.world=world
    target.render.engine='CYCLES'
    target.cycles.samples=6
    target.cycles.use_denoising=True
    target.render.resolution_x=480
    target.render.resolution_y=720
    target.render.resolution_percentage=100
    target.render.film_transparent=True
    views={'back':(0,0,-1)}
    if label=='Medium':
        views.update(palm=(0,0,1),angle=(.82,-.23,.68),side=(-1,0,.03))
    for view,direction in views.items():
        cam.location=Vector((24,64,7))+Vector(direction).normalized()*500
        cam.rotation_euler=camera_angle(direction)
        target.render.filepath=str(out/f'{label}_{view}.png')
        bpy.ops.render.render(scene=target.name,write_still=True)


