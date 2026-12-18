// @ts-expect-error — bun:test is provided by the Bun runtime; viewer does not
// depend on @types/bun so the import type is unresolved at compile time.
import { describe, expect, test } from 'bun:test'
import { DoorNode } from '@pascal-app/core'
import * as THREE from 'three'
import { buildDoorPreviewMesh, poseDoorMovingParts } from '../../index'
import { buildDoorDraft } from './door-recipe'

// The named moving group each operation-door builder emits at the closed pose.
const MOVING_GROUP: Record<string, string> = {
  sliding: 'door-sliding-active',
  pocket: 'door-pocket-leaf',
  barn: 'door-barn-leaf',
  'garage-tiltup': 'door-tiltup-leaf',
  folding: 'door-fold-0',
  'garage-sectional': 'door-sectional-0',
  'garage-rollup': 'door-rollup-curtain',
}

function worldPosition(object: THREE.Object3D): THREE.Vector3 {
  object.updateMatrixWorld(true)
  return object.getWorldPosition(new THREE.Vector3())
}

describe('operation door open kinematics', () => {
  // Each operation door builds its moving parts in a named group at the closed
  // pose; `poseDoorMovingParts` then drives the open motion (the single source
  // of truth shared by the live system and the GLB exporter). This guards the
  // build-once + pose-at-t contract: the group exists, rests closed, and moves.
  for (const doorType of Object.keys(MOVING_GROUP)) {
    test(`${doorType} builds a moving group that opens`, () => {
      const node = DoorNode.parse({ id: `door_${doorType}`, doorType, operationState: 0 })
      const mesh = buildDoorPreviewMesh(node)

      const group = mesh.getObjectByName(MOVING_GROUP[doorType]!)
      expect(group).toBeDefined()

      // Closed snapshot.
      poseDoorMovingParts(node, mesh, 0)
      const closedPos = worldPosition(group!)
      const closedScaleY = group!.scale.y
      const closedRotX = group!.rotation.x
      const closedRotY = group!.rotation.y

      // Open snapshot — at least one of translation / rotation / scale changes.
      poseDoorMovingParts(node, mesh, 1)
      const openPos = worldPosition(group!)
      const moved =
        closedPos.distanceTo(openPos) > 0.05 ||
        Math.abs(closedScaleY - group!.scale.y) > 0.1 ||
        Math.abs(closedRotX - group!.rotation.x) > 0.05 ||
        Math.abs(closedRotY - group!.rotation.y) > 0.05
      expect(moved).toBe(true)

      // Posing back to closed is the identity of the rest pose.
      poseDoorMovingParts(node, mesh, 0)
      expect(worldPosition(group!).distanceTo(closedPos)).toBeLessThan(1e-6)
    })
  }
})

for (const slidingStyle of ['patio', 'bypass'] as const) {
  for (const leafCount of [2, 3, 4] as const) {
    for (const slideDirection of ['left', 'right'] as const) {
      test(`${leafCount}-panel ${slidingStyle} slides ${slideDirection} at 0, 0.5 and 1`, () => {
        const node = DoorNode.parse({
          doorType: 'sliding',
          width: 3,
          leafCount,
          slidingStyle,
          slideDirection,
        })
        const mesh = buildDoorPreviewMesh(node)
        const panels = mesh.children.filter((p) => p.name.startsWith('door-sliding-active'))
        expect(panels).toHaveLength(leafCount)
        const positions = [0, 0.5, 1].map((t) => {
          expect(poseDoorMovingParts(node, mesh, t)).toBe(true)
          return panels.map((p) => p.position.x)
        })
        const moving = positions[2]!.filter((x) => Math.abs(x) > 0.01)
        expect(moving).toHaveLength(leafCount === 4 ? 2 : 1)
        if (slidingStyle === 'bypass' || leafCount < 4)
          expect(moving.every((x) => (slideDirection === 'left' ? x < 0 : x > 0))).toBe(true)
        else expect(moving[0]! * moving[1]!).toBeLessThan(0)
        for (let index = 0; index < leafCount; index++) {
          expect(positions[0]![index]).toBeCloseTo(0)
          expect(positions[1]![index]).toBeCloseTo(positions[2]![index]! / 2)
          if (slidingStyle === 'bypass') {
            let pulls = 0
            panels[index]!.traverse((part) => {
              if (part.userData.slotId === 'hardware') pulls++
            })
            expect(pulls).toBeGreaterThan(0)
          }
        }
      })
    }
  }
}

