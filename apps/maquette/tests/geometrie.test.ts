import { describe, expect, test } from 'bun:test'
import {
  type AnyNode,
  type AnyNodeId,
  BuildingNode,
  createTerrainField,
  DoorNode,
  encodeTerrainField,
  LevelNode,
  RidgeVentNode,
  type Ring,
  RoofNode,
  RoofSegmentNode,
  SiteNode,
  SlabNode,
  WallNode,
  WindowNode,
} from '@pascal-app/core'
import { lireEmprise, lireNiveaux } from '../src/chargement'
import { sectionsMurs } from '../src/coupe'
import { hauteursFacade, positionsCotes } from '../src/hauteurs'
import { fronts, profilSol } from '../src/profil'

function graphe(...liste: AnyNode[]) {
  return Object.fromEntries(liste.map((n) => [n.id, n])) as Record<AnyNodeId, AnyNode>
}

const immeuble = BuildingNode.parse({
  id: 'building_a',
  position: [10, -0.05, 7],
  rotation: [0, Math.PI / 2, 0],
  children: ['level_rdc', 'level_etage', 'level_toit'],
})
const rdc = LevelNode.parse({
  id: 'level_rdc',
  parentId: immeuble.id,
  name: 'RDC',
  level: 0,
  height: 2.8,
  children: ['slab_rdc', 'wall_facade'],
})
const dalle = SlabNode.parse({
  id: 'slab_rdc',
  parentId: rdc.id,
  plateRole: 'base',
  boundary: 'auto',
  elevation: 0.05,
  polygon: [
    [0, 0],
    [8, 0],
    [8, 4],
    [0, 4],
  ],
})

