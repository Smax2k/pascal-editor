import { expect, test } from 'bun:test'
import {
  type AnyNode,
  type AnyNodeId,
  BuildingNode,
  LevelNode,
  type Ring,
  SlabNode,
  ZoneNode,
} from '@pascal-app/core'
import { lireNiveaux } from '../src/chargement'
import { departVisite, piecesDuNiveau } from '../src/pieces'

function exemple() {
  const rectangle = (x: number, x2: number): Ring => [
    [x, 0],
    [x2, 0],
    [x2, 4],
    [x, 4],
  ]
  const bat = BuildingNode.parse({
    id: 'building_a',
    children: ['level_rdc'],
    position: [1, -0.05, 0],
    rotation: [0, 0.6, 0],
  })
  const level = LevelNode.parse({
    id: 'level_rdc',
    parentId: bat.id,
    level: 0,
    children: ['zone_a', 'zone_b', 'slab_base'],
  })
  const dalle = SlabNode.parse({
    id: 'slab_base',
    parentId: level.id,
    plateRole: 'base',
    elevation: 0.05,
    boundary: 'auto',
    polygon: rectangle(0, 7),
  })
  const zones = ['a', 'b'].map((id, i) =>
    ZoneNode.parse({
      id: `zone_${id}`,
      parentId: level.id,
      name: 'Même nom',
      spaceRole: 'room',
      polygon: i ? rectangle(4, 7) : rectangle(0, 4),
    }),
  )
  const nodes = Object.fromEntries([bat, level, dalle, ...zones].map((n) => [n.id, n])) as Record<
    AnyNodeId,
    AnyNode
  >
  const etage = {
    niveauId: 'bas',
    levelId: level.id,
    zMm: 0,
    netteMm2: 28_000_000,
    pieces: [
      { pieceId: 'bas/B', zoneId: zones[1].id, netteMm2: 12_000_000, plateformes: [] },
      { pieceId: 'bas/A', zoneId: zones[0].id, netteMm2: 16_000_000, plateformes: [] },
    ],
  }
  const ref = { version: 1, niveaux: [etage] }
  const lire = () => piecesDuNiveau(nodes, lireNiveaux(nodes)[0]!)
  const brutes = lire()
  bat.metadata.surfacesStudio = ref
  return { lire, brutes, ref, etage, nodes, level, bat }
}

test('jointure par identifiants, indépendante des noms, de la rotation et du tri Pascal', () => {
  const { lire, brutes, nodes } = exemple()
  const avant = structuredClone(nodes)
  const pieces = lire()
  expect(pieces.map((p) => p.studio?.pieceId)).toEqual(['bas/A', 'bas/B'])
  expect(pieces.map((p) => ({ ...p, studio: undefined }))).toEqual(brutes)
  expect(departVisite(pieces)).toEqual(departVisite(brutes))
  expect(nodes).toEqual(avant)
})

test('les altitudes sont relatives au sol fini du RDC, quelle que soit la pose', () => {
  const { lire, bat } = exemple()
  bat.position[1] += 12.3
  expect(lire().map((p) => p.studio?.pieceId)).toEqual(['bas/A', 'bas/B'])
  bat.groundLevelId = 'level_inconnu'
  expect(lire().every((p) => !p.studio)).toBe(true)
})

test('un bloc incomplet, incohérent ou falsifié invalide toutes les pièces du bâtiment', () => {
  for (const modifier of [
    ({ ref }) => {
      ref.version++
    },
    ({ ref }) => {
      ref.niveaux.push(ref.niveaux[0])
    },
    ({ etage }) => {
      etage.levelId = 'level_autre'
    },
    ({ etage }) => {
      etage.zMm++
    },
    ({ etage }) => {
      etage.netteMm2++
    },
    ({ etage }) => {
      etage.pieces[0].netteMm2++
      etage.netteMm2++
    },
    ({ etage }) => {
      etage.pieces[0].pieceId = 'bas/A'
    },
    ({ etage }) => {
      etage.pieces[1].pieceId = 'autre/A'
    },
    ({ etage }) => {
      etage.pieces[0].zoneId = 'zone_a'
    },
    ({ etage }) => {
      etage.pieces[0].zoneId = 'zone_absente'
    },
    ({ etage }) => {
      Object.assign(etage.pieces[0], { zoneId: { toString: null } })
    },
    ({ etage }) => {
      etage.pieces[0].netteMm2 = Number.NaN
    },
    ({ etage }) => {
      etage.pieces[0].netteMm2 = -1
    },
    ({ etage }) => {
      etage.pieces.pop()
      etage.netteMm2 = 12_000_000
    },
    ({ etage }) => {
      Object.assign(etage.pieces[0], { plateformes: [null] })
    },
    ({ etage }) => {
      Object.assign(etage.pieces[0], { plateformes: [{ id: 'X', zMm: 700, mm2: 2000000 }] })
    },
    ({ etage }) => {
      Reflect.deleteProperty(etage.pieces[0], 'plateformes')
    },
    ({ level }) => {
      level.children = level.children.filter((id) => id !== 'zone_a')
    },
  ] satisfies Array<(cas: ReturnType<typeof exemple>) => void>) {
    const cas = exemple()
    modifier(cas)
    expect(cas.lire()).toEqual(cas.brutes)
  }
})
