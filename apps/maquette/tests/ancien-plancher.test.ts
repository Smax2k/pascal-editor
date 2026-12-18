import { expect, test } from 'bun:test'
import type { AnyNode, AnyNodeId } from '@pascal-app/core'
import { ancienPlancher } from '../src/ancien-plancher'

// Extrait du témoin fictif plat20, avec les identifiants du convertisseur
// historique et la numérotation des arêtes telle qu'elle figure dans le JSON.
const batiment = 'building_cvvbjdleceqbzpjl'
const rdc = 'level_ase4f9aab3'
const vs = 'level_a5ebfd2ecca2c165'
const plancher = 'block_51378d0f6fc2a6a4'
const chape = 'block_133f362999f0f8a0'
const generatedBy = 'plan-maison-3d:soubassement'

function bloc(id: string, name: string, y: number, h: number, body: string) {
  const sommets = (s: string) => [...s].map((n) => `v${n}`)
  return {
    object: 'node',
    type: 'block',
    id,
    parentId: rdc,
    name,
    visible: true,
    children: [] as string[],
    metadata: { generatedBy },
    rotation: 0,
    position: [5.8, y, 4.3],
    topology: {
      vertices: Array.from({ length: 8 }, (_, i) => ({
        id: `v${i}`,
        position: [[0, 3].includes(i % 4) ? -5.8 : 5.8, i < 4 ? 0 : h, i % 4 < 2 ? -4.3 : 4.3],
      })),
      edges: '01 12 23 03 47 67 56 45 04 15 26 37'.split(' ').map((s) => ({
        id: `e${sommets(s).join('-')}`,
        vertexIds: sommets(s),
      })),
      faces: '0123 4765 0451 1562 2673 3740'.split(' ').map((s, i) => ({
        id: `f${i}`,
        vertexIds: sommets(s),
        materialSlot: 'body',
      })),
    },
    slots: { body },
    slotNames: { body: name },
  }
}

function temoin() {
  return {
    [batiment]: { type: 'building', id: batiment, position: [0, -0.05, 0] },
    [rdc]: {
      type: 'level',
      id: rdc,
      level: 0,
      parentId: batiment,
      baseElevation: 0,
      children: ['slab_a', chape, plancher],
    },
    [vs]: {
      type: 'level',
      id: vs,
      level: -1,
      name: 'Vide sanitaire',
      parentId: batiment,
      metadata: { generatedBy },
    },
    slab_a: {
      type: 'slab',
      id: 'slab_a',
      parentId: rdc,
      plateRole: 'base',
      visible: true,
      autoFromWalls: true,
      thickness: 0.05,
      elevation: 0.05,
      holes: [],
      polygon: [
        [0, 0],
        [11.6, 0],
        [11.6, 8.6],
        [0, 8.6],
      ],
    },
    [plancher]: bloc(plancher, 'Plancher bas', -0.27, 0.2, '#bdb9b1'),
    [chape]: bloc(chape, 'Chape et sol', -0.07, 0.07, '#d4cfc5'),
  }
}

function lire(nodes: ReturnType<typeof temoin>) {
  return ancienPlancher(nodes as unknown as Record<AnyNodeId, AnyNode>)
}

test('ancien export : appui sous la dalle, sans mutation ni cumul au rechargement', async () => {
  const source = temoin()
  const original = structuredClone(source)
  const resultat = await lire(source)
  expect(source).toEqual(original)
  expect(resultat[plancher]).toEqual({ ...source[plancher], position: [5.8, -0.32, 4.3] })
  expect(resultat[chape]).toEqual({ ...source[chape], position: [5.8, -0.12, 4.3] })
  expect(resultat[vs]).toBe(source[vs])
  expect(resultat.slab_a).toBe(source.slab_a)
  expect(await ancienPlancher(resultat)).toBe(resultat)
})

test('ni les nouveaux exports, ni les couples incomplets ou retouchés ne sont déplacés', async () => {
  const cas: ((n: ReturnType<typeof temoin>) => void)[] = [
    (n) => {
      n[chape].position[1] = -0.12
      n[plancher].position[1] = -0.32
    },
    (n) => {
      n[plancher].position[0] += 0.001
    },
    (n) => {
      n[plancher].slots.body = '#112233'
    },
    (n) => {
      n[chape].topology.vertices[3].position[2] += 0.001
    },
    (n) => {
      n[chape].topology.faces[1].vertexIds.reverse()
    },
    (n) => {
      n[chape].children.push('item_1')
    },
    (n) => {
      n[chape].metadata.generatedBy = 'autre'
    },
    (n) => {
      n[chape].id = 'block_copie'
    },
    (n) => {
      n[plancher].rotation = Math.PI
    },
    (n) => {
      Object.assign(n[plancher], { supportSlabId: 'ground' })
    },
    (n) => {
      n.slab_a.thickness = 0.04
    },
    (n) => {
      n.slab_a.polygon[1][0] = 11
    },
    (n) => {
      Reflect.deleteProperty(n, vs)
    },
    (n) => {
      Reflect.deleteProperty(n, plancher)
    },
  ]
  for (const modifier of cas) {
    const source = temoin()
    modifier(source)
    expect(await lire(source)).toBe(source)
  }
})
