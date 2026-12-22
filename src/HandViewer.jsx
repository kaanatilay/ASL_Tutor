import { meter } from './performanceMetrics.js'
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { getHandDisplay, HAND_SIDES } from './handPresence'
import { frameAtTime } from './recordingData.js'
import { createGesture, createGesturePlayer } from './gestureAnimation.js'
import { getPalmPose } from './palmPose'
import { getFingerAngles, getFingerReference, TRACKED_FINGERS, mapFingerBends } from './indexFingerPose'
import { getCalibrationFeedback } from './calibrationFeedback'
import { createFingerCalibration, advanceFingerCalibration, cancelFingerCollections } from './fingerCalibration'
import { createThumbCalibration, getThumbMeasurement, advanceThumbCalibration, getThumbTargets, getThumbFeedback } from './thumbPose'

import {
  modelSide, thumbForModel, alignExtendedFingers, closeFist, fingerBaseTarget,
  wristPosition, followRotation, motionBlend, softenPinkyBase, softenThumbWeb,
  prepareThumbPad, prepareMiddleSurface, prepareWebRelief, placeThumbBesideIndex,
} from './liveHandRig.js'

// Live mirror and recorded playback share one rig and one palette.
const MODEL_URL = `${import.meta.env.BASE_URL}models/asl_hand_v2.glb`
const PALETTE_URL = `${import.meta.env.BASE_URL}models/asl_hand_v2.colors.json`
const COLOR_KEY = 'asl-tutor.hand-color'

function readColor() {
  try { return localStorage.getItem(COLOR_KEY) } catch { return null }
}

// Blender stores linear RGB. Only the CSS swatch needs conversion to sRGB.
function paintHand(model, preset) {
  if (!model || !preset) return
  model.traverse(object => {
    if (!object.isMesh) return
    const settings = preset[object.material.name]
    if (!settings) return
    object.material.color.fromArray(settings.linearRGB)
    object.material.roughness = settings.roughness
  })
}

// Release model and room resources, including late loads after leaving the page.
function disposeObjects(root) {
  const materials = new Set()
  root.traverse(object => {
    object.geometry?.dispose()
    if (object.skeleton) object.skeleton.dispose()
    if (object.material) {
      for (const material of [object.material].flat()) materials.add(material)
    }
  })
  for (const material of materials) {
    for (const value of Object.values(material)) if (value?.isTexture) value.dispose()
    material.dispose()
  }
}

// A floor, back wall, and side wall establish depth without enclosing the camera.
function addRoom(scene) {
  const material = new THREE.LineBasicMaterial({ color: 0xd5e5fa, transparent: true, opacity: 0.16 })
  const vertices = []
  const line = (a, b) => vertices.push(...a, ...b)
  for (let i = -6; i <= 6; i++) {
    line([i, 0, -4], [i, 0, 4])
    line([-6, 0, i * 2 / 3], [6, 0, i * 2 / 3])
    line([i, 0, -4], [i, 6, -4])
  }
  for (let y = 0; y <= 6; y++) {
    line([-6, y, -4], [6, y, -4])
    line([-6, y, -4], [-6, y, 4])
  }
  for (let z = -4; z <= 4; z++) line([-6, 0, z], [-6, 6, z])
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  scene.add(new THREE.LineSegments(geometry, material))
}

