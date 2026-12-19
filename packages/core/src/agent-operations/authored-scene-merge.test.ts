import { describe, expect, test } from 'bun:test'
import { type AuthorScenePayload, authorScenePayload } from '../agent-tools/author-scene'
import type { NodePatch } from '../lib/structure-kernel'
import type { AnyNode, CompiledGeometryScript } from '../schema'
import { planOwnedFloorOpenings } from '../systems/owned-floor-openings'
import {
  applySceneChanges,
  authorScene,
  authorSceneCeilingPoints,
  finalizeAuthorScene,
} from './index'
import type { SceneChanges } from './types'

type Scene = Record<string, AnyNode>
type Opening = AnyNode & {
  polygon: [number, number][]
  ownerId?: string
  source?: string
  surfaceId?: string
}

function scaffold(): Scene {
  const node = (id: string, type: string, parentId: string | null, children: string[]) =>
    ({
      id,
      object: 'node',
      type,
      name: id,
      parentId,
      visible: true,
      metadata: {},
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      children,
      ...(type === 'level' ? { level: 0 } : {}),
    }) as unknown as AnyNode
  return {
    site_1: node('site_1', 'site', null, ['building_1']),
    building_1: node('building_1', 'building', 'site_1', ['level_0']),
    level_0: node('level_0', 'level', 'building_1', []),
  }
}

const ceilingPoint = {
  sha256: 'a'.repeat(64),
  script: 'b'.repeat(64),
  language: 'three',
  mount: 'ceiling',
  params: {},
  manifest: {
    bounds: { min: [-0.03, -0.008, -0.03], max: [0.03, 0, 0.03] },
    parts: [],
    slots: [],
    lights: [],
    animations: [],
    params: [],
    triangles: 12,
    cutout: false,
    surfaces: [],
  },
} as unknown as CompiledGeometryScript

const storey = (prefix: string, w = 2) =>
  (
    [
      ['north', [-w, -2.5], [w, -2.5]],
      ['east', [w, -2.5], [w, 2.5]],
      ['south', [w, 2.5], [-w, 2.5]],
      ['west', [-w, 2.5], [-w, -2.5]],
    ] as const
  ).map(([id, start, end]) => ({
    id: prefix + id,
    start,
    end,
    height: 2.7,
    thickness: 0.12,
    // The ground floor's cladding paints the edge and sides of the plate above it.
    ...(prefix ? {} : { colorOutside: '#d8cfc0' }),
  }))

/** Two storeys, a stair rising from the ground floor; `start` is the foot of its flight. */
const house = (
  start: [number, number] | null,
  upper = true,
  w = 2,
  up = 'up-',
): AuthorScenePayload =>
  authorScenePayload.parse({
    levels: [
      {
        name: 'Ground floor',
        walls: storey('', w),
        rooms: [{ name: 'Hall', seed: [0, 0] }],
        stairs: start ? [{ start, width: 1 }] : [],
      },
      ...(upper
        ? [
            {
              name: 'First floor',
              elevation: 3,
              walls: storey(up, w),
              rooms: [{ name: 'Landing', seed: [0, 0] }],
            },
          ]
        : []),
    ],
  })

/** The same house, its ground floor split by a partition the stair's margin reaches over. */
/** The rooms are named so that the ceiling beyond the partition sorts first: the margin's cut is
 * drawn on it, the flush one on the hall's own. */
const split = (start: [number, number], partition = 'partition'): AuthorScenePayload => {
  const payload = house(start)
  const ground = payload.levels[0]!
  return authorScenePayload.parse({
    ...payload,
    levels: [
      {
        ...ground,
        walls: [
          ...ground.walls!,
          {
            id: partition,
            start: [-0.66, -2.5],
            end: [-0.66, 2.5],
            height: 2.7,
            thickness: 0.07,
          },
        ],
        rooms: [
          { name: 'Entrance', seed: [-1.5, 0] },
          { name: 'Kitchen', seed: [1, 0] },
        ],
      },
      ...payload.levels.slice(1),
    ],
  })
}

const changesOf = (patches: NodePatch[]): SceneChanges => ({
  create: patches.flatMap((p) => (p.op === 'create' ? [{ node: p.node }] : [])),
  update: patches.flatMap((p) => (p.op === 'update' ? [{ id: p.id, data: p.data }] : [])),
  delete: patches.flatMap((p) => (p.op === 'delete' ? [p.id] : [])),
})

/** As a host converts: prepare, commit, then the owned openings re-cut as its reconcile does. */
function convert(scene: Scene, payload: AuthorScenePayload) {
  const compiled = Object.fromEntries(
    authorSceneCeilingPoints(payload).map(({ id }) => [id, ceilingPoint]),
  )
  const outcome = authorScene(
    scene,
    { payload, compiled, replace: true, prepareOnly: true },
    { activeLevelId: 'level_0' },
  )
  const changes = finalizeAuthorScene(scene, outcome).changes
  return { scene: settle(applySceneChanges(scene, changes)), changes }
}

