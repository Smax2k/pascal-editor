import { expect, test } from 'bun:test'
import {
  type AnyNode,
  automaticDownspoutUpdates,
  BuildingNode,
  createSceneApi,
  DownspoutNode,
  GutterNode,
  LevelNode,
  RoofNode,
  RoofSegmentNode,
  useScene,
} from '@pascal-app/core'
import { buildDownspoutGeometry, downspoutMeshPath } from './geometry'
import { computeDownspoutRouting, effectiveDownspoutTerminal } from './routing'
import { initializeAutomaticDownspoutSync } from './system'

test('only automatic ground fittings clear the surveyed grade, with the block seated at all four corners', () => {
  const bed = [-0.022, 0.022, -0.056, -0.012]
  const pipe = DownspoutNode.parse({
    lengthMode: 'to-ground',
    length: 2,
    metadata: { rainwaterBed: bed },
  })
  const path = downspoutMeshPath(pipe)
  expect(path.anchor).toBe(-2)
  expect(path.bottom[1] - path.anchor).toBeGreaterThan(0.1)
  const mesh = buildDownspoutGeometry(pipe)
  const points = mesh.getAttribute('position')
  const corners = [Infinity, Infinity, Infinity, Infinity]
  for (let i = 0; i < points.count; i++) {
    if (Math.abs(points.getX(i)) < 0.1) continue
    const index = (points.getZ(i) > path.bottom[2] + 0.17 ? 2 : 0) + (points.getX(i) > 0 ? 1 : 0)
    corners[index] = Math.min(corners[index]!, points.getY(i) - path.anchor)
  }
  mesh.dispose()
  for (const [i, height] of bed.entries()) expect(corners[i]).toBeCloseTo(height, 6)
  expect(downspoutMeshPath({ ...pipe, lengthMode: 'manual' }).bottom[1]).toBe(-2)
  expect(downspoutMeshPath({ ...pipe, terminal: 'straight' }).bottom[1]).toBe(-2)
  expect(downspoutMeshPath({ ...pipe, terminal: 'kickout' }).bottom[1]).toBeCloseTo(-1.95, 6)
  expect(downspoutMeshPath({ ...pipe, length: 0.1 }).omitSplash).toBe(true)
})

test('a scene replacement updates the rendered pipe once, preserving its ground fitting and manual length', () => {
  const building = BuildingNode.parse({})
  const low = LevelNode.parse({ parentId: building.id, level: 0, height: 3 })
  const high = LevelNode.parse({ parentId: building.id, level: 1 })
  const roof = RoofNode.parse({ parentId: high.id, position: [0, 3, 0] })
  const segment = RoofSegmentNode.parse({ parentId: roof.id })
  const gutter = GutterNode.parse({
    parentId: segment.id,
    roofSegmentId: segment.id,
    position: [0, 0, 3.26],
    profile: 'half-round',
    size: 0.065,
    outlets: [{ id: 'outlet_1', offset: 0 }],
  })
  const pipe = DownspoutNode.parse({
    parentId: segment.id,
    gutterId: gutter.id,
    outletId: 'outlet_1',
    lengthMode: 'to-ground',
  })
  const lower = RoofNode.parse({ parentId: low.id, position: [0, 2.5, 4] })
  const deck = RoofSegmentNode.parse({
    parentId: lower.id,
    roofType: 'shed',
    pitch: 6,
    depth: 2,
    metadata: { rainwaterLanding: true },
  })
  const original = Object.fromEntries(
    [building, low, high, roof, segment, gutter, pipe, lower, deck].map((node) => [node.id, node]),
  )
  const initial = useScene.getState()
  useScene.setState({ nodes: original, rootNodeIds: [building.id], readOnly: false })
  const sceneApi = createSceneApi(useScene)
  let writes = 0
  const stop = initializeAutomaticDownspoutSync({
    ...sceneApi,
    applyChanges(changes) {
      writes++
      sceneApi.applyChanges!(changes)
    },
  })
  const routing = computeDownspoutRouting(gutter, segment, pipe.outletId)
  const current = () => sceneApi.nodes()[pipe.id] as DownspoutNode
  const bottom = () => {
    const geometry = buildDownspoutGeometry(current(), routing)
    geometry.computeBoundingBox()
    const y = geometry.boundingBox!.min.y
    geometry.dispose()
    return y
  }
  const replace = (node: AnyNode) => {
    useScene.setState({ nodes: { ...sceneApi.nodes(), [node.id]: node } })
  }
  try {
    expect(writes).toBe(1)
    expect(effectiveDownspoutTerminal(current())).toBe('kickout')
    // Measure the actual lowest vertex, including the side of the open mouth.
    expect(bottom() + current().length).toBeGreaterThan(-0.035)
    expect(automaticDownspoutUpdates(sceneApi.nodes())).toEqual([])
    replace({ ...deck, metadata: {} })
    expect(writes).toBe(2)
    expect(effectiveDownspoutTerminal(current())).toBe('splash')
    expect(bottom() + current().length).toBeCloseTo(0, 6)
    replace(deck)
    expect(writes).toBe(3)
    replace({ ...current(), lengthMode: 'manual', length: 1.73 })
    replace({ ...deck, position: [0, 0.2, 0] })
    expect(writes).toBe(3)
    expect(current().length).toBe(1.73)
    expect(effectiveDownspoutTerminal(current())).toBe('splash')
    expect(bottom() + current().length).toBeLessThan(-0.06)
  } finally {
    stop()
    useScene.setState(initial, true)
  }
})
