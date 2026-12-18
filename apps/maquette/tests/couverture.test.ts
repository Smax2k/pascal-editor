import { describe, expect, test } from 'bun:test'
import {
  type AnyNode,
  type AnyNodeId,
  BlockNode,
  BuildingNode,
  createBoxBlockTopology,
  LevelNode,
  RoofNode,
  RoofSegmentNode,
  SlabNode,
} from '@pascal-app/core'
import { lireEmprise, lireNiveaux } from '../src/chargement'
import { hauteursFacade } from '../src/hauteurs'
import type { Facade } from '../src/profil'

const graphe = (...liste: AnyNode[]) =>
  Object.fromEntries(liste.map((n) => [n.id, n])) as Record<AnyNodeId, AnyNode>

const maison = BuildingNode.parse({
  position: [0, 0.45, 0],
  children: ['level_sol', 'level_haut'],
})
const rdc = LevelNode.parse({
  id: 'level_sol',
  parentId: maison.id,
  level: 0,
  height: 2.55,
  children: ['slab_sol'],
})
const sol = SlabNode.parse({
  id: 'slab_sol',
  parentId: rdc.id,
  elevation: 0.05,
  plateRole: 'base',
  polygon: [
    [0, 0],
    [12, 0],
    [12, 8],
    [0, 8],
  ],
})
const haut = LevelNode.parse({
  id: 'level_haut',
  parentId: maison.id,
  level: 1,
  children: ['roof_toit'],
  metadata: { role: 'roof' },
})
const toit = RoofNode.parse({
  id: 'roof_toit',
  parentId: haut.id,
  position: [6, 0, 4],
  children: ['rseg_principal', 'rseg_aile'],
})
const principal = RoofSegmentNode.parse({
  id: 'rseg_principal',
  parentId: toit.id,
  roofType: 'gable',
  width: 11.7,
  depth: 7.7,
  pitch: (Math.atan(0.75) * 180) / Math.PI,
  wallThickness: 0.3,
  wallHeight: 0.1875,
  overhang: 0,
  deckThickness: 0.126,
  shingleThickness: 0.014,
})
const aile = RoofSegmentNode.parse({
  ...principal,
  id: 'rseg_aile',
  width: 9.7,
  depth: 3.7,
  rotation: Math.PI / 2,
  position: [4, 0, 5],
})
const indications = {
  version: 1,
  zero: 'sol-fini-rdc',
  vues: [{ side: 'N', faitages: [{ altitudeMm: 4250, visible: false }] }],
}
const cotes = (nodes: ReturnType<typeof graphe>, vue: Facade) =>
  hauteursFacade(nodes, lireNiveaux(nodes), vue).map((h) => [h.nom, Math.round(h.valeur * 1000)])

describe('façades à plusieurs faîtages', () => {
  const deux = [
    ['Faîtage', 5750],
    ['Faîtage', 4250],
    ['Égout', 2750],
    ['RDC', 0],
  ]
  const un = deux.filter(([, v]) => v !== 4250)
  const base = [rdc, sol, haut, toit, principal, aile]
  test('les hauteurs sont relatives au RDC, les traits suivent le bâtiment décalé', () => {
    const nodes = graphe(maison, ...base)
    for (const vue of ['sud', 'est', 'ouest'] as const) expect(cotes(nodes, vue)).toEqual(deux)
    expect(cotes(nodes, 'nord')).toEqual(un)
    expect(hauteursFacade(nodes, lireNiveaux(nodes), 'sud')[0].y).toBeCloseTo(6.25)
  })
  test('les indications en mm suivent le bâti tourné et ne cachent pas une autre altitude', () => {
    const bat = {
      ...maison,
      metadata: { facadesStudio: indications },
      rotation: [0, -Math.PI / 2, 0] as [number, number, number],
    }
    const libre = { ...aile, position: [12, 0, 5] as [number, number, number] }
    const nodes = graphe(bat, ...base, libre)
    expect(cotes(nodes, 'est')).toEqual(un)
    expect(cotes(nodes, 'ouest')).toEqual(deux)
    const autre = graphe(bat, ...base, { ...libre, wallHeight: libre.wallHeight + 0.2 })
    expect(cotes(autre, 'est')).toContainEqual(['Faîtage', 4450])
    expect(cotes(autre, 'est')).toContainEqual(['Égout', 2950])
  })
  test('segment masqué ou retiré : ne pas coter une hauteur forfaitaire', () => {
    const nodes = graphe({ ...maison, metadata: { facadesStudio: indications } }, ...base, {
      ...principal,
      visible: false,
    })
    expect(cotes(nodes, 'nord')).toEqual([
      ['Sommet', 4250],
      ['Égout', 2750],
      ['RDC', 0],
    ])
    expect(cotes(graphe(maison, rdc, sol), 'sud')).toEqual([['RDC', 0]])
  })
})

describe('volumes de couverture', () => {
  const bat = { ...maison, metadata: { couvertureStudio: { sommetMm: 5900 } } }
  const support = RoofSegmentNode.parse({ ...principal, roofType: 'flat', wallHeight: 0 })
  const bloc = BlockNode.parse({
    parentId: haut.id,
    metadata: { generatedBy: 'plan-maison-3d:couvertures' },
    position: [6, 0, 4],
    rotation: Math.PI / 2,
    topology: createBoxBlockTopology(8.6, 3.78, 12.4),
  })
  const base = [rdc, sol, haut, toit, support]
  test('le point le plus haut du volume prime sur le support et une ancienne indication', () => {
    const nodes = graphe(bat, ...base, bloc, {
      ...bloc,
      id: 'block_cache',
      visible: false,
      position: [30, 30, 30],
    })
    const e = lireEmprise(nodes, lireNiveaux(nodes))
    expect(e.haut).toBeCloseTo(6.78)
    expect(e.min[0]).toBeCloseTo(-0.2)
    expect(e.max[1]).toBeCloseTo(8.3)
    expect(cotes(nodes, 'sud')).toEqual([
      ['Sommet', 6280],
      ['RDC', 0],
    ])
  })
  test('rotation de la maison, absence de métadonnée et repli explicite en mm', () => {
    const tourne = BuildingNode.parse({
      ...maison,
      position: [1, 0.45, 2],
      rotation: [0, Math.PI / 2, 0],
    })
    const nodes = graphe(tourne, ...base, bloc)
    const e = lireEmprise(nodes, lireNiveaux(nodes))
    expect(e.min[0]).toBeCloseTo(0.7)
    expect(e.max[1]).toBeCloseTo(2.2)
    expect(cotes(nodes, 'est')[0]).toEqual(['Sommet', 6280])
    expect(cotes(graphe(bat, ...base), 'est')[0]).toEqual(['Sommet', 5900])
    expect(cotes(graphe(maison, ...base), 'est')[0]).toEqual(['Terrasse', 2640])
  })
})
