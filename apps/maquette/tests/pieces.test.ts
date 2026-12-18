import { expect, test } from 'bun:test'
import {
  type AnyNode,
  type AnyNodeId,
  area,
  BuildingNode,
  containsPoint,
  ItemNode,
  LevelNode,
  type MultiPolygon,
  type Ring,
  WallNode,
  ZoneNode,
} from '@pascal-app/core'
import type { Niveau } from '../src/chargement'
import { demiTailleEtiquette, departVisite, piecesDuNiveau, tientDans } from '../src/pieces'

function rectangle(x: number, z: number, w: number, d: number): Ring {
  return [
    [x, z],
    [x + w, z],
    [x + w, z + d],
    [x, z + d],
  ]
}

const etage = LevelNode.parse({ id: 'level_haut', parentId: 'building_a', level: 1 })
const niveau: Niveau = {
  id: etage.id,
  nom: 'Étage',
  index: 1,
  bas: 2.75,
  sol: 2.8,
  haut: 5.3,
  toit: false,
}
const chambre = ZoneNode.parse({
  id: 'zone_ch',
  name: 'Chambre',
  parentId: etage.id,
  spaceRole: 'room',
  polygon: rectangle(0, 0, 6, 8),
  holes: [rectangle(4, 6, 1, 1)],
  metadata: { authorScene: { seed: [3, 5] } },
})
const placard = ItemNode.parse({
  id: 'item_placard',
  parentId: etage.id,
  position: [3, 0, 3.8],
  rotation: [0, Math.PI / 2, 0],
  asset: {
    id: 'a',
    name: 'Placard',
    category: 'furniture',
    src: `artifact://${'a'.repeat(64)}`,
    dimensions: [0.6, 2.1, 5.8],
  },
})

function graphe(rotation: number, ...objets: AnyNode[]) {
  const batiment = BuildingNode.parse({
    id: 'building_a',
    rotation: [0, rotation, 0],
    position: [10, -0.05, 2],
    children: [etage.id],
  })
  return Object.fromEntries([batiment, etage, chambre, ...objets].map((n) => [n.id, n])) as Record<
    AnyNodeId,
    AnyNode
  >
}

test('les murs et les vides sont déduits du métré, le mobilier du seul espace libre', () => {
  const mur = WallNode.parse({
    id: 'wall_a',
    parentId: etage.id,
    start: [0, 0],
    end: [6, 0],
    thickness: 0.3,
  })
  const vide = piecesDuNiveau(graphe(0, mur), niveau)[0]!
  const meublee = piecesDuNiveau(graphe(0, mur, placard), niveau)[0]!
  expect(vide.surface).toBeCloseTo(48 - 1 - 0.9, 6)
  expect(meublee.surface).toEqual(vide.surface)
  expect(area(meublee.libre)).toBeCloseTo(vide.surface - 5.8 * 0.6, 6)
  expect(containsPoint(meublee.net, [14.5, 8.5])).toBe(false)
  expect(containsPoint(meublee.libre, [15, 5.8])).toBe(false)
  expect(containsPoint(meublee.libre, [13, 7])).toBe(true)
})

test('les points du plan suivent la rotation du bâtiment et le regard évite les meubles hauts', () => {
  for (const angle of [0, 0.37, Math.PI / 2]) {
    const pieces = piecesDuNiveau(graphe(angle, placard), niveau)
    const depart = departVisite(pieces)!
    const [x, sol, z] = depart.floor
    expect(sol).toBe(2.8)
    expect(x).toBeCloseTo(10 + 3 * Math.cos(angle) + 5 * Math.sin(angle), 6)
    expect(z).toBeCloseTo(2 + 5 * Math.cos(angle) - 3 * Math.sin(angle), 6)
    expect(containsPoint(pieces[0]!.libre, [x, z])).toBe(true)
    for (let i = 1; i <= 25; i++) {
      expect(
        containsPoint(pieces[0]!.champ, [
          x - (Math.sin(depart.yaw) * i) / 10,
          z - (Math.cos(depart.yaw) * i) / 10,
        ]),
      ).toBe(true)
    }
  }
  const table = { ...placard, scale: [1, 0.4, 1] as [number, number, number] }
  const piece = piecesDuNiveau(graphe(0, table), niveau)[0]!
  expect(containsPoint(piece.champ, [13, 5.8])).toBe(true)
  expect(containsPoint(piece.libre, [13, 5.8])).toBe(false)
})

test('une visite commence sur le palier s’il est libre et ne démarre jamais dans une trémie', () => {
  const palier = ZoneNode.parse({
    id: 'zone_p',
    name: 'Palier',
    parentId: etage.id,
    spaceRole: 'room',
    polygon: rectangle(6, 0, 3, 8),
    holes: [rectangle(7, 2, 1, 4)],
    metadata: { authorScene: { seed: [7.5, 4] } },
  })
  const nodes = graphe(0, palier)
  const pieces = piecesDuNiveau(nodes, niveau)
  const [x, , z] = departVisite(pieces)!.floor
  expect(x).toBeGreaterThan(16)
  expect(containsPoint(pieces[1]!.libre, [x, z])).toBe(true)
  expect(pieces[0]!.nom).toBe('Chambre')
  expect(
    departVisite([
      {
        ...pieces[1]!,
        reperes: [
          [17.5, 6],
          [16.12, 4],
        ],
      },
    ]),
  ).toBeNull()
  expect(piecesDuNiveau(nodes, { ...niveau, index: -1 })).toEqual([])
  expect(piecesDuNiveau(nodes, { ...niveau, toit: true })).toEqual([])
  expect(departVisite([])).toBeNull()
})

test('la mention WC tient à l’échelle initiale du plan de 15,50 m, sans franchir le mur au dézoom', () => {
  const wc = [{ outer: rectangle(0.3, 0.3, 1.6, 2), holes: [rectangle(0.3825, 1.59, 0.665, 0.32)] }]
  const visible = (zoom: number) =>
    tientDans(wc, [1.1, 0.92], demiTailleEtiquette(60) / zoom, demiTailleEtiquette(41) / zoom)
  // Érables, WC de 1,60 m : le cartouche de 60 px demande 63 px avec ses marges.
  expect(visible(39.867)).toBe(true) // 1440 × 900 : 63,8 px
  expect(visible(35.416)).toBe(false) // 1180 × 820 : 56,7 px
  expect(visible(37)).toBe(false)
})

test('une étiquette ne recouvre ni un mur, ni une pièce entière, ni un vide, ni un retour', () => {
  const net: MultiPolygon = [{ outer: rectangle(0, 0, 5, 5), holes: [rectangle(1, 1, 0.25, 0.25)] }]
  expect(tientDans(net, [2.5, 2.5], 1, 1)).toBe(true)
  expect(tientDans(net, [2.5, 2.5], 1.8, 1.8)).toBe(false)
  expect(tientDans(net, [1.1, 1.1], 0.02, 0.02)).toBe(false)
  expect(tientDans([{ outer: net[0]!.outer, holes: [] }], [2, 2], 8, 8)).toBe(false)
  expect(tientDans(net, [4.9, 3], 0.25, 0.25)).toBe(false)
  const retour: Ring = [
    [0, 0],
    [1, 0],
    [1, 2],
    [1.5, 2],
    [1.5, 0],
    [5, 0],
    [5, 5],
    [0, 5],
  ]
  expect(tientDans([{ outer: retour, holes: [] }], [2.5, 2.5], 2, 2)).toBe(false)
})
