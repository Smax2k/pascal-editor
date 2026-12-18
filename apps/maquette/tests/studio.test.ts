import { expect, test } from 'bun:test'
import { OrthographicCamera, PerspectiveCamera, Vector3 } from 'three'
import type { Jardin } from '../src/implantation/donnees'
import {
  cadrer,
  demandeStudio,
  jardinStudio,
  lireVue,
  preuveCamera,
  transparent,
  type VueStudio,
} from '../src/studio/contrat'

const vue: VueStudio = {
  version: 1,
  mode: 'complet',
  position: [1, 2, 10],
  cible: [1, 2, 0],
  projection: 'perspective',
  fovDeg: 90,
  ambiance: 'neutre',
  arbres: 'opaques',
}

test('capture explicite en boucle locale, sans changement de source', () => {
  const url = new URL('http://127.0.0.1:4567/maquette/aps?studio=1')
  expect(demandeStudio(url)).toBe(true)
  expect(demandeStudio(new URL('/maquette/aps', url))).toBe(false)
  expect(demandeStudio(new URL('https://exemple.invalid/maquette/aps?studio=1'))).toBe(false)
  expect(demandeStudio(new URL('http://127.0.0.1.exemple.invalid/maquette/aps?studio=1'))).toBe(
    false,
  )
  for (const suffixe of ['&scene=/test', '&artifacts=/test', '&studio=0', '&camera=1']) {
    expect(() => demandeStudio(new URL(url.href + suffixe))).toThrow()
  }
})

test('paramètres de capture : rejeter les valeurs ambiguës, inconnues ou hors plage', () => {
  expect(lireVue(vue)).toEqual(vue)
  expect(lireVue({ ...vue, soleil: [0, 0.6, 0.8], niveau: 0, coupeM: 1.2 }).niveau).toBe(0)
  for (const modification of [
    { version: 2 },
    { mode: 'autre' },
    { position: vue.cible },
    { position: [1, 2, 0.001] },
    { cible: [0, 0, 9000] },
    { cible: [0, Number.NaN, 0] },
    { soleil: [0, 0, 0] },
    { ambiance: 'nuit' },
    { arbres: 'invisibles' },
    { projection: 'orthographique' },
    { projection: 'perspective', largeurM: 10 },
    { fovDeg: 180 },
    { coupeM: 1.2 },
    { niveau: 0, coupeM: -0.1 },
    { mode: 'contexte', niveau: 1 },
    { url: '/test' },
  ])
    expect(() => lireVue({ ...vue, ...modification })).toThrow()
})

test('projection sans recadrage : angle vertical, perspective et décalage annulé', () => {
  const camera = new PerspectiveCamera()
  camera.setViewOffset(1200, 600, 20, 10, 800, 500)
  expect(cadrer(camera, vue, 1200, 600)).toBe(true)
  expect(camera.view?.enabled).toBe(false)
  const point = new Vector3(6, 7, 0).project(camera)
  expect(point.x).toBeCloseTo(0.25, 10)
  expect(point.y).toBeCloseTo(0.5, 10)
  expect(new Vector3(6, 7, 5).project(camera).x).toBeCloseTo(0.5, 10)
  const preuve = preuveCamera(camera, vue, 1200, 600)
  expect(preuve.vueProjection).toHaveLength(16)
  expect(preuve.position).toEqual(vue.position)
  expect(preuve.cible).toEqual(vue.cible)
  expect(() => cadrer(camera, vue, 0, 600)).toThrow()
})

test('plan orthographique : haut −Z, droite +X et largeur constante quelle que soit la profondeur', () => {
  const plan = lireVue({
    version: 1,
    mode: 'batiment',
    arbres: 'opaques',
    ambiance: 'neutre',
    projection: 'orthographique',
    largeurM: 20,
    position: [3, 10, 4],
    cible: [3, 0, 4],
  })
  const camera = new OrthographicCamera()
  expect(cadrer(new PerspectiveCamera(), plan, 800, 400)).toBe(false)
  expect(cadrer(camera, plan, 800, 400)).toBe(true)
  for (const y of [0, 4, 7]) {
    const p = new Vector3(13, y, -1).project(camera)
    expect(p.x).toBeCloseTo(1, 10)
    expect(p.y).toBeCloseTo(1, 10)
  }
  expect(preuveCamera(camera, plan, 800, 400).transparent).toBe(true)
})

test('les modes de capture isolent les états, sans toucher au jardin source', () => {
  const apres: Jardin = {
    version: 1,
    etat: 'apres',
    fonds: [],
    couches: [],
    objets: [
      { id: 'a', couche: 'vegetation', etat: 'cree', nodeId: 'tree_a' },
      { id: 'b', couche: 'voisins', etat: 'conserve' },
      { id: 'c', couche: 'clotures', etat: 'cree' },
      { id: 'd', couche: 'voisins', etat: 'cree' },
    ],
  }
  const avant: Jardin = { ...apres, etat: 'avant' }
  const projet = { ...vue, mode: 'projet' } as const
  const contexte = { ...vue, mode: 'contexte' } as const
  expect(jardinStudio(apres, projet)?.objets.map((o) => o.id)).toEqual(['a', 'c'])
  expect(jardinStudio(avant, contexte)?.objets.map((o) => o.id)).toEqual(['b'])
  expect(transparent(projet)).toBe(true)
  expect(transparent(contexte)).toBe(false)
  expect(jardinStudio(apres, { ...vue, mode: 'batiment' })).toBeNull()
  expect(jardinStudio(apres, { ...vue, niveau: 0, coupeM: 1.2 })).toBeNull()
  expect(() => jardinStudio(apres, contexte)).toThrow()
  expect(() => jardinStudio(avant, projet)).toThrow()
  expect(() => jardinStudio({ ...apres, fonds: [{} as never] }, vue)).toThrow()
  expect(apres.objets).toHaveLength(4)
})