export default function HandViewer({ handSampleRef, handStatus = [], cameraState, selectedHand, onSelectHand,
  demo, onModelReady, sceneOverlay, paused = false, liveVideoRef }) {
  const hostRef = useRef(null)
  const apiRef = useRef(null)
  const [palette, setPalette] = useState(null)
  const [color, setColor] = useState(readColor)
  const presetRef = useRef(null)
  const selectedColor = palette && Object.hasOwn(palette.presets, color) ? color : palette?.default
  const preset = palette?.presets[selectedColor]
  const swatch = preset ? '#' + new THREE.Color().fromArray(preset.Skin.linearRGB).getHexString() : '#f1f3f6'

  // Keep the embedded Medium materials usable even if the optional palette cannot load.
  useEffect(() => {
    const controller = new AbortController()
    fetch(PALETTE_URL, { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw Error('Palette unavailable')
        return response.json()
      })
      .then(setPalette)
      .catch(() => { if (!controller.signal.aborted) setPalette(false) })
    return () => controller.abort()
  }, [])

  // Handle either load order without rebuilding the scene on a color change.
  useEffect(() => {
    presetRef.current = preset
    apiRef.current?.paint(preset)
  }, [preset])
  const selectionRef = useRef(selectedHand)
  const focusRef = useRef('Left')
  const visibleSides = handStatus.filter(hand => hand.visible && (selectedHand === 'auto' || selectedHand === hand.side)).map(hand => hand.side)
  const diagnosticSide = selectedHand === 'auto' ? (visibleSides[0] ?? 'Left') : selectedHand
  useEffect(() => { selectionRef.current = selectedHand; focusRef.current = diagnosticSide }, [selectedHand, diagnosticSide])
  const cameraOnRef = useRef(false)
  const fingerCalibrationRef = useRef(createFingerCalibration())
  const thumbCalibrationRef = useRef({ Left: createThumbCalibration(), Right: createThumbCalibration() })
  const [calibrating, setCalibrating] = useState(false)
  const [calibrationCounts, setCalibrationCounts] = useState({ Left: 0, Right: 0 })
  // Null follows calibration automatically. A manual choice stays in effect
  // until recalibration/clearing, so reopening a completed panel remains useful.
  const [calibrationPanelOpen, setCalibrationPanelOpen] = useState(null)
  const calibrationComplete = visibleSides.length > 0
    ? visibleSides.every(side => calibrationCounts[side] === 5)
    : Object.values(calibrationCounts).some(count => count === 5)
  const panelOpen = calibrationPanelOpen ?? !calibrationComplete
  const [tipInfo, setTipInfo] = useState(null)
  const [calibrationFeedback, setCalibrationFeedback] = useState({ state: 'waiting', progress: 0, message: 'Enable the camera to begin.' })
  const [view, setView] = useState(demo ? 'straight' : 'room')
  const [liveMessage, setLiveMessage] = useState('Enable the camera to mirror your palm.')
  const [status, setStatus] = useState('Loading your hand model…')
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => { cameraOnRef.current = cameraState === 'on' }, [cameraState])
  useEffect(() => { onModelReady?.(ready && !failed) }, [ready, failed, onModelReady])

  // Keep the Three.js lifecycle inside this component; camera tracking is separate.
  useEffect(() => {
    const host = hostRef.current
    let renderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true })
    } catch {
      let active = true
      Promise.resolve().then(() => {
        if (active) { setFailed(true); setStatus('3D preview is unavailable. Try a browser with WebGL enabled.') }
      })
      return () => { active = false }
    }
    // One room, camera and render loop let the independent rigs cross/overlap.
    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#142943')
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 80)
    const viewDistance = demo ? 5.6 : 10
    camera.position.set(0, demo ? 2.35 : 3.7, viewDistance)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    host.appendChild(renderer.domElement)
    renderer.domElement.setAttribute('aria-label', '3D hands in a shared room. Drag to rotate the view; scroll or pinch to zoom.')
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.target.set(0, 2.35, 0)
    controls.enableDamping = true
    controls.enablePan = false
    controls.minDistance = demo ? 3.2 : 5
    controls.maxDistance = 19
    controls.update()
    scene.add(new THREE.HemisphereLight(0xe9f3ff, 0x526884, 2.5))
    const key = new THREE.DirectionalLight(0xffffff, 3)
    key.position.set(-3, 6, 7)
    scene.add(key)
    addRoom(scene)
    let currentView = demo ? 'straight' : 'room'
    let movementViewport = { width: 8, height: 7.28 }
    // Mapping uses the default camera distance, independent of zoom/orbit, so
    // exploring the view cannot move the models or change their physical size.
    const resize = () => {
      const { width, height } = host.getBoundingClientRect()
      camera.aspect = Math.max(width, 1) / Math.max(height, 1)
      camera.updateProjectionMatrix()
      renderer.setSize(Math.max(width, 1), Math.max(height, 1))
      const sceneHeight = 2 * viewDistance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
      movementViewport = { width: sceneHeight * camera.aspect, height: sceneHeight }
    }
    const observer = new ResizeObserver(resize)
    observer.observe(host)
    resize()
    const applyView = next => {
      currentView = next
      controls.target.set(0, 2.35, 0)
      camera.position.set(0, next === 'straight' ? 2.35 : 3.7, viewDistance)
      controls.update()
    }
    // Authored gestures mirror a single model. Recorded and live motion
    // still need independent rigs because either side may appear.
    const sides = demo?.animation ? ['Right'] : HAND_SIDES
    let loadedRigs = 0
    const createRig = side => {
      // Keep recorded movement relative to its starting position rather than its position in the source image.
      const demoAnchor = demo?.frames?.find(frame => frame.hands.length === 1 &&
        frame.hands[0].handedness?.[0]?.categoryName === side)?.hands[0]
      const focused = () => focusRef.current === side
      let disposed = false
      let model
      let placement
      let openSize
      let orientation
      let center
      let wristOrigin
      let previousLiveMessage = ''
      let fingerJoints = {}
      let thumbJoints = []
      let thumbRestPosition
      let animate
      let currentLetter
      let updateThumbPad
      let updateMiddleSurface
      let updateWebRelief
      const activeHand = side
      const bendAxis = new THREE.Vector3(1, 0, 0)
      let lastTipReadout = -Infinity
      let lastFeedbackTime = -Infinity
      let lastFeedbackKey = ''
      new GLTFLoader().load(MODEL_URL, gltf => {
        if (disposed) { disposeObjects(gltf.scene); return }
        try {
          model = gltf.scene
          const handSurface = model.getObjectByName('Hand')
          softenPinkyBase(handSurface)
          softenThumbWeb(handSurface)
          updateThumbPad = prepareThumbPad(handSurface)
          updateMiddleSurface = prepareMiddleSurface(handSurface)
          updateWebRelief = prepareWebRelief(handSurface)
          model.traverse(object => {
            if (object.isMesh) object.frustumCulled = false
          })
          paintHand(model, presetRef.current)
          // Blender's XY hand plane is exported into glTF's XZ plane. Stand it
          // upright in a wrapper so animation tracks retain their original axes.
          orientation = new THREE.Group()
          orientation.rotation.x = Math.PI / 2
          orientation.add(model)
          orientation.updateMatrixWorld(true)
          const bounds = new THREE.Box3().setFromObject(orientation)
          const size = bounds.getSize(new THREE.Vector3())
          center = bounds.getCenter(new THREE.Vector3())
          wristOrigin = model.getObjectByName('Wrist').getWorldPosition(new THREE.Vector3())
          // Reserve space for the playback bar under the forearm.
          const scale = (demo ? 2.8 : 4.1) / Math.max(size.y, 0.001)
          openSize = size.clone().multiplyScalar(scale)
          placement = new THREE.Group()
          placement.scale.setScalar(scale)
          orientation.position.copy(wristOrigin).negate()
          placement.add(orientation)
          placement.position.set(0, 2.35, 0)
          scene.add(placement)
          // Drive the bind pose directly. The embedded Blender clip is never played.
          fingerJoints = Object.fromEntries(TRACKED_FINGERS.map(finger => [finger,
            [1, 2, 3].map(joint => {
              const bone = model.getObjectByName(`${finger}_${joint}`)
              return bone?.isBone ? { bone, rest: bone.quaternion.clone() } : null
            })]))
          thumbJoints = [1, 2, 3].map(joint => {
            const bone = model.getObjectByName(`Thumb_${joint}`)
            return bone?.isBone ? { bone, rest: bone.quaternion.clone() } : null
          })
          thumbRestPosition = thumbJoints[0]?.bone.position.clone()
          if (demo?.animation) {
            // Leave space for extended fingertips above and playback below.
            placement.position.y -= .48
          }
          if (++loadedRigs === sides.length) setReady(true)
        } catch {
          setFailed(true)
          setStatus('The hand model could not be displayed. Check the exported GLB and reload.')
        }
      }, undefined, () => {
        if (!disposed) {
          setFailed(true)
          setStatus('The hand model could not load. Check the model file and reload.')
        }
      })

      const tick = delta => {
        // Authored playback shares the visible skin controls but has no
        // input from the camera, recognition, or a recorded video clock.
        if (demo?.animation) {
          if (!placement || !thumbRestPosition) return
          if (currentLetter !== demo.animation.current) {
            currentLetter = demo.animation.current
            // Switching mid-gesture must not carry over a thumb offset.
            // Preparation passes an in-memory definition. Tutor letters still
            // resolve through the authored library. Mirror the camera yaw by
            // rotating the rig oppositely, leaving orbit and reset available.
            const generated = typeof currentLetter === 'object'
            placement.rotation.y = generated ? -currentLetter.yawRad : 0
            const compile = generated ? createGesturePlayer : createGesture
            animate = compile(currentLetter, fingerJoints, thumbJoints, thumbRestPosition)
          }
          placement.scale.x = Math.abs(placement.scale.x) * (selectionRef.current === 'Left' ? 1 : -1)
          animate(demo.clock.current)
          updateThumbPad?.(thumbJoints[0].bone.quaternion)
          updateMiddleSurface?.(fingerJoints)
          updateWebRelief?.(fingerJoints.Index[0])
          return
        }
        // Use the source video clock so pause and seek pose the same recorded frame.
        const now = performance.now()
        const video = demo?.videoRef.current
        const time = video?.currentTime
        const frame = video?.readyState >= 2 && time >= demo.start && time <= demo.end
          ? frameAtTime(demo.frames, Math.min(time * 1000, demo.end * 1000 - .001)) : null
        const recordedHand = frame?.hands.length === 1 ? frame.hands[0] : null
        const recordedSample = recordedHand?.handedness?.[0]?.categoryName === side
          ? { ...recordedHand, handedness: side, timestamp: now } : null
        const display = demo ? { sample: recordedSample, visible: Boolean(recordedSample) }
          : getHandDisplay(handSampleRef.current, side, now, cameraOnRef.current)
        const allowed = selectionRef.current === 'auto' || selectionRef.current === side
        if (placement) placement.visible = allowed && display.visible
        if (placement) {
          const sample = display.sample
          const fresh = (demo || cameraOnRef.current) && sample && performance.now() - sample.timestamp < 400
          const pose = fresh ? getPalmPose(sample) : null
          const feedbackAngles = {}
          let thumbMeasurement = null
          let message = cameraOnRef.current ? 'Waiting for a clear selected palm. Holding the last pose.' : 'Enable the camera to mirror your palm.'
          if (!pose && performance.now() - lastTipReadout >= 250) {
            lastTipReadout = performance.now()
            if (focused()) setTipInfo(null)
          }
          if (pose) {
            followRotation(placement.quaternion, pose.rotation, delta, demo ? 'demo' : 'palm')
            const scale = Math.abs(placement.scale.x)
            const reflection = modelSide(pose.side)
            placement.scale.x = reflection * scale
            // Shared camera space replaces the old per-hand half-slot clamp.
            // Bounds use rotated rest dimensions so models mostly stay in frame.
            const matrix = new THREE.Matrix4().makeRotationFromQuaternion(placement.quaternion).elements
            const extent = {
              x: (Math.abs(matrix[0]) * openSize.x + Math.abs(matrix[4]) * openSize.y + Math.abs(matrix[8]) * openSize.z) / 2,
              y: (Math.abs(matrix[1]) * openSize.x + Math.abs(matrix[5]) * openSize.y + Math.abs(matrix[9]) * openSize.z) / 2,
            }
            const position = wristPosition(sample.landmarks[0], movementViewport, extent,
              center.clone().sub(wristOrigin).multiply(placement.scale).applyQuaternion(placement.quaternion),
              demoAnchor?.landmarks[0])
            if (position) placement.position.lerp(position,
              motionBlend(delta, placement.position.distanceTo(position), demo ? 'demo' : 'wrist'))
            const now = performance.now()
            const jointChannel = demo ? 'demo' : 'joint'
            const tracked = []
            // Each finger owns its calibration and bone targets. An unclear
            // finger holds its pose without blocking the other three fingers.
            const fingers = TRACKED_FINGERS.map(finger => {
              const joints = fingerJoints[finger]
              const calibration = fingerCalibrationRef.current[activeHand][finger]
              const reference = getFingerReference(sample, pose.rotation, finger)
              const angles = joints?.every(Boolean) ? getFingerAngles(sample, pose.rotation, finger, calibration.reference ?? reference) : null
              feedbackAngles[finger] = angles
              if (!demo) advanceFingerCalibration(calibration, { angles, reference, timestamp: sample.timestamp, now })
              const bends = mapFingerBends(angles, calibration.neutral)
              return { finger, joints, angles, reference, bends }
            })
            // Use the same group correction for live and recorded targets.
            const targets = closeFist(alignExtendedFingers(fingers, sample.worldLandmarks, reflection))
            for (const { finger, joints, angles, reference, bends, fistTurn } of targets) {
              if (bends) {
                tracked.push(finger)
                joints.forEach(({ bone, rest }, i) => {
                  const target = i === 0
                    ? fingerBaseTarget(rest, reference, reflection, bends[i], fistTurn)
                    : rest.clone().multiply(new THREE.Quaternion().setFromAxisAngle(bendAxis, bends[i]))
                  followRotation(bone.quaternion, target, delta, jointChannel)
                })
              }
              if (finger === 'Index' && now - lastTipReadout >= 250) {
                lastTipReadout = now
                if (focused()) setTipInfo(bends ? {
                  estimated: Math.round(THREE.MathUtils.radToDeg(angles[2])), corrected: Math.round(THREE.MathUtils.radToDeg(bends[2])),
                  base: Math.round(THREE.MathUtils.radToDeg(angles[0])), baseTarget: Math.round(THREE.MathUtils.radToDeg(bends[0])),
                  middle3D: Math.round(Math.abs(THREE.MathUtils.radToDeg(angles[1]))), middleTarget: Math.round(THREE.MathUtils.radToDeg(bends[1])),
                } : null)
              }
            }
            updateMiddleSurface?.(fingerJoints)
            // Keep folded thumb directions in the palm frame. Calibration only
            // removes small resting differences near the open pose.
            const thumbAvailable = thumbJoints.length === 3 && thumbJoints.every(Boolean)
            thumbMeasurement = thumbAvailable ? getThumbMeasurement(sample, pose.rotation) : null
            const modelThumb = thumbForModel(thumbMeasurement)
            const thumbCalibration = thumbCalibrationRef.current[activeHand]
            if (!demo) advanceThumbCalibration(thumbCalibration, { measurement: thumbMeasurement, timestamp: sample.timestamp, now })
            // The landmarks use the original frame dimensions, independent of
            // preview sizing, zoom or the viewer's orbit camera.
            const source = demo ? video : liveVideoRef?.current
            const nextThumbTargets = thumbAvailable ? getThumbTargets(modelThumb, thumbForModel(thumbCalibration.neutral),
              thumbJoints.map(joint => joint.rest), {
                landmarks: sample.landmarks, rotation: pose.rotation, reflection,
                width: source?.videoWidth, height: source?.videoHeight,
              }) : null
            if (nextThumbTargets) {
              const placementTarget = placeThumbBesideIndex(nextThumbTargets, sample.worldLandmarks,
                fingers[0].bends?.[1], thumbRestPosition, targets, pose.rotation)
              const root = thumbJoints[0].bone
              // Use the live joint's slow rate even when the attachment
              // moves without a rotation. Demo seeks apply the exact pose.
              if (demo) root.position.copy(placementTarget.position)
              else root.position.lerp(placementTarget.position, motionBlend(delta, THREE.MathUtils.degToRad(5), 'joint'))
              thumbJoints.forEach(({ bone }, i) =>
                followRotation(bone.quaternion, placementTarget.rotations[i], delta, jointChannel))
              updateThumbPad?.(root.quaternion)
            }
            updateWebRelief?.(fingerJoints.Index[0])
            message = `Live ${activeHand.toLowerCase()} palm + ${tracked.length}/4 fingers · ${!thumbAvailable ? 'Thumb bones missing' : nextThumbTargets ? 'Thumb tracking' : 'Thumb unclear; holding pose'}`

          }
          // Lost or stale tracking freezes the model; update text only on change.
          if (!demo && focused() && message !== previousLiveMessage) {
            previousLiveMessage = message
            setLiveMessage(message)
          }
          if (!focused()) previousLiveMessage = ''
          // Throttle visual feedback independently of 3D rendering and announce
          // instructions only when they change, not for every tracking sample.
          if (!demo && performance.now() - lastFeedbackTime >= 100) {
            lastFeedbackTime = performance.now()
            const fingers = TRACKED_FINGERS.map(finger => {
              const state = fingerCalibrationRef.current[activeHand][finger]
              // Cancel unfinished samples on tracking loss, retaining accepted neutrals.
              if (!pose) advanceFingerCalibration(state, { angles: null, now: lastFeedbackTime })
              return { finger, ...getCalibrationFeedback({
                cameraOn: cameraOnRef.current, angles: feedbackAngles[finger],
                request: state.request, calibrated: state.neutral != null,
                now: lastFeedbackTime, retryUntil: state.retryUntil, retryReason: state.retryReason,
                finger: finger.toLowerCase(),
              }) }
            })
            const thumbState = thumbCalibrationRef.current[activeHand]
            if (!pose) advanceThumbCalibration(thumbState, { measurement: null, now: lastFeedbackTime })
            fingers.push({ finger: 'Thumb', ...getThumbFeedback({
              cameraOn: cameraOnRef.current, measurement: thumbMeasurement, state: thumbState, now: lastFeedbackTime,
            }) })
            const pending = fingers.find(finger => finger.state !== 'ready')
            const count = fingers.filter(finger => finger.state === 'ready').length
            setCalibrationCounts(previous => previous[side] === count ? previous : { ...previous, [side]: count })
            const feedback = { state: pending?.state ?? 'ready',
              message: pending?.message ?? 'All five digits calibrated. Try curling and reopening.', fingers }
            if (focused()) setCalibrating(Boolean(thumbState.request) || Object.values(fingerCalibrationRef.current[activeHand]).some(state => state.request))
            const key = JSON.stringify({ ...feedback, focused: focused() })
            if (key !== lastFeedbackKey) { lastFeedbackKey = key; if (focused()) setCalibrationFeedback({ ...feedback, hand: side }) }
          }
        }
      }
      return {
        tick,
        paint: settings => paintHand(model, settings),
        dispose: () => { disposed = true },
      }
    }
    const rigs = sides.map(createRig)
    apiRef.current = {
      reset: () => applyView(currentView), view: applyView,
      zoom: factor => {
        const offset = camera.position.clone().sub(controls.target)
        offset.setLength(THREE.MathUtils.clamp(offset.length() * factor, controls.minDistance, controls.maxDistance))
        camera.position.copy(controls.target).add(offset)
        controls.update()
      },
      paint: settings => rigs.forEach(rig => rig.paint(settings)),
    }
    let lastTime
    function draw(time) {
      // Cover low display rates while limiting jumps after a suspended tab.
      const delta = lastTime === undefined ? 0 : Math.min((time - lastTime) / 1000, 0.15)
      lastTime = time
      controls.update()
      rigs.forEach(rig => rig.tick(delta))
      renderer.render(scene, camera)
      if (import.meta.env.DEV) meter?.render()
    }
    // Stop all mirror work while retaining calibration, model and camera state.
    if (import.meta.env.DEV) apiRef.current.pause = stop => {
      lastTime = undefined
      renderer.setAnimationLoop(stop ? null : draw)
    }
    renderer.setAnimationLoop(draw)
    return () => {
      apiRef.current = null
      observer.disconnect()
      renderer.setAnimationLoop(null)
      controls.dispose()
      rigs.forEach(rig => rig.dispose())
      disposeObjects(scene)
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [handSampleRef, demo, liveVideoRef])

  useEffect(() => {
    if (import.meta.env.DEV && !demo) apiRef.current?.pause(paused)
  }, [paused, demo, handSampleRef])

  function chooseColor(event) {
    const value = event.target.value
    setColor(value)
    try { localStorage.setItem(COLOR_KEY, value) } catch { /* Session-only when storage is blocked. */ }
  }

  // Recalibrate only the currently tracked hand; the other hand keeps its reference.
  function calibrateFingers() {
    const sample = getHandDisplay(handSampleRef.current, focusRef.current, performance.now(), cameraOnRef.current).sample
    if (!sample || performance.now() - sample.timestamp > 400) return
    setCalibrationPanelOpen(null)
    setCalibrationCounts(previous => ({ ...previous, [sample.handedness]: 0 }))
    fingerCalibrationRef.current[sample.handedness] = createFingerCalibration()[sample.handedness]
    thumbCalibrationRef.current[sample.handedness] = createThumbCalibration()
  }

  return <section className="hand-viewer-card" aria-labelledby="hand-viewer-title">
    <div className="viewer-heading"><h2 id="hand-viewer-title">{demo ? 'Demonstration in 3D' : 'Your hand in 3D'}</h2><span>{demo?.animation ? 'Animated motion' : demo ? 'Recorded motion' : 'Live palm'}</span></div>
    <div className="viewer-toolbar">
      <div className="viewer-controls" aria-label="3D preview controls">
        <button aria-label="Zoom in" disabled={!ready || failed} onClick={() => apiRef.current?.zoom(0.85)}>+</button>
        <button aria-label="Zoom out" disabled={!ready || failed} onClick={() => apiRef.current?.zoom(1.15)}>−</button>
        <button onClick={() => apiRef.current?.reset()} disabled={!ready || failed}>Reset view</button>
        <label className="viewer-select">View <select value={view} disabled={!ready || failed} onChange={event => {
          setView(event.target.value)
          apiRef.current?.view(event.target.value)
        }}><option value="straight">Straight-on</option><option value="room">Room angle</option></select></label>
      </div>
      <div className="viewer-options">
        {!demo && <label className="viewer-select">Hand <select value={selectedHand} onChange={event => {
          cancelFingerCollections(fingerCalibrationRef.current)
          for (const state of Object.values(thumbCalibrationRef.current)) state.request = null
          setCalibrating(false)
          setTipInfo(null)
          onSelectHand(event.target.value)
        }}>
          <option value="auto">Auto (both hands)</option><option value="Left">Left</option><option value="Right">Right</option>
        </select></label>}
        <label className="viewer-select">Color
          <span className="hand-color-field">
            <span className="hand-swatch" aria-hidden="true" style={{ '--hand-color': swatch }} />
            <select disabled={!preset} value={preset ? selectedColor : ''} onChange={chooseColor}>
              {preset ? Object.keys(palette.presets).map(name => <option key={name}>{name}</option>)
                : <option value="">{palette === false ? 'Unavailable' : 'Loading…'}</option>}
            </select>
          </span>
        </label>
      </div>
    </div>
    {/* Keep both whole-hand actions together below the wrapping toolbar. */}
    {!demo && (
      <div className="viewer-controls calibration-actions">
        <button disabled={!ready || cameraState !== 'on' || calibrating} onClick={calibrateFingers}>{calibrating ? 'Sampling…' : 'Recalibrate hand'}</button>
        <button onClick={() => {
          fingerCalibrationRef.current = createFingerCalibration()
          thumbCalibrationRef.current = { Left: createThumbCalibration(), Right: createThumbCalibration() }
          setCalibrationPanelOpen(null)
          setCalibrationCounts({ Left: 0, Right: 0 })
          setCalibrating(false)
        }}>Clear calibration</button>
      </div>
    )}
    {!demo && <p className="viewer-caption" role="status">{liveMessage}</p>}
    {!demo && <div className={`calibration-drawer ${panelOpen ? 'is-open' : 'is-collapsed'}`}>
      <button className="calibration-drawer-toggle" aria-expanded={panelOpen} aria-controls="hand-calibration-details"
        aria-label={panelOpen ? 'Hide calibration details' : 'Show calibration details'}
        title={panelOpen ? 'Hide calibration details' : 'Show calibration details'}
        onClick={() => setCalibrationPanelOpen(!panelOpen)}>{panelOpen ? '›' : '‹'}</button>
      <div className="tip-diagnostics" id="hand-calibration-details" inert={!panelOpen} aria-hidden={!panelOpen}>
      <span>Open your hand comfortably with natural finger spacing and your thumb extended away from the palm.</span>
      {cameraState === 'on' && tipInfo && <span>Index base: measured {tipInfo.base}° → target {tipInfo.baseTarget}°</span>}
      {cameraState === 'on' && tipInfo && <span>Index middle: 3D {tipInfo.middle3D}° → target {tipInfo.middleTarget}°</span>}
      <span>{cameraState === 'on' && tipInfo ? `Index tip: measured ${tipInfo.estimated}° → target ${tipInfo.corrected}°` : 'Index tip: waiting for tracking'}</span>
      <div className={`calibration-progress calibration-${calibrationFeedback.state}`}>
        <span role="status">{calibrationFeedback.hand ?? diagnosticSide}: {calibrationFeedback.message}</span>
        {calibrationFeedback.fingers?.map(finger => <div className="calibration-progress-row" key={finger.finger}>
          <span>{finger.finger}</span>
          <progress aria-label={`${finger.finger} calibration sample progress`} max="100" value={finger.progress} />
          <span>{finger.progress}%</span>
        </div>)}
      </div>
      </div>
    </div>}
    <div className="hand-room">
      {import.meta.env.DEV && paused && <p className="viewer-message">3D mirroring paused for measurement</p>}
      <div className="hand-render" ref={hostRef} />
      {!demo && <div className="hand-identification" role="status">
        {handStatus.map(hand => <span key={hand.side} className={hand.warning ? 'hand-uncertain' : ''}>
          {hand.side}: {hand.live ? 'tracked' : hand.visible ? 'holding pose' : 'not visible'}{hand.score == null ? '' : ` · ID ${Math.round(hand.score * 100)}%`}{hand.visible ? ` · calibrated ${calibrationCounts[hand.side]}/5` : ''}
        </span>)}
        {handStatus.some(hand => hand.warning) && <strong>Keep hands clearly visible and separated.</strong>}
      </div>}
      {!ready && <p className="viewer-message" role={failed ? 'alert' : 'status'}>{status}</p>}
      <span className="orbit-hint">Drag to orbit · Scroll to zoom</span>{sceneOverlay}
    </div>
  </section>
}
