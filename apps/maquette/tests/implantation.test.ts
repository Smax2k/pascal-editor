import { describe, expect, test } from 'bun:test'
import {
  BuildingNode,
  createTerrainField,
  LevelNode,
  SiteNode,
  SlabNode,
  TreeNode,
} from '@pascal-app/core'
import { OrthographicCamera } from 'three'
import {
  angleTexte,
  cadreSite,
  lireJardin,
  orientation,
  type Point,
  sansProjet,
} from '../src/implantation/donnees'
import { nappe, projection } from '../src/implantation/fond'
import { longueur, pointSite } from '../src/implantation/mesure'

const coins: Point[] = [
  [1, 0],
  [1, 2],
  [-3, 2],
  [-3, 0],
]
const image = { ordre: 1, coins, png: 'data:image/png;base64,iVBORw0KGgo=', opacite: 0.4 }
const mesh = { positions: [0, -1, 0, 3, 0, -4, 0, 2, 0], indices: [0, 1, 2], couleur: '#abcdef' }
const jardin = {
  version: 1,
  etat: 'apres',
  couches: [{ id: 'voirie', libelle: 'Rue' }],
  objets: [{ id: 'R', couche: 'voirie', TN: [mesh] }],
}
const site = (contenu: unknown, nord = 'mesure', angle = 20, pose = 345) =>
  SiteNode.parse({
    northRotation: (angle * Math.PI) / 180,
    metadata: {
      planMaison: {
        ancrage: { nord, pose: { rotation: [0, (-pose * Math.PI) / 180, 0] } },
        jardin: contenu,
      },
    },
  })

describe('implantation', () => {
  test('avant travaux : le sol reste continu et les arbres restent sur le site', () => {
    const terrain = site({ ...jardin, etat: 'avant', masquerBatiment: true })
    const maison = BuildingNode.parse({ parentId: terrain.id })
    const arbre = TreeNode.parse({ parentId: terrain.id })
    const niveau = LevelNode.parse({ parentId: maison.id })
    const dalle = SlabNode.parse({
      parentId: niveau.id,
      polygon: [
        [0, 0],
        [1, 0],
        [0, 1],
      ],
    })
    terrain.children = [maison.id, arbre.id]
    const source = Object.fromEntries([terrain, maison, niveau, dalle, arbre].map((n) => [n.id, n]))
    expect(lireJardin(terrain, 'public.example')?.masquerBatiment).toBe(true)
    expect(
      lireJardin(site({ ...jardin, masquerBatiment: true }), 'public.example')?.masquerBatiment,
    ).toBe(false)
    expect(sansProjet(source, terrain, maison.id)).toEqual({
      [terrain.id]: { ...terrain, children: [arbre.id] },
      [arbre.id]: arbre,
    })
    expect(source[dalle.id]).toBe(dalle)
    expect(terrain.children).toEqual([maison.id, arbre.id])
  })
  test('les azimuts du site et du bâti restent distincts après une révision', () => {
    const o = orientation(site(jardin))
    expect(o.site.map((a) => a.azimut)).toEqual([340, 70, 160, 250])
    expect(o.facades.map((a) => a.azimut)).toEqual([325, 55, 145, 235])
    expect(orientation(site(jardin, 'propose', 0, 15)).facades[0].azimut).toBe(15)
    expect(angleTexte(359.99)).toBe('0°')
    expect(orientation(site(jardin))).toEqual(o)
  })
  test('absence de nord, nord inconnu et nord mesuré à zéro', () => {
    expect(orientation().nord).toBeNull()
    expect(orientation(site(jardin, 'inconnu', 0)).facades[2].azimut).toBeNull()
    expect(orientation(site(jardin, 'confirme', 0)).nord).toBe(0)
  })
  test('cadrage hors parcelle et conservation des coordonnées', () => {
    const entree = site(jardin)
    const copie = structuredClone(entree)
    const j = lireJardin(entree, 'public.example')
    expect(j?.fonds).toEqual([])
    expect(cadreSite({ min: [0, 0], max: [2, 2], haut: 4, bas: 0 }, j)).toEqual({
      min: [0, -4],
      max: [3, 2],
      haut: 4,
      bas: -1,
    })
    expect(entree).toEqual(copie)
    expect(lireJardin(site(undefined), 'public.example')).toBeNull()
  })
  test('le PNG reste local, aucun téléchargement, refus du calage dégénéré', () => {
    const avec = (fond: unknown) => site({ ...jardin, fonds: [fond] })
    expect(lireJardin(avec(image), '127.0.0.1')?.fonds[0]).toEqual(image)
    expect(() => lireJardin(avec(image), 'public.example')).toThrow('interdit')
    expect(() =>
      lireJardin(avec({ ...image, png: 'https://example.test/a.png' }), 'localhost'),
    ).toThrow('invalide')
    expect(() => lireJardin(avec({ ...image, coins: Array(4).fill([0, 0]) }), 'localhost')).toThrow(
      'Calage',
    )
  })
  test('les géométries invalides ne partent pas au GPU', () => {
    const invalide = site({
      ...jardin,
      objets: [{ ...jardin.objets[0], TF: [{ ...mesh, indices: [0, 1, 3] }] }],
    })
    expect(() => lireJardin(invalide, 'localhost')).toThrow('Géométrie')
  })
  test('les quatre coins tournés et la diagonale de la grille correspondent au moteur', () => {
    const uv = projection(coins)
    expect(coins.map(([x, z]) => uv(x, z).map(Math.abs))).toEqual([
      [0, 1],
      [1, 1],
      [1, 0],
      [0, 0],
    ])
    const champ = createTerrainField({ cols: 2, rows: 2, origin: [0, 0], spacing: 1, step: 0.001 })
    champ.heights.set([0, 200, -150, 100])
    const cadre: Point[] = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]
    const grille = nappe(cadre, champ)
    expect(Array.from(grille.index!.array)).toEqual([0, 2, 1, 1, 2, 3])
    expect(grille.attributes.position.getY(2)).toBeCloseTo(-0.15)
    const plat = nappe(cadre, null)
    expect(plat.attributes.position.getY(2)).toEqual(plat.attributes.position.getY(0))
    grille.dispose()
    plat.dispose()
  })
  test('mesure horizontale en mètres avec caméra décentrée et zoom', () => {
    const camera = new OrthographicCamera(-10, 10, 10, -10)
    camera.position.set(1, 30, 2)
    camera.up.set(0, 0, -1)
    camera.lookAt(1, 0, 2)
    camera.zoom = 2
    camera.setViewOffset(640, 640, 32, 24, 640, 640)
    camera.updateMatrixWorld()
    expect(longueur([pointSite(camera, 0, 0)!, pointSite(camera, 0.6, 0.8)!])).toBeCloseTo(5, 6)
  })
})
