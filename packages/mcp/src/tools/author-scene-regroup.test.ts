import { describe, expect, test } from 'bun:test'
import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { SceneBridge } from '../bridge/scene-bridge'
import { createSceneOperations } from '../operations'
import { createPascalMcpServer } from '../server'
import type { GeometryScriptHost } from './add-object'

// A revision that regroups the rooms of a plate, through a real client and the real bridge: the
// plate of a room that stays stays (the reconciler's to reshape), never a plate written over it.

const host = {
  assertActive: async () => {},
  compile: async () => {
    throw new Error('no module in these designs')
  },
  storeArtifact: async () => 'artifact',
  readArtifact: async () => null,
} as unknown as GeometryScriptHost

const wall = (id: string, start: number[], end: number[]) => ({
  id,
  start,
  end,
  height: 2.7,
  thickness: 0.12,
})
const box = [
  wall('n', [-2, -2.5], [2, -2.5]),
  wall('e', [2, -2.5], [2, 2.5]),
  wall('s', [2, 2.5], [-2, 2.5]),
  wall('w', [-2, 2.5], [-2, -2.5]),
  wall('mid', [-2, 0], [2, 0]),
]
const two = {
  levels: [
    {
      name: 'Ground floor',
      walls: box,
      rooms: [
        { name: 'Bedroom', seed: [0, -1] },
        { name: 'Study', seed: [0, 1] },
      ],
    },
  ],
}
/** The bedroom stays as it was; the study beside it is divided in two. */
const three = {
  levels: [
    {
      name: 'Ground floor',
      walls: [...box, wall('split', [0, 0], [0, 2.5])],
      rooms: [
        { name: 'Bedroom', seed: [0, -1] },
        { name: 'Study', seed: [-1, 1] },
        { name: 'Den', seed: [1, 1] },
      ],
    },
  ],
}

/** A client on a server with a scene of its own: the default one, or the scene `json` saved. */
async function open(json?: unknown) {
  const bridge = new SceneBridge()
  bridge.setScene({}, [], { materials: {} })
  const operations = createSceneOperations({ bridge })
  if (json) bridge.loadJSON(json as never)
  else operations.loadDefault()
  bridge.setActiveScene({ id: 'scene_test', name: 'Test' } as never)
  const server = createPascalMcpServer({ bridge, operations, geometryScripts: host })
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0' })
  await Promise.all([server.connect(b), client.connect(a)])
  const author = async (payload: unknown) => {
    const result = await client.callTool({
      name: 'author_scene',
      arguments: { payload, replace: true },
    })
    return result
  }
  return { bridge, client, author }
}

type Node = Record<string, any>
const all = (bridge: SceneBridge) => Object.values(bridge.getNodes()) as Node[]
const of = (bridge: SceneBridge, type: string) => all(bridge).filter((n) => n.type === type)
const zoneNamed = (bridge: SceneBridge) =>
  new Map(of(bridge, 'zone').map((z) => [z.id as string, z.name as string]))
const round = (ring: number[][]) => ring.map((p) => p.map((v) => Math.round(v * 1e6) / 1e6))
/** The floors and ceilings by room name, as geometry: comparable across ids. */
const construction = (bridge: SceneBridge) => {
  const names = zoneNamed(bridge)
  return {
    plates: of(bridge, 'slab')
      .map((s) => ({
        role: s.plateRole ?? null,
        rooms: (s.zoneIds ?? []).map((id: string) => names.get(id)).sort(),
        polygon: round(s.polygon ?? []),
        holes: (s.holes ?? []).map(round),
      }))
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    ceilings: of(bridge, 'ceiling')
      .map((c) => ({ room: names.get(c.zoneId), polygon: round(c.polygon ?? []) }))
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    floorsOff: of(bridge, 'zone')
      .filter((z) => z.hasFloor === false || z.hasCeiling === false)
      .map((z) => z.name),
  }
}

describe('author_scene: a revision that regroups the rooms of a plate', () => {
  test('the plate of the room that stays keeps its id, its role and every room, as a fresh build has them', async () => {
    const { bridge, author } = await open()
    {
      const r = await author(two)
      expect(r.isError, JSON.stringify(r.content)).not.toBe(true)
    }
    const [plate] = of(bridge, 'slab')
    const bedroom = of(bridge, 'zone').find((z) => z.name === 'Bedroom')!

    const revised = await author(three)
    expect(revised.isError, JSON.stringify(revised.content)).not.toBe(true)
    const slabs = of(bridge, 'slab')
    expect(slabs.map((s) => [s.id, s.plateRole])).toEqual([[plate!.id, 'base']])
    expect(slabs[0]!.zoneIds).toContain(bedroom.id)
    expect(slabs[0]!.zoneIds).toHaveLength(3)
    const issues = (revised.structuredContent as { verify: { byType: Record<string, number> } })
      .verify.byType
    expect(issues.room_floor_replaced).toBeUndefined()

    const fresh = await open()
    expect((await fresh.author(three)).isError).not.toBe(true)
    expect(construction(bridge)).toEqual(construction(fresh.bridge))
    expect(construction(bridge).floorsOff).toEqual([])
  })

  test('saved and loaded, the same design again changes nothing; a paint on the plate is kept', async () => {
    const first = await open()
    await first.author(two)
    const [plate] = of(first.bridge, 'slab')
    first.bridge.applyPatch([
      {
        op: 'update',
        id: plate!.id,
        data: { slots: { ...(plate!.slots ?? {}), edge: 'library:preset-black' } },
      } as never,
    ])
    expect((await first.author(three)).isError).not.toBe(true)
    expect(of(first.bridge, 'slab').map((s) => [s.id, s.plateRole, s.zoneIds.length])).toEqual([
      [plate!.id, 'base', 3],
    ])
    expect(of(first.bridge, 'slab')[0]!.slots?.edge).toBe('library:preset-black')

    const again = await open(JSON.parse(JSON.stringify(first.bridge.exportJSON())))
    const loaded = again.bridge
    const before = construction(loaded)
    const nodes = structuredClone(loaded.getNodes())
    const repeated = await again.author(three)
    expect(repeated.isError, JSON.stringify(repeated.content)).not.toBe(true)
    expect(construction(loaded)).toEqual(before)
    const slab = (bridge: SceneBridge) => of(bridge, 'slab')[0]!
    expect(slab(loaded).id).toBe(plate!.id)
    expect(slab(loaded).slots?.edge).toBe('library:preset-black')
    expect(Object.keys(loaded.getNodes()).sort()).toEqual(Object.keys(nodes).sort())
  })

  test('an edit the regrouping design also changes is refused before anything is written', async () => {
    const { bridge, author } = await open()
    await author(two)
    const mid = of(bridge, 'wall').find((w) => w.metadata?.authorScene && w.start?.[1] === 0)!
    bridge.applyPatch([{ op: 'update', id: mid.id, data: { thickness: 0.2 } } as never])
    const before = JSON.stringify(bridge.exportJSON())
    const changed = structuredClone(three)
    changed.levels[0]!.walls = changed.levels[0]!.walls.map((w) =>
      w.id === 'mid' ? { ...w, thickness: 0.15 } : w,
    )
    const refused = await author(changed)
    expect(refused.isError).toBe(true)
    expect(JSON.stringify(refused.content)).toContain('authored_edit_conflict')
    expect(JSON.stringify(bridge.exportJSON())).toBe(before)
  })
})
