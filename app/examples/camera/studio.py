"""Keep the imported part coordinates and dimensions intact, only stage lights, finish, and separated views."""
import bpy,sys,json,math,bmesh
from mathutils import Vector
from pathlib import Path
root=Path(__file__).resolve().parent
args=sys.argv[sys.argv.index('--')+1:]
size=int(args[0])
quality=args[1]
spec={'parts':[f['name'] for f in json.loads((root/f'Camera-{size}.planetopart').read_text())['features'] if f['op']=='new'], 'size':[124,83.5,37.75]}
(root/'proof').mkdir(exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version=0
scene=bpy.context.scene
scene.unit_settings.system='METRIC'
scene.unit_settings.length_unit='MILLIMETERS'
scene.name=f'Pocket camera | {size} mm'
ok=bpy.ops.import_scene.gltf(filepath=str(root/f'Camera-{size}.glb'))
assert 'FINISHED' in ok
objs=[o for o in scene.objects if o.type=='MESH']
assert sorted(x.name for x in objs)==sorted(spec['parts'])
bpy.context.view_layer.update()
def checked():
    verts=[(o.matrix_world @ v.co)*1000 for o in objs for v in o.data.vertices]
    spans=[max(v[i] for v in verts)-min(v[i] for v in verts) for i in range(3)]
    assert max(abs(a-b) for a,b in zip(spans,spec['size']))<.002,(spans,spec)
    print('GLB |',len(objs),'named objects, extents in mm',list(map(lambda n:round(n,4),spans)),flush=True)
checked()
def collection(name):
    c=bpy.data.collections.new(name)
    scene.collection.children.link(c)
    return c
def assign(o,c):
    for prev in list(o.users_collection):prev.objects.unlink(o)
    c.objects.link(o)
body=collection('01   Housing & grip')
controls=collection('02   Controls & finder')
optics=collection('03   Lens assembly')
studio=collection('04   Studio')
for o in objs:
    i=spec['parts'].index(o.name)
    assign(o,body if i<4 else optics if i>=16 else controls)
    o['Part number']=i+1
    o['Source']=f'Camera-{size}.planetopart'
    o.data.name=o.name
    if not o.data.materials: raise RuntimeError(o.name+' lost material')
    mat=o.data.materials[0].copy()
    o.data.materials[0]=mat
    mat.name=o.name+' finish'
    bs=next(n for n in mat.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    def setp(k,v):
        if k in bs.inputs:bs.inputs[k].default_value=v
    setp('Roughness',.38)
    if i in [4,13,15,19,16]:
        setp('Metallic',.86);setp('Roughness',.245);setp('Anisotropic IOR Level',.28)
    if i==19:
        setp('Metallic',.73);setp('Roughness',.335)
    if i in [0,1,6,18,20]:
        setp('Metallic',.43);setp('Roughness',.32)
    if i in [2,9,10,11,12,14,17]:
        setp('Coat Weight',.23);setp('Coat Roughness',.23);setp('Roughness',.31)
    if i in [7,8,21,22,23,9]:
        setp('Metallic',.35);setp('Coat Weight',.48);setp('Coat Roughness',.055)
        setp('Roughness',.11)
    if i in [8,23]:
        setp('Base Color',(.005,.012,.02,1));setp('Metallic',.39)
    if i in [3,1]:
        t=mat.node_tree
        coords=t.nodes.new('ShaderNodeTexCoord');coords.location=(-1180,150)
        grain=t.nodes.new('ShaderNodeTexNoise');grain.location=(-930,150)
        grain.inputs['Scale'].default_value=240
        grain.inputs['Detail'].default_value=3
        bump=t.nodes.new('ShaderNodeBump');bump.location=(-580,120)
        bump.inputs['Distance'].default_value=.000035 if i==3 else .000011
        bump.inputs['Strength'].default_value=.33
        t.links.new(coords.outputs['Generated'],grain.inputs['Vector'])
        t.links.new(grain.outputs['Fac'],bump.inputs['Height'])
        t.links.new(bump.outputs['Normal'],bs.inputs['Normal'])
    if i==5:
        setp('Emission Color',(1,.93,.76,1));setp('Emission Strength',.33)
    if i==9:
        setp('Emission Color',(1,.065,.002,1));setp('Emission Strength',.35)
# A true floor, softboxes and world. No new product geometry.
bpy.ops.mesh.primitive_plane_add(size=8,location=(0,0,-0.000015))
floor=bpy.context.object
floor.name='Sweep'
assign(floor,studio)
material=bpy.data.materials.new('Pale grey sweep')
if material.node_tree is None: material.use_nodes=True
bs=next(n for n in material.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
bs.inputs['Base Color'].default_value=(.52,.609,.705,1.)
bs.inputs['Roughness'].default_value=.74
floor.data.materials.append(material)
def aim(o,at):
    o.rotation_euler=(Vector(at)-o.location).to_track_quat('-Z','Y').to_euler()
def area(name,loc,energy,sx,sy,c,at=(0,0,.022),roll=0):
    l=bpy.data.lights.new(name,'AREA')
    l.shape='RECTANGLE';l.size=sx;l.size_y=sy
    l.energy=energy;l.color=c
    o=bpy.data.objects.new(name,l)
    studio.objects.link(o);o.location=loc
    aim(o,at)
    if roll:
        o.rotation_euler.rotate_axis('Z',math.radians(roll))
    return o
area('Long key',(-.16,.125,.222),1.63,.20,.166,(1.0,.954,.88),roll=31)
area('Fill',(.195,-.045,.104),.59,.13,.14,(.76,.89,1.0))
area('Rim',(.02,.225,.088),.74,.19,.051,(.92,.96,1.0))
area('Strip',(-.058,-.17,.042),.3,.17,.055,(.77,.88,1.0))
area('Lens glint',(.083,.155,.295),.008,.054,.0045,(.92,.97,1.0),roll=46)
scene.world=bpy.data.worlds.new('Studio daylight')
if scene.world.node_tree is None: scene.world.use_nodes=True
bg=scene.world.node_tree.nodes.get('Background')
bg.inputs[0].default_value=(.62,.73,.88,1)
bg.inputs[1].default_value=.49
lens=bpy.data.cameras.new('Product camera');lens.type='ORTHO';lens.clip_start=.001;lens.clip_end=10
cam=bpy.data.objects.new('Product camera',lens)
scene.camera=cam;studio.objects.link(cam)
scene.render.fps=24;scene.frame_start=1;scene.frame_end=216
scene.timeline_markers.new('Assembled',frame=1)
scene.timeline_markers.new('Separate the parts',frame=18)
scene.timeline_markers.new('Inspect the openings',frame=92)
scene.timeline_markers.new('Return to the housing',frame=125)
# Four parallel planes along the lens axis keep the barrel concentric with the housing.
lift=[0,14,32,47,42,47,42,47,50,44,40,40,40,14,14,14,74,50,62,78,87,103,111,117]
for o in objs:
    i=spec['parts'].index(o.name)
    start=o.location.copy()
    for f,factor in [(1,0),(18,0),(92,1),(125,1),(199,0),(216,0)]:
        offset=Vector((0, (10 if i in (13,15) else 16 if i==14 else 0)*factor/1000,lift[i]*factor/1000))
        o.location=start+offset
        o.keyframe_insert('location',frame=f)
for f,t in [(1,0),(18,0),(92,1),(125,1),(199,0),(216,0)]:
    target=Vector((.003*t,0,.014+.052*t))
    cam.location=target+Vector((-.068-.009*t,-.199-.096*t,.337-.137*t))
    aim(cam,target)
    lens.ortho_scale=.178+.062*t
    cam.keyframe_insert('location',frame=f);cam.keyframe_insert('rotation_euler',frame=f)
    lens.keyframe_insert('ortho_scale',frame=f)
scene.render.engine='CYCLES'
scene.render.threads_mode='FIXED';scene.render.threads=3
scene.render.resolution_x=1600;scene.render.resolution_y=1280
scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG'
scene.render.image_settings.color_mode='RGB'
scene.render.filepath='//Pocket camera '
scene.cycles.samples=56
scene.cycles.max_bounces=6
scene.cycles.use_denoising=True
scene.cycles.use_adaptive_sampling=True
scene.cycles.adaptive_threshold=.022
scene.render.film_transparent=False
scene.view_settings.view_transform='AgX'
scene.view_settings.look='AgX - Medium High Contrast'
scene.view_settings.exposure=-.68
for o in scene.objects:o.select_set(False)
bpy.context.view_layer.objects.active=bpy.data.objects['Lens barrel']
scene.frame_set(1);bpy.context.view_layer.update();checked()
for screen in bpy.data.screens:
    for ar in screen.areas:
        if ar.type!='VIEW_3D':continue
        sp=ar.spaces.active
        sp.clip_start=.001
        sp.shading.color_type='MATERIAL'
        sp.overlay.show_overlays=False
        sp.region_3d.view_location=(0,0,.021)
        sp.region_3d.view_distance=.20
        sp.region_3d.view_perspective='CAMERA'
        sp.region_3d.view_camera_zoom=8.
if quality=='save':
    out=root/'proof'/f'Camera-{size}.blend'
    bpy.ops.wm.save_as_mainfile(filepath=str(out),compress=True,relative_remap=True)
    print('Saved local studio scene',out.name,flush=True)
else:
    if quality=='preview':
        scene.render.resolution_percentage=45
        scene.cycles.samples=7
    elif quality=='film':
        scene.render.resolution_x=1120;scene.render.resolution_y=896
        scene.cycles.samples=7
        scene.render.filepath=str(root/'frames'/'cam-')
        scene.render.use_overwrite=False
        scene.render.use_placeholder=False
        bpy.ops.render.render(animation=True)
        sys.exit(0)
    for frame in ([1,100] if len(args)<3 else list(map(int,args[2:]))):
        scene.frame_set(frame)
        scene.render.filepath=str(root/'proof'/f'{quality}-{size}-{frame}.png')
        bpy.ops.render.render(write_still=True)
        print('Wrote',scene.render.filepath,flush=True)