const settle = (scene: Scene) => {
  const patches = planOwnedFloorOpenings(scene)
  return patches.length ? applySceneChanges(scene, changesOf(patches)) : scene
}

const typed = (scene: Scene, type: string) =>
  Object.values(scene).filter((n) => n.type === type) as (AnyNode & Record<string, any>)[]
const cut = (scene: Scene) =>
  typed(scene, 'floor-opening').find((n) => n.source === 'stair') as Opening

/** A person sets the stair's opening margin; the host re-cuts what the stair owns. */
const flush = (scene: Scene) => {
  const [stair] = typed(scene, 'stair')
  return settle(
    applySceneChanges(scene, {
      update: [{ id: stair!.id, data: { openingOffset: 0 } as Partial<AnyNode> }],
    }),
  )
}

const span = (ring: [number, number][]): [number, number, number, number] => {
  const xs = ring.map((p) => p[0])
  const zs = ring.map((p) => p[1])
  return [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]
}

describe('authored scene merge: openings a stair cuts through a surface', () => {
  test('the margin a person set survives a revision that moves the stair; the outline is re-cut from it', () => {
    const base = convert(scaffold(), house([-1.2, -2.3])).scene
    const before = cut(base)
    const edited = flush(base)
    const narrow = cut(edited)
    expect(narrow.id).toBe(before.id)
    expect(narrow.polygon).not.toEqual(before.polygon)

    const { scene: moved } = convert(edited, house([1.2, -2.3]))
    const [stair] = typed(moved, 'stair')
    expect(stair!.openingOffset).toBe(0)
    const opening = cut(moved)
    expect(opening.id).toBe(before.id)
    // The planner gives this outline for the merged stair: nothing is left to settle.
    expect(
      planOwnedFloorOpenings(moved).filter((p) => p.op !== 'create' && p.id === opening.id),
    ).toEqual([])
    // Moved 2.4 m east with the stair, still without margin.
    const [a, b, c, d] = span(narrow.polygon)
    const [e, f, g, h] = span(opening.polygon)
    expect(e - a).toBeCloseTo(2.4, 6)
    expect(f - b).toBeCloseTo(2.4, 6)
    expect([g, h]).toEqual([c, d])

    // The same design again changes nothing on the opening.
    const again = convert(moved, house([1.2, -2.3]))
    expect(again.changes.update?.some((u) => u.id === opening.id)).toBe(false)
    expect(cut(again.scene)).toEqual(opening)
  })

  test('a design that rebuilds the plate carries the opening to the new plate, the margin kept', () => {
    const edited = flush(convert(scaffold(), house([-1.2, -2.3])).scene)
    const before = cut(edited)
    const { scene } = convert(edited, house([-1.2, -2.3], true, 2, 'upper-'))
    const opening = cut(scene)
    expect(opening.id).toBe(before.id)
    expect(opening.surfaceId).not.toBe(before.surfaceId)
    expect(scene[opening.surfaceId as string]?.type).toBe('slab')
    expect(edited[opening.surfaceId as string]).toBeUndefined()
    expect(typed(scene, 'stair')[0]!.openingOffset).toBe(0)
    expect(span(opening.polygon)).toEqual(span(before.polygon))
    expect(
      planOwnedFloorOpenings(scene).filter((p) => p.op !== 'create' && p.id === opening.id),
    ).toEqual([])
  })

  test('the margin moves the ceiling cut to another ceiling: the planner chose it, the revision keeps it', () => {
    const ceilingCut = (scene: Scene) =>
      typed(scene, 'floor-opening').find((n) => n.source === 'stair' && n.drawnOn === 'ceiling')!
    const base = convert(scaffold(), split([-1.2, -2.3])).scene
    const edited = flush(base)
    expect(ceilingCut(edited).surfaceId).not.toBe(ceilingCut(base).surfaceId)

    // Its walls renamed, the revision rebuilds the rooms and their ceilings.
    const { scene } = convert(edited, split([-1.2, -2.4], 'partition-b'))
    expect(typed(scene, 'stair')[0]!.openingOffset).toBe(0)
    const opening = ceilingCut(scene)
    expect(edited[opening.surfaceId as string]).toBeUndefined()
    expect(scene[opening.surfaceId as string]?.type).toBe('ceiling')
    expect(Object.keys(opening.legacyCeilingCuts ?? {})).toEqual([opening.surfaceId])
    const [a, b, c, d] = span(ceilingCut(edited).polygon)
    const [e, f, g, h] = span(opening.polygon)
    expect([e, f]).toEqual([a, b])
    expect(g - c).toBeCloseTo(-0.1, 6)
    expect(h - d).toBeCloseTo(-0.1, 6)
    expect(planOwnedFloorOpenings(scene).filter((p) => p.op !== 'create')).toEqual([])
  })

  test('a surface a person picked by hand is an edit: the overlapping change refuses, unapplied', () => {
    const edited = flush(convert(scaffold(), split([-1.2, -2.3])).scene)
    const opening = typed(edited, 'floor-opening').find(
      (n) => n.source === 'stair' && n.drawnOn === 'ceiling',
    )!
    const other = typed(edited, 'ceiling').find((n) => n.id !== opening.surfaceId)!
    const picked = applySceneChanges(edited, {
      update: [{ id: opening.id, data: { surfaceId: other.id } as Partial<AnyNode> }],
    })
    const kept = structuredClone(picked)
    expect(() => convert(picked, split([-1.2, -2.4]))).toThrow(
      /authored_edit_conflict|Both the design/,
    )
    expect(picked).toEqual(kept)
  })

  test('an outline reshaped by hand is still an edit and refuses the overlapping change, unapplied', () => {
    const edited = flush(convert(scaffold(), house([-1.2, -2.3])).scene)
    const opening = cut(edited)
    const reshaped = applySceneChanges(edited, {
      update: [
        {
          id: opening.id,
          data: { polygon: opening.polygon.map(([x, z]) => [x - 0.05, z]) } as Partial<AnyNode>,
        },
      ],
    })
    const kept = structuredClone(reshaped)
    expect(() => convert(reshaped, house([1.2, -2.3]))).toThrow(
      /authored_edit_conflict|Both the design/,
    )
    expect(reshaped).toEqual(kept)
  })

  test('an opening whose owner is gone or another kind is not re-cut: its edit refuses', () => {
    const edited = flush(convert(scaffold(), house([-1.2, -2.3])).scene)
    const opening = cut(edited)
    for (const data of [
      { ownerId: 'stair_elsewhere', polygon: opening.polygon.map(([x, z]) => [x, z + 0.05]) },
      { source: 'manual', polygon: opening.polygon.map(([x, z]) => [x, z + 0.05]) },
    ]) {
      const foreign = applySceneChanges(edited, {
        update: [{ id: opening.id, data: data as Partial<AnyNode> }],
      })
      expect(() => convert(foreign, house([1.2, -2.3]))).toThrow()
    }
  })

  test('a design without the stair: the margin set on the stair refuses, never its opening', () => {
    const base = convert(scaffold(), house([-1.2, -2.3])).scene
    const { scene } = convert(base, house(null))
    expect(typed(scene, 'stair')).toEqual([])
    expect(cut(scene)).toBeUndefined()
    const edited = flush(base)
    const [stair] = typed(edited, 'stair')
    expect(() => convert(edited, house(null))).toThrow(`Node ${stair!.id} was edited`)
  })

  test('a scene converted before, untouched, revises as it always did', () => {
    const base = convert(scaffold(), house([-1.2, -2.3])).scene
    const { scene } = convert(base, house([1.2, -2.3]))
    const [stair] = typed(scene, 'stair')
    expect(stair!.openingOffset).toBe(0.08)
    expect(
      planOwnedFloorOpenings(scene).filter((p) => p.op !== 'create' && p.id === cut(scene).id),
    ).toEqual([])
  })

  describe('slab faces the scene fills on load', () => {
    /** What migrateSlabSlots writes on load: the side's finish on every face that has none. */
    const loaded = (scene: Scene, riser?: string) =>
      applySceneChanges(scene, {
        update: typed(scene, 'slab')
          .filter((n) => n.slots?.side)
          .map((n) => ({
            id: n.id,
            data: {
              slots: {
                ...n.slots,
                edge: n.slots.side,
                riser: riser ?? n.slots.side,
                underside: n.slots.side,
              },
            } as Partial<AnyNode>,
          })),
      })

    test('the copy of the side finish does not keep a slab the design removes', () => {
      const base = convert(scaffold(), house(null)).scene
      const filled = loaded(base)
      expect(typed(filled, 'slab').some((n) => n.slots?.riser)).toBe(true)
      const { scene } = convert(filled, house(null, false))
      expect(typed(scene, 'level')).toHaveLength(1)
    })

    test('a face painted otherwise is an edit and refuses the removal', () => {
      const base = convert(scaffold(), house(null)).scene
      const painted = loaded(base, 'library:preset-black')
      expect(() => convert(painted, house(null, false))).toThrow(/was edited after conversion/)
    })
  })
})
