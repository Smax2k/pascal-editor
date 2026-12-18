// @ts-expect-error - the package does not include Bun globals
import { expect, test } from 'bun:test'
import { RoofNode, RoofSegmentNode } from '@pascal-app/core'
import { Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three'
import { flatDeckFaces } from './flat-deck'
import { generateMergedRoofGeometry } from './roof-recipe'

function rectangle(x: number, z: number, width: number, depth: number) {
  return RoofSegmentNode.parse({
    parentId: 'roof_terrace',
    roofType: 'flat',
    wallHeight: 0,
    pitch: 0,
    overhang: 0,
    position: [x + width / 2, 0, z + depth / 2],
    wallThickness: 0.3,
    width: width - 0.3,
    depth: depth - 0.3,
    deckThickness: 0.225,
    shingleThickness: 0.05,
  })
}

function deck(segments: RoofSegmentNode[]) {
  const roof = RoofNode.parse({ id: 'roof_terrace', children: segments.map((s) => s.id) })
  const graph = Object.fromEntries(segments.map((s) => [s.id, s]))
  const geometry = generateMergedRoofGeometry(roof, graph, false)
  const material = new MeshBasicMaterial()
  const mesh = new Mesh(geometry, material)
  const cast = (from: number[], direction: number[]) =>
    new Raycaster(
      new Vector3().fromArray(from),
      new Vector3().fromArray(direction),
    ).intersectObject(mesh)[0]
  return {
    geometry,
    cast,
    dispose: () => {
      geometry.dispose()
      material.dispose()
    },
  }
}

test('a joint in an L terrace has no internal rim or T-junction', () => {
  const { geometry, cast, dispose } = deck([rectangle(0, 0, 10, 4), rectangle(0, 4, 6, 4)])
  try {
    expect(geometry.groups.map((g) => [g.materialIndex, g.count])).toEqual([
      [3, 12],
      [1, 48],
    ])
    const position = geometry.getAttribute('position')
    let surface = 0
    for (let i = 0; i < geometry.groups[0]!.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map((j) =>
        new Vector3().fromBufferAttribute(position, geometry.index!.getX(i + j)),
      )
      const signedArea = b!.sub(a!).cross(c!.sub(a!)).y / 2
      expect(signedArea).toBeGreaterThan(0)
      surface += signedArea
    }
    expect(surface).toBeCloseTo(64, 6)
    expect(cast([8, 1, 6], [0, -1, 0])).toBeUndefined()
    for (const z of [1, 3.99999, 4, 4.00001, 7]) {
      expect(cast([3, 1, z], [0, -1, 0])?.point.y).toBeCloseTo(0.275, 6)
      expect(cast([3, -1, z], [0, 1, 0])?.point.y).toBeCloseTo(0, 6)
    }
    expect(cast([-1, 0.15, 3], [1, 0, 0])?.point.x).toBeCloseTo(0)
    expect(cast([7, 0.15, 7], [0, 0, -1])?.point.z).toBeCloseTo(4)
  } finally {
    dispose()
  }
})

test('a court stays open, with its vertical edges facing into the void', () => {
  const { cast, dispose } = deck([
    rectangle(0, 0, 8, 2),
    rectangle(0, 6, 8, 2),
    rectangle(0, 2, 2, 4),
    rectangle(6, 2, 2, 4),
  ])
  try {
    expect(cast([4, 1, 4], [0, -1, 0])).toBeUndefined()
    expect(cast([4, 0.1, 4], [1, 0, 0])?.point.x).toBeCloseTo(6)
    expect(cast([4, 1, 1], [0, -1, 0])?.point.y).toBeCloseTo(0.275)
  } finally {
    dispose()
  }
})

test('non-uniform, pitched or framed segments keep their normal recipe', () => {
  const a = rectangle(0, 0, 8, 4)
  const b = rectangle(0, 4, 6, 4)
  for (const patch of [
    { wallHeight: 1 },
    { pitch: 30 },
    { rotation: Math.PI / 2 },
    { fascia: true },
    { deckThickness: 0.22 },
    { roofType: 'gable' as const },
  ]) {
    expect(flatDeckFaces([a, { ...b, ...patch }])).toBeNull()
  }
})
