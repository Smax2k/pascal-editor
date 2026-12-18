import { expect, test } from 'bun:test'
import { type AnyNode, DoorNode, LevelNode, SlabNode, WallNode, ZoneNode } from '@pascal-app/core'
import { Mesh, type MeshStandardMaterial, Raycaster, Vector3 } from 'three'
import { createSlabDependencyTracker } from '../dependency-tracker'
import { buildSlabGeometry } from '../geometry'
import { resolveSlabGeometryContext } from '../plain-geometry'

const wood = '#b88b5b'

function house() {
  const room = ZoneNode.parse({
    id: 'zone_room',
    name: 'Living room',
    parentId: 'level_0',
    spaceRole: 'room',
    polygon: [
      [0.15, 0.15],
      [10.45, 0.15],
      [10.45, 15.35],
      [0.15, 15.35],
    ],
    floor: { finish: wood, pattern: 'boards' },
  })
  const plate = SlabNode.parse({
    id: 'slab_base',
    parentId: 'level_0',
    plateRole: 'base',
    zoneIds: [room.id],
    boundary: 'auto',
    autoFromWalls: true,
    elevation: 0.05,
    thickness: 0.05,
    polygon: [
      [0, 0],
      [10.6, 0],
      [10.6, 15.5],
      [0, 15.5],
    ],
  })
  const wall = (
    id: string,
    start: number[],
    end: number[],
    front: boolean,
    children: string[] = [],
  ) =>
    WallNode.parse({
      id,
      parentId: 'level_0',
      start,
      end,
      children,
      thickness: 0.3,
      frontSide: front ? 'exterior' : 'interior',
      backSide: front ? 'interior' : 'exterior',
    })
  const south = wall('wall_s', [0.15, 15.35], [10.45, 15.35], true, ['door_b1', 'door_b2'])
  const north = wall('wall_n', [0.15, 0.15], [10.45, 0.15], false, ['door_p1'])
  const west = wall('wall_w', [0.15, 0.15], [0.15, 15.35], true, ['door_w'])
  const east = wall('wall_e', [10.45, 0.15], [10.45, 15.35], false)
  const slider = (
    id: string,
    parentId: string,
    x: number,
    width: number,
    tracks: number,
    depth: number,
  ) =>
    DoorNode.parse({
      id,
      parentId,
      wallId: parentId,
      doorType: 'sliding',
      width,
      height: 2.15,
      leafCount: tracks,
      slidingTracks: tracks,
      position: [x, 1.075, depth / 2 - 0.15],
      frameDepth: depth,
      threshold: false,
    })
  const b1 = slider('door_b1', south.id, 2.55, 3, 3, 0.145)
  const b2 = slider('door_b2', south.id, 7.85, 2.4, 2, 0.102)
  const w = slider('door_w', west.id, 5, 2.4, 2, 0.102)
  const p1 = DoorNode.parse({
    id: 'door_p1',
    wallId: north.id,
    parentId: north.id,
    position: [2.855, 1.075, 0.11],
    height: 2.15,
    width: 0.93,
    frameDepth: 0.08,
    rotation: [0, Math.PI, 0],
  })
  const children = [south, north, east, west, plate, room]
  const level = LevelNode.parse({ id: 'level_0', level: 0, children: children.map((n) => n.id) })
  const nodes: Record<string, AnyNode> = Object.fromEntries(
    [...children, level, b1, b2, w, p1].map((n) => [n.id, n]),
  )
  const render = () => {
    const group = buildSlabGeometry(plate, resolveSlabGeometryContext(plate, nodes))
    group.updateMatrixWorld(true)
    return (x: number, z: number) => {
      const hits = new Raycaster(new Vector3(x, 1, z), new Vector3(0, -1, 0))
        .intersectObject(group)
        .filter((h) => h.object instanceof Mesh && h.face!.normal.y > 0.99)
      expect(hits.length).toBe(1)
      expect(hits[0]!.point.y).toBeCloseTo(0.05, 6)
      const mesh = hits[0]!.object as Mesh
      const material = mesh.material as MeshStandardMaterial
      return { color: `#${material.color.getHexString()}`, role: mesh.userData.paintRole }
    }
  }
  return { room, plate, south, b1, nodes, render }
}

test('B1/B2: one flat sill between jambs, including under the runners, independent of travel', () => {
  const { render, b1 } = house()
  for (const state of [0, 1]) {
    b1.operationState = state
    const at = render()
    for (const [left, right] of [
      [1.2, 4.2],
      [6.8, 9.2],
    ] as const) {
      for (const x of [left + 0.001, left + 0.413, right - 0.001]) {
        for (const z of [15.201, 15.25, 15.499])
          expect(at(x, z)).toEqual({ color: '#bdb9b1', role: 'room:zone_room' })
        expect(at(x, 15.199).color).toBe(wood)
      }
      for (const x of [left - 0.001, right + 0.001]) expect(at(x, 15.42).role).toBe('surface')
    }
    expect(at(0.018, 5.022).color).toBe('#bdb9b1')
    expect(at(0.301, 5.022).color).toBe(wood)
    expect(at(3.08, 0.219).color).toBe('#bdb9b1')
    expect(at(3.08, 0.221).color).toBe(wood)
  }
})

test('manual region in the opening, whole-room paint and interior doors retain their finish', () => {
  const { room, south, render } = house()
  room.floor!.regions = [
    {
      id: 'custom',
      finish: '#123456',
      polygon: [
        [2, 15],
        [3, 15],
        [3, 15.5],
        [2, 15.5],
      ],
    },
  ]
  const at = render()
  expect(at(2.211, 15.411)).toEqual({ role: 'room:zone_room/custom', color: '#123456' })
  expect(at(3.411, 15.411).color).toBe('#bdb9b1')
  south.frontSide = 'interior'
  expect(render()(3.411, 15.411).color).toBe(wood)
  south.frontSide = 'exterior'
  room.floor = { finish: '#357924' }
  expect(render()(3.411, 15.411).color).toBe('#357924')
})

test('frame and exterior changes invalidate the plate, operating a leaf does not', () => {
  const { plate, nodes, south, b1 } = house()
  const update = createSlabDependencyTracker(nodes)
  const open = { ...nodes, [b1.id]: { ...b1, operationState: 1 } }
  expect(update(open)).not.toContain(plate.id)
  const depth = { ...nodes, [b1.id]: { ...b1, frameDepth: 0.12 } }
  expect(update(depth)).toContain(plate.id)
  expect(update({ ...depth, [south.id]: { ...south, frontSide: 'interior' } })).toContain(plate.id)
})
