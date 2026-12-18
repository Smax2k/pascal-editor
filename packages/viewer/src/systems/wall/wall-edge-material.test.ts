import { expect, test } from 'bun:test'
import { WallNode } from '@pascal-app/core'
import { createSurfaceRoleMaterial } from '../../lib/materials'
import { getMaterialsForWall } from './wall-materials'

test('a gable seam cannot expose a coplanar wall cap; only the edge slot is biased', () => {
  const wall = WallNode.parse({ start: [0, 0], end: [0, 8.6], height: 2.55 })
  const base = createSurfaceRoleMaterial('wall', 'clay')
  const [cap, front, back] = getMaterialsForWall(wall).visible
  expect(cap).not.toBe(base)
  expect(cap?.polygonOffset).toBe(true)
  expect(cap?.polygonOffsetFactor).toBeGreaterThan(0)
  expect(base.polygonOffset).toBe(false)
  expect(front?.polygonOffset).toBe(false)
  expect(back?.polygonOffset).toBe(false)
  expect(getMaterialsForWall(wall, 'rendered', false).visible[0]).toBe(base)
})
