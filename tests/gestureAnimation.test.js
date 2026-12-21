import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createGesture, duration, targetTime, hasAnimation } from '../src/gestureAnimation.js'
import { gestures } from '../src/gestureDefinitions.js'

// Exercise the shipped rig so bone naming and bind rotations match playback.
const bytes = readFileSync(new URL('../public/models/asl_hand_v2.glb', import.meta.url))
const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')
const joints = name => [1, 2, 3].map(i => {
  const bone = scene.getObjectByName(name + '_' + i)
  return { bone, rest: bone.quaternion.clone() }
})
const fingers = Object.fromEntries(['Index', 'Middle', 'Ring', 'Pinky'].map(name => [name, joints(name)]))
const thumb = joints('Thumb')
const all = [...thumb, ...Object.values(fingers).flat()]

test('gesture definitions survive JSON round trips and letter changes reuse the bind origin', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(gestures)), gestures)
  const origin = thumb[0].bone.position.clone()
  // Switch without releasing the previous pose, as in a paused viewer.
  for (const letter of 'ASBA') {
    const animate = createGesture(letter, fingers, thumb, origin)
    animate(targetTime)
    const expected = origin.clone().add(new Vector3(...gestures[letter].offset))
    assert.deepEqual(thumb[0].bone.position, expected)
  }
  createGesture('A', fingers, thumb, origin)(0)
})

test('A settles near the palm with relaxed tips and a distinct outward thumb bend', () => {
  const animate = createGesture('A', fingers, thumb)
  animate(targetTime)
  // Measure the actual tip bones relative to the wrist in V2 palm coordinates.
  const wrist = scene.getObjectByName('Wrist')
  const point = name => wrist.worldToLocal(scene.getObjectByName(name).getWorldPosition(new Vector3()))
  for (const [name, track] of Object.entries(fingers)) {
    const tip = point(name + '_Tip')
    assert.ok(tip.z > 10 && tip.z < 30, name + ' tip should settle near the palm')
    assert.ok(track[2].rest.angleTo(track[2].bone.quaternion) < Math.PI / 9)
  }
  const first = point('Thumb_3').sub(point('Thumb_2'))
  const last = point('Thumb_Tip').sub(point('Thumb_3'))
  assert.ok(Math.abs(first.angleTo(last) * 180 / Math.PI - 55) < 1)
  animate(0)
})

test('B sweeps diagonally toward the pinky base without hooking the thumb tip', () => {
  const animate = createGesture('B', fingers, thumb)
  const wrist = scene.getObjectByName('Wrist')
  const point = name => wrist.worldToLocal(scene.getObjectByName(name).getWorldPosition(new Vector3()))
  // The two outer segments should aim together toward the pinky side.
  animate(targetTime)
  const base = point('Thumb_2')
  const joint = point('Thumb_3')
  const tip = point('Thumb_Tip')
  assert.ok(joint.clone().sub(base).angleTo(tip.clone().sub(joint)) < Math.PI / 30)
  assert.ok(tip.y > base.y + 15 && tip.x < base.x - 40)
  assert.ok(tip.distanceTo(point('Pinky_1')) < 25)
  // During closing the tip should stay below the tall arc of the old pose.
  for (let i = 105; i <= 180; i++) {
    animate(i / 100)
    assert.ok(point('Thumb_Tip').y < 103)
  }
  animate(0)
})

test('all three loops share a relaxed pose, seek deterministically and hold distinct targets', () => {
  const targets = new Set()
  let relaxed
  for (const letter of 'ABS') {
    assert.ok(hasAnimation(letter))
    const animate = createGesture(letter, fingers, thumb)
    const sample = time => {
      animate(time)
      return [thumb[0].bone.position.toArray(), ...all.map(j => j.bone.quaternion.toArray())]
    }
    relaxed ??= sample(0)
    // Three.js may normalize nearly parallel rotations during interpolation.
    const matchesRest = pose => pose.every((v, i) => v.every((x, j) => Math.abs(x - relaxed[i][j]) < 1e-6))
    assert.ok(matchesRest(sample(0)))
    const target = sample(targetTime)
    assert.notDeepEqual(target, relaxed)
    assert.deepEqual(sample(3.7), target)
    assert.ok(matchesRest(sample(duration)))
    assert.deepEqual(sample(targetTime), target)
    targets.add(JSON.stringify(target))
    // Bound angular changes during both forward and reverse travel.
    animate(0)
    for (let i = 1; i <= duration * 60; i++) {
      const before = all.map(j => j.bone.quaternion.clone())
      animate(i / 60)
      all.forEach(({ bone }, j) => assert.ok(bone.quaternion.angleTo(before[j]) < .2))
    }
  }
  assert.equal(targets.size, 3)
  assert.equal(hasAnimation('C'), false)
})
