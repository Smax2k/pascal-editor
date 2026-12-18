import { describe, expect, test } from 'bun:test'
import {
  type AnyNode,
  type AnyNodeId,
  createTerrainField,
  DownspoutNode,
  encodeTerrainField,
  GutterNode,
  RoofSegmentNode,
  SiteNode,
} from '@pascal-app/core'
import { cote, lireTerrain, surTerrain } from '../src/terrain'

function grille(z: number) {
  const field = createTerrainField({ cols: 2, rows: 2, step: 0.001 })
  field.heights.fill(z)
  return encodeTerrainField(field)
}

const naturel = grille(-620)
const fini = grille(-120)
const site = SiteNode.parse({
  terrain: fini,
  metadata: {
    planMaison: {
      natural: naturel,
      ground: 'TF',
      zeroNGF: 72.57,
      contourInterval: 0.1,
      sectionSlopePct: { TN: -5, TF: -10 },
      survey: [
        { id: 'P1', x: 0, z: 0, TN: -0.62, TF: -0.12 },
        { id: 'P2', x: 1, z: 0, TN: -0.27 },
      ],
    },
  },
})

describe('terrain de la maquette', () => {
  test('conserve les cotes mesurées et distingue les altitudes NGF du zéro projet', () => {
    const terrain = lireTerrain(site, () => {})
    expect(terrain?.initial).toBe('TF')
    expect(terrain?.double).toBe(true)
    expect(terrain?.reperes).toHaveLength(2)
    expect(terrain?.reperes[1]?.TF).toBeUndefined()
    expect(cote(-0.12, terrain?.zeroNGF)).toBe('72,45')
    expect(cote(0)).toBe('0,00')
    expect(cote(-1e-14)).toBe('0,00')
    expect(cote(0.125)).toBe('+0,125')
    expect(terrain?.autre('TN')?.terrain).toEqual(fini)
    expect(terrain?.autre('TF')?.terrain).toEqual(naturel)
    expect(terrain?.pentes).toEqual({ TN: -5, TF: -10 })
  })

  test('TF → TN → TF recalcule chaque descente automatique en lecture seule', () => {
    const segment = RoofSegmentNode.parse({ roofType: 'gable', wallHeight: 3 })
    const gutter = GutterNode.parse({
      roofSegmentId: segment.id,
      outlets: [{ id: 'sortie', offset: 0 }],
    })
    const pipe = DownspoutNode.parse({
      gutterId: gutter.id,
      outletId: 'sortie',
      lengthMode: 'to-ground',
    })
    const manual = DownspoutNode.parse({
      gutterId: gutter.id,
      outletId: 'sortie',
      lengthMode: 'manual',
      length: 5.07,
    })
    const original = Object.fromEntries(
      [site, segment, gutter, pipe, manual].map((n) => [n.id, n]),
    ) as Record<AnyNodeId, AnyNode>
    const avant = JSON.stringify(original)
    const sorties: number[] = []
    const afficher = (version: SiteNode) => {
      const scene = surTerrain(original, version)
      const sortie = scene[pipe.id]
      if (sortie?.type !== 'downspout') throw Error('Descente absente')
      sorties.push(sortie.length)
      expect(scene[manual.id]).toBe(manual)
      expect(scene[site.id]).toBe(version)
    }
    const terrain = lireTerrain(site, afficher)
    afficher(site)
    terrain?.choisir('TN')
    terrain?.choisir('TN')
    terrain?.choisir('TF')
    expect(sorties).toHaveLength(3)
    expect(sorties[1]! - sorties[0]!).toBeCloseTo(0.5, 6)
    expect(sorties[2]).toBe(sorties[0])
    expect(JSON.stringify(original)).toBe(avant)
  })

  test('une scène ancienne ou un second relevé invalide ne crée pas de terrain fictif', () => {
    expect(lireTerrain(SiteNode.parse({}), () => {})).toBeNull()
    const incomplet = {
      ...site,
      metadata: { planMaison: { ground: 'TF', natural: { ...naturel, heights: '' } } },
    }
    expect(lireTerrain(incomplet, () => {})?.double).toBe(false)
  })
})