for (const leafCount of [2, 3, 4] as const) {
  for (const slidingTracks of [2, 3, 4] as const) {
    if (slidingTracks > leafCount) continue
    for (const slideDirection of ['left', 'right'] as const) {
      test(`${leafCount} panels on ${slidingTracks} explicit tracks, stacking ${slideDirection}`, () => {
        const depth = 0.016 + 0.043 * slidingTracks
        const door = DoorNode.parse({
          doorType: 'sliding',
          leafCount,
          slidingTracks,
          slideDirection,
          width: 3,
          frameThickness: 0.02,
          frameDepth: depth,
          segments: [{ type: 'glass', heightRatio: 1, columnRatios: [1] }],
        })
        const root = buildDoorDraft(door)
        const groups = root.children.filter((c) => c.name.startsWith('door-sliding-active'))
        expect(groups.length).toBe(leafCount)
        const boxes = (t: number) => {
          expect(poseDoorMovingParts(door, root, t)).toBe(true)
          root.updateMatrixWorld(true)
          return groups.map((group) => new THREE.Box3().setFromObject(group))
        }
        const closed = boxes(0)
        expect(closed[0]!.min.x).toBeCloseTo(-1.48, 5)
        expect(closed.at(-1)!.max.x).toBeCloseTo(1.48, 5)
        for (let i = 1; i < leafCount; i++) {
          expect(closed[i - 1]!.max.x - closed[i]!.min.x).toBeCloseTo(0.032, 5)
        }
        expect(new Set(groups.map((g) => g.position.z)).size).toBe(slidingTracks)
        for (const t of [0, 0.25, 0.5, 0.75, 1]) {
          const current = boxes(t)
          for (let i = 0; i < current.length; i++) {
            const box = current[i]!
            expect(box.min.z).toBeGreaterThan(-depth / 2)
            expect(box.max.z).toBeLessThan(depth / 2)
            expect(box.min.x).toBeGreaterThan(-1.481)
            expect(box.max.x).toBeLessThan(1.481)
            for (const other of current.slice(i + 1)) expect(box.intersectsBox(other)).toBe(false)
          }
        }
        const open = boxes(1)
        const stacked = slideDirection === 'left' ? open[0]! : open.at(-1)!
        const stackedCount = open.filter((b) => Math.abs(b.min.x - stacked.min.x) < 1e-5).length
        expect(stackedCount).toBe(slidingTracks)
        if (leafCount === 3 && slidingTracks === 3) {
          expect(2.96 - (stacked.max.x - stacked.min.x)).toBeCloseTo(1.952, 5)
        }
      })
    }
  }
}

for (const leafCount of [2, 4, 6, 8] as const) {
  for (const slideDirection of ['left', 'right'] as const) {
    test(`${leafCount} folding panels pose toward ${slideDirection}`, () => {
      const node = DoorNode.parse({
        doorType: 'folding',
        width: 4,
        leafCount,
        slideDirection,
        operationState: 0,
      })
      const mesh = buildDoorPreviewMesh(node)
      const first = mesh.getObjectByName('door-fold-0')!
      const anchor = first.position.clone()
      for (const t of [0, 0.5, 1]) {
        expect(poseDoorMovingParts(node, mesh, t)).toBe(true)
        expect(first.position.equals(anchor)).toBe(true)
        for (let index = 0; index < leafCount; index++) {
          const panel = mesh.getObjectByName(`door-fold-${index}`)!
          expect(panel).toBeDefined()
          expect(Math.abs(panel.rotation.y)).toBeCloseTo(Math.PI * 0.44 * t * (index === 0 ? 1 : 2))
        }
      }
      if (leafCount >= 6) expect(Math.sign(anchor.x)).toBe(slideDirection === 'left' ? -1 : 1)
      poseDoorMovingParts(node, mesh, 0)
      expect(first.rotation.y).toBeCloseTo(0)
    })
  }
}
