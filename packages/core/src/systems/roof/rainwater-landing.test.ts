import { describe, expect, test } from 'bun:test'
import { FLAT_GROUND_Y } from '../../lib/site-ground-height'
import { encodeTerrainField } from '../../lib/terrain-codec'
import { createTerrainField } from '../../lib/terrain-field'
import { BuildingNode } from '../../schema/nodes/building'
import { DownspoutNode } from '../../schema/nodes/downspout'
import { GutterNode } from '../../schema/nodes/gutter'
import { LevelNode } from '../../schema/nodes/level'
import { RoofNode } from '../../schema/nodes/roof'
import { RoofSegmentNode } from '../../schema/nodes/roof-segment'
import { SiteNode } from '../../schema/nodes/site'
import type { AnyNode, AnyNodeId } from '../../schema/types'
import { affectedAutomaticDownspoutIds, automaticDownspoutUpdates } from './automatic-downspout'

const quarter = Math.PI / 2
const site = SiteNode.parse({})
const building = BuildingNode.parse({ position: [4, 0.3, 5], rotation: [0, quarter, 0] })
const low = LevelNode.parse({ parentId: building.id, level: 0, height: 3, baseElevation: 0.1 })
const high = LevelNode.parse({ parentId: building.id, level: 1, baseElevation: 0.2 })
const upperRoof = RoofNode.parse({ parentId: high.id, position: [0, 2.4, 1], rotation: quarter })
const source = RoofSegmentNode.parse({
  parentId: upperRoof.id,
  position: [1, 0.1, 0],
  rotation: -quarter,
  pitch: 0,
  wallHeight: 0,
  depth: 4,
  overhang: 0.3,
})
const gutter = GutterNode.parse({
  roofSegmentId: source.id,
  parentId: source.id,
  position: [0, 0, -2.26],
  rotation: Math.PI,
  length: 4,
  profile: 'half-round',
  size: 0.065,
  outlets: [{ id: 'outlet_north', offset: 1.8 }],
})
const pipe = DownspoutNode.parse({
  parentId: source.id,
  gutterId: gutter.id,
  outletId: 'outlet_north',
  metadata: { generatedBy: 'default-downspout', label: 'north' },
})
const lowerRoof = RoofNode.parse({ parentId: low.id, position: [0, 2.4, -2], rotation: quarter })
const deck = RoofSegmentNode.parse({
  parentId: lowerRoof.id,
  position: [1, 0.1, 0],
  rotation: quarter,
  roofType: 'shed',
  width: 4,
  depth: 2,
  wallHeight: 0.2,
  pitch: 6,
  deckThickness: 0.126,
  shingleThickness: 0.014,
  metadata: { rainwaterLanding: true },
})
const graph = (...extras: AnyNode[]): Record<AnyNodeId, AnyNode> =>
  Object.fromEntries(
    [site, building, low, high, upperRoof, source, gutter, pipe, lowerRoof, ...extras].map(
      (node) => [node.id, node],
    ),
  )

// Independently survey the local section: mouth 34.5 mm radius + 20 mm
// standoff + 80 mm kick beyond the wall. The two roofs face opposite ways.
const outletY = 0.3 + 0.1 + 3 + 0.2 + 2.4 + 0.1 + 0.04 - 0.065
const ground = outletY - FLAT_GROUND_Y
const cover = (distance: number) =>
  0.3 +
  0.1 +
  2.4 +
  0.1 +
  0.2 +
  (2 - distance) * Math.tan(Math.PI / 30) +
  0.14 / Math.cos(Math.PI / 30)