describe('niveaux et toiture', () => {
  const etage = LevelNode.parse({
    id: 'level_etage',
    parentId: immeuble.id,
    level: 1,
    height: 2.55,
    children: ['slab_etage'],
  })
  const etageDalle = SlabNode.parse({
    ...dalle,
    id: 'slab_etage',
    parentId: etage.id,
    thickness: 0.3,
  })
  const toit = LevelNode.parse({
    id: 'level_toit',
    parentId: immeuble.id,
    level: 2,
    height: 3,
    children: ['roof_a'],
  })
  const roof = RoofNode.parse({
    id: 'roof_a',
    parentId: toit.id,
    position: [4, 0, 2],
    children: ['rseg_a'],
  })
  const pan = RoofSegmentNode.parse({
    id: 'rseg_a',
    parentId: roof.id,
    roofType: 'gable',
    pitch: 45,
    width: 7.7,
    depth: 3.7,
    wallHeight: 0,
    wallThickness: 0.3,
    overhang: Math.SQRT2 * 0.3,
    gableOverhang: 0.15,
    deckThickness: 0.09,
    shingleThickness: 0.01,
    children: ['rvent_a'],
  })
  const faitiere = RidgeVentNode.parse({
    id: 'rvent_a',
    parentId: pan.id,
    roofSegmentId: pan.id,
    height: 0.14,
  })
  const nodes = graphe(immeuble, rdc, dalle, etage, etageDalle, toit, roof, pan, faitiere)
  test('le sol fini et le sommet de faîtière sont indépendants des hauteurs techniques', () => {
    const niveaux = lireNiveaux(nodes)
    expect(niveaux[0]!.sol).toBeCloseTo(0, 7)
    expect(niveaux[1]!.sol).toBeCloseTo(2.8, 7)
    expect(niveaux[2]!.bas).toBeCloseTo(5.3, 7)
    expect(niveaux[2]!.haut).toBeCloseTo(5.3 + 1.85 + Math.SQRT2 * 0.1 + 0.14, 7)
    expect(niveaux[2]!.toit).toBe(true)
    const plat = { ...nodes, [pan.id]: { ...pan, roofType: 'flat' as const, pitch: 0 } }
    expect(lireNiveaux(plat)[2]!.haut).toBeCloseTo(5.4, 7)
  })
  test('une maison tournée garde ses débords de rive et d’égout', () => {
    const e = lireEmprise(nodes, lireNiveaux(nodes))
    expect(e.min[0]).toBeCloseTo(9.7)
    expect(e.max[0]).toBeCloseTo(14.3)
    expect(e.min[1]).toBeCloseTo(-1.15)
    expect(e.max[1]).toBeCloseTo(7.15)
    const retourne = { ...nodes, [pan.id]: { ...pan, rotation: Math.PI / 2 } }
    const b = lireEmprise(retourne, lireNiveaux(retourne))
    expect(b.min[0]).toBeCloseTo(7.85)
    expect(b.max[0]).toBeCloseTo(16.15)
    expect(b.min[1]).toBeCloseTo(-1)
    expect(b.max[1]).toBeCloseTo(7)
  })
  test('cotes de façade : dessus à l’égout, dos arrondi et niveaux finis rapportés au RDC', () => {
    const lignes = hauteursFacade(nodes, lireNiveaux(nodes))
    expect(lignes.map((p) => p.nom)).toEqual(['Sommet', 'Égout', 'R+1', 'RDC'])
    expect(lignes[0]!.valeur).toBeCloseTo(5.3 + 1.85 + Math.SQRT2 * 0.1 + 0.14, 7)
    expect(lignes[1]!.valeur).toBeCloseTo(5.3 - 0.45 + Math.SQRT2 * 0.1, 7)
    expect(lignes[2]!.valeur).toBeCloseTo(2.8, 7)
    expect(lignes[3]!.valeur).toBe(0)
    const decale = {
      ...nodes,
      [immeuble.id]: BuildingNode.parse({ ...immeuble, position: [10, 0.45, 7] }),
    }
    const cotes = hauteursFacade(decale, lireNiveaux(decale))
    expect(cotes[0]!.y).toBeCloseTo(lignes[0]!.y + 0.5, 7)
    expect(cotes[0]!.valeur).toBeCloseTo(lignes[0]!.valeur, 7)
    const plat = { ...nodes, [pan.id]: { ...pan, roofType: 'flat' as const, pitch: 0 } }
    const terr = hauteursFacade(plat, lireNiveaux(plat))
    expect(terr.map((p) => p.nom)).toEqual(['Terrasse', 'R+1', 'RDC'])
    expect(terr[0]!.valeur).toBeCloseTo(5.4)
  })
  test('sans accessoire visible, le sommet reste le dessus des rampants ; sans RDC défini, aucune cote', () => {
    const cache = { ...nodes, [faitiere.id]: { ...faitiere, visible: false } }
    const ancien = { ...nodes, [pan.id]: { ...pan, children: [] } }
    for (const scene of [cache, ancien]) {
      const lignes = hauteursFacade(scene, lireNiveaux(scene))
      expect(lignes[0]!.valeur).toBeCloseTo(5.3 + 1.85 + Math.SQRT2 * 0.1, 7)
    }
    const sansDalle = { ...nodes, [dalle.id]: { ...dalle, visible: false } }
    expect(hauteursFacade(sansDalle, lireNiveaux(sansDalle))).toEqual([])
  })
  test('empile les mentions en regard des traits sans rogner les extrêmes', () => {
    expect(positionsCotes([2, 20, 40, 165, 171, 207], 20, 180, 34)).toEqual([
      null,
      37,
      71,
      129,
      163,
      null,
    ])
    expect(positionsCotes([6, 8, 10], 0, 68, 34)).toEqual([17, 51, null])
    expect(positionsCotes([160, 165, 170], 20, 180, 34)).toEqual([95, 129, 163])
  })
})

