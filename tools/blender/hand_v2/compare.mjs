// Run the same GLTFLoader checks in Node or a browser. All errors are in mm.
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

export async function compare(bytes, ref, positions, palette, render = false) {
  const assert = (ok, message) => { if (!ok) throw Error(message) }
  const {scene, animations} = await new GLTFLoader().parseAsync(bytes, '')
  const clip = animations[0]
  assert(animations.length === 1 && clip.duration === 18.5, 'Clip timing')
  // Reverse glTF axis conversion to compare with the source in Blender space.
  scene.rotation.x = Math.PI/2
  scene.scale.setScalar(1000)
  scene.updateMatrixWorld(true)
  const meshes = ['Hand','Nail_Index','Nail_Middle','Nail_Pinky','Nail_Ring','Nail_Thumb'].map(n=>scene.getObjectByName(n))
  const counts = Object.values(ref.counts)
  const point = new T.Vector3()
  const bones = Object.entries(ref.bones).map(([name,b])=>{
    const obj=scene.getObjectByName(name)
    assert(obj?.isBone && obj.parent.name === (b.parent ?? 'ASL_Right'),name+' parent')
    assert((obj.userData.landmark ?? null) === b.landmark,name+' marker')
    return [obj,b]
  })
  const max = {joint:0, axis:0, surface:0, weight:0}
  let offset=0
  // Reconcile vertex order once at rest, then track exactly the same points.
  const mappings=meshes.map((m,i)=>{
    assert(m.isSkinnedMesh && m.skeleton.bones.length===22 && m.material.name===(i?'Nails':'Skin'),'Mesh '+i)
    const {skinWeight:w,skinIndex:j}=m.geometry.attributes
    assert(w.count===counts[i] && w.itemSize===4,'Vertex count')
    const hash=(x,y,z)=>[x,y,z].map(n=>Math.round(n*100)).join(',')
    const grid=new Map()
    for(let k=offset;k<offset+3*w.count;k+=3) grid.set(hash(...positions.subarray(k,k+3)),k)
    const mapping=[]
    for(let k=0;k<w.count;k++){
      let sum=0
      for(let a=0;a<4;a++){
        const value=w.getComponent(k,a)
        assert(value>=0 && j.getComponent(k,a)<22,'Invalid joint')
        sum+=value
      }
      max.weight=Math.max(max.weight,Math.abs(sum-1))
      m.localToWorld(m.getVertexPosition(k,point))
      let index=grid.get(hash(point.x,point.y,point.z))
      // Points near a rounding boundary need a nearest-neighbor fallback.
      if(index===undefined){
        let best=.0001
        for(let p=offset;p<offset+3*w.count;p+=3){
          const d=(positions[p]-point.x)**2+(positions[p+1]-point.y)**2+(positions[p+2]-point.z)**2
          if(d<best){best=d;index=p}
        }
      }
      assert(index!==undefined,'Rest mismatch '+m.name+' '+point.toArray())
      mapping.push(index)
    }
    assert(new Set(mapping).size===w.count,'Ambiguous rest correspondence')
    offset+=3*w.count
    return mapping
  })
  // Compare both the unanimated bind pose and all named animation stops.
  const mixer=new T.AnimationMixer(scene)
  const action=mixer.clipAction(clip)
  action.setLoop(T.LoopOnce,1)
  action.clampWhenFinished=true
  let squared=0, worst
  for(let i=-1;i<ref.frames.length;i++){
    const frame=Math.max(i,0)
    if(i===0) action.play()
    if(i>=0) mixer.setTime((ref.frames[i]-1)/ref.fps)
    scene.updateMatrixWorld(true)
    for(const [b,expected] of bones){
      const mat=expected.poses[frame]
      for(let r=0;r<3;r++) for(let c=0;c<4;c++){
        const key=c===3?'joint':'axis'
        max[key]=Math.max(max[key],Math.abs(b.matrixWorld.elements[c*4+r]-mat[r][c]))
      }
    }
    meshes.forEach((m,j)=>mappings[j].forEach((v,k)=>{
      m.localToWorld(m.getVertexPosition(k,point))
      const p=frame*offset+v
      const d=Math.hypot(positions[p]-point.x,positions[p+1]-point.y,positions[p+2]-point.z)
      if(d>max.surface){max.surface=d;worst=ref.frames[frame]}
      squared+=d*d
    }))
  }
  const stats={max,worst,rms:Math.sqrt(squared/((ref.frames.length+1)*offset/3))}
  console.log(JSON.stringify(stats))
  assert(max.weight<.00001 && max.joint<.01 && max.axis<.0001 && max.surface<1,'Deviation '+JSON.stringify(stats))
  // Exercise the two material roles without ever sharing colors across models.
  if(render){
    const renderer=new T.WebGLRenderer({preserveDrawingBuffer:true})
    renderer.setSize(240,300)
    const camera=new T.OrthographicCamera(-120,120,150,-150,.1,1000)
    camera.position.set(20,64,500)
    scene.add(new T.HemisphereLight(0xffffff,0xffffff,2.5))
    const pixels=new Uint8Array(240*300*4)
    const gl=renderer.getContext()
    const colors=new Set()
    for(const preset of Object.values(palette.presets)){
      for(const m of meshes){
        const settings=preset[m.material.name]
        m.material.color.fromArray(settings.linearRGB)
        m.material.roughness=settings.roughness
        m.frustumCulled=false
      }
      renderer.render(scene,camera)
      gl.readPixels(0,0,240,300,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
      colors.add(pixels.reduce((sum,n)=>sum+n,0))
    }
    assert(colors.size===6,'Palette render mismatch')
    stats.rendered=colors.size
    renderer.dispose()
  }
  return stats
}