describe('automatic discharge on a lower shed', () => {
  test('measures at the kicked mouth, using rotated roof frames, storeys and normal thicknesses', () => {
    const nodes = graph(deck)
    const { data } = automaticDownspoutUpdates(nodes)[0]!
    expect(data.length).toBeCloseTo(outletY - cover(0.1345) - 0.06, 8)
    expect(data.metadata).toEqual({ ...pipe.metadata, rainwaterDischarge: 'kickout' })
    expect(pipe.terminal).toBe('splash')
    const landed = { ...pipe, ...data }
    expect(automaticDownspoutUpdates(graph(deck, landed))).toEqual([])
    expect(automaticDownspoutUpdates(graph(landed))[0]?.data).toEqual({
      length: ground,
      metadata: pipe.metadata,
    })
    expect(
      automaticDownspoutUpdates(graph(deck, { ...pipe, terminal: 'straight' }))[0]?.data.length,
    ).toBeCloseTo(outletY - cover(0.0545) - 0.06, 8)
  })

  test('chooses the first marked cover below the outlet, within this building only', () => {
    const nearer = RoofSegmentNode.parse({ ...deck, id: 'rseg_nearer', wallHeight: 0.6 })
    const above = RoofSegmentNode.parse({ ...deck, id: 'rseg_above', wallHeight: 8 })
    const other = BuildingNode.parse({})
    const elsewhere = LevelNode.parse({ parentId: other.id, level: 0 })
    const neighbour = RoofNode.parse({ parentId: elsewhere.id, position: [0, 4, -3] })
    const foreign = RoofSegmentNode.parse({ ...deck, id: 'rseg_foreign', parentId: neighbour.id })
    for (const pair of [
      [nearer, deck],
      [deck, nearer],
    ]) {
      const nodes = graph(...pair, above, other, elsewhere, neighbour, foreign)
      expect(automaticDownspoutUpdates(nodes)[0]?.data.length).toBeCloseTo(
        outletY - cover(0.1345) - 0.46,
        8,
      )
    }
  })

  test('checks clipped corners, edge trims and both legs of a kickout', () => {
    const cut = (trim: Partial<RoofSegmentNode['trim']>) =>
      automaticDownspoutUpdates(graph(RoofSegmentNode.parse({ ...deck, trim })))[0]!.data
    expect(cut({ backRightX: 0.5, backRightZ: 0.5 }).length).toBeCloseTo(ground, 8)
    expect(cut({ right: 0.3 }).length).toBeCloseTo(ground, 8)
    expect(cut({ back: 0.18 }).length).toBeCloseTo(ground, 8)
    expect(cut({ back: 0.09 }).length).toBeCloseTo(outletY - cover(0.1345) - 0.06, 8)
    const atEdge = cut({ front: 1.9 })
    expect(atEdge.length).toBeCloseTo(outletY - cover(0.0545) - 0.06, 8)
    expect(atEdge.metadata?.rainwaterDischarge).toBe('straight')
  })

  test('uses the transformed mouth on a surveyed site; a marked roof wins over either grade', () => {
    const field = createTerrainField({ rows: 2, cols: 2, spacing: 10, step: 0.001 })
    field.heights.set([0, 1000, 2000, 3000])
    const surveyed = { ...site, terrain: encodeTerrainField(field) }
    const grade = (4 - 2.1345) * 0.1 + (5 + 1.8) * 0.2
    const { data } = automaticDownspoutUpdates(graph(surveyed))[0]!
    expect(data.length).toBeCloseTo(outletY - grade, 8)
    // At the rotated mouth, moving outward decreases world X; moving
    // along the gutter increases world Z. Sample all four block corners.
    const bed = data.metadata?.rainwaterBed as number[]
    const expected = [-0.022, 0.022, -0.056, -0.012]
    for (const [i, height] of expected.entries()) expect(bed[i]).toBeCloseTo(height, 8)
    const onGround = { ...pipe, ...data }
    expect(automaticDownspoutUpdates(graph(surveyed, onGround))).toEqual([])
    expect(automaticDownspoutUpdates(graph(onGround))[0]?.data.metadata).toEqual(pipe.metadata)
    expect(automaticDownspoutUpdates(graph(surveyed, onGround, deck))).toEqual(
      automaticDownspoutUpdates(graph(deck)),
    )
    expect(automaticDownspoutUpdates(graph(surveyed, deck))).toEqual(
      automaticDownspoutUpdates(graph(deck)),
    )
  })

  test('legacy defaults follow the grade; manual pipes and unmarked roofs stay independent', () => {
    expect(automaticDownspoutUpdates(graph({ ...deck, metadata: {} }))[0]?.data.length).toBeCloseTo(
      ground,
      8,
    )
    expect(automaticDownspoutUpdates(graph(deck, { ...pipe, lengthMode: 'manual' }))).toEqual([])
    expect(automaticDownspoutUpdates(graph(deck, { ...pipe, metadata: {} }))).toEqual([])
    const before = graph(deck)
    for (const after of [graph(), graph({ ...deck, metadata: {} })]) {
      expect([...affectedAutomaticDownspoutIds(after, before, [deck.id])]).toEqual([pipe.id])
    }
    expect(affectedAutomaticDownspoutIds(before, before, [low.id], new Set())).toHaveProperty(
      'size',
      0,
    )
    expect([...affectedAutomaticDownspoutIds(before, before, [gutter.id])]).toEqual([pipe.id])
  })
})