describe('profils de façade', () => {
  test('le premier mur visible suit les retours du L et le fond du U', () => {
    const l: Ring = [
      [0, 0],
      [10, 0],
      [10, 4],
      [6, 4],
      [6, 8],
      [0, 8],
    ]
    const u: Ring = [...l.slice(0, 3), [10, 8], [7, 8], [7, 3], [3, 3], [3, 8], [0, 8]]
    expect(fronts([l], 'sud')).toEqual([
      [0, 8],
      [6, 8],
      [6, 4],
      [10, 4],
    ])
    expect(fronts([l], 'est')).toEqual([
      [6, 8],
      [6, 4],
      [10, 4],
      [10, 0],
    ])
    expect(fronts([u], 'sud')).toEqual([
      [0, 8],
      [3, 8],
      [3, 3],
      [7, 3],
      [7, 8],
      [10, 8],
    ])
    expect(fronts([u], 'nord').every((p) => p[1] === 0)).toBe(true)
    expect(fronts([u], 'ouest').every((p) => p[0] === 0)).toBe(true)
  })
  test('un terrain en pente se lit sur les triangles au droit de la façade tournée', () => {
    const terrain = createTerrainField({
      cols: 8,
      rows: 12,
      spacing: 1,
      origin: [9, -2],
      step: 0.001,
    })
    for (let j = 0; j < terrain.rows; j++)
      for (let i = 0; i < terrain.cols; i++)
        terrain.heights[j * terrain.cols + i] = 100 * i - 60 * j
    const site = SiteNode.parse({ terrain: encodeTerrainField(terrain) })
    const nodes = graphe(site, immeuble, rdc, dalle)
    const e = lireEmprise(nodes, lireNiveaux(nodes))
    const profil = profilSol(nodes, 'sud', e)!
    expect(profil.length).toBeGreaterThan(6)
    for (let i = 0; i < profil.length; i += 3) {
      expect(profil[i + 2]).toBeCloseTo(7)
      expect(profil[i + 1]).toBeCloseTo((profil[i]! - 9) * 0.1 - 0.54, 6)
    }
    const ligne = profilSol(graphe(immeuble, rdc, dalle), 'sud', e)!
    expect(ligne[1]).toBeCloseTo(-0.05)
    expect(ligne[4]).toBeCloseTo(-0.05)
    const ancien = createTerrainField({
      cols: 8,
      rows: 12,
      spacing: 1,
      origin: [9, -2],
      step: 0.001,
    })
    ancien.heights.fill(-750)
    const tn = { ...site, terrain: encodeTerrainField(ancien) }
    const autre = profilSol(nodes, 'sud', e, tn)!
    expect(autre.length).toBe(profil.length)
    for (let i = 0; i < profil.length; i += 3) {
      expect(autre[i]).toBe(profil[i])
      expect(autre[i + 1]).toBeCloseTo(-0.75)
      expect(autre[i + 2]).toBe(profil[i + 2])
    }
    expect(profilSol(nodes, 'sud', e)).toEqual(profil)
  })
})

test('les sections de murs laissent les portes et les fenêtres libres à la bonne cote', () => {
  const mur = WallNode.parse({
    id: 'wall_facade',
    parentId: rdc.id,
    start: [0, 0.15],
    end: [8, 0.15],
    thickness: 0.3,
    height: 2.8,
    children: ['door_entree', 'window_chambre'],
  })
  const porte = DoorNode.parse({
    id: 'door_entree',
    parentId: mur.id,
    wallId: mur.id,
    width: 1,
    height: 2.1,
    position: [2, 1.05, 0],
  })
  const baie = WindowNode.parse({
    id: 'window_chambre',
    parentId: mur.id,
    wallId: mur.id,
    width: 2,
    height: 1.2,
    position: [5, 1.6, 0],
  })
  const nodes = graphe(immeuble, rdc, dalle, mur, porte, baie)
  const niveau = lireNiveaux(nodes)[0]!
  const section = (h: number) => {
    const p = sectionsMurs(nodes, niveau, h)!
    let surface = 0
    for (let i = 0; i < p.length; i += 9) {
      const [x, y, z, a, , b, c, , d] = p.slice(i, i + 9)
      expect(y).toBeCloseTo(h)
      const aire = ((b! - z!) * (c! - x!) - (a! - x!) * (d! - z!)) / 2
      expect(aire).toBeGreaterThan(0)
      surface += aire
    }
    return surface
  }
  expect(section(0.3)).toBeCloseTo((8 - 1) * 0.3, 5)
  expect(section(1.2)).toBeCloseTo((8 - 1 - 2) * 0.3, 5)
  expect(section(2.35)).toBeCloseTo(8 * 0.3, 5)
  expect(sectionsMurs(nodes, niveau, 3.1)).toBeNull()
})
