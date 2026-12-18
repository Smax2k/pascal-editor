import { expect, test } from 'bun:test'
import {
  type AnyNode,
  type AnyNodeId,
  BuildingNode,
  getWallTop,
  LevelNode,
  RidgeVentNode,
  type Ring,
  RoofNode,
  RoofSegmentNode,
  SlabNode,
  spatialGridManager,
  useScene,
  WallNode,
  ZoneNode,
} from '@pascal-app/core'
import { lireEmprise, lireNiveaux, preparerLecture } from '../src/chargement'
import { hauteursFacade, positionsCotes } from '../src/hauteurs'
import { piecesDuNiveau } from '../src/pieces'
import { cote } from '../src/terrain'

// L'étage porte les deux appentis du RDC. La dalle de 52 cm ne recouvre
// que la partie centrale et les deux pans bas ont des longueurs différentes.
const contour = (nord: number, sud: number): Ring => [
  [0, nord],
  [10.6, nord],
  [10.6, sud],
  [0, sud],
]

function retrait(decalageSud = 0, masquerNord = false) {
  const liste: AnyNode[] = [
    BuildingNode.parse({
      id: 'building_a',
      position: [0, -0.05, 0],
      children: ['level_vs', 'level_rdc', 'level_etage', 'level_toit'],
    }),
    LevelNode.parse({
      id: 'level_vs',
      parentId: 'building_a',
      level: -1,
      height: 1.57,
      baseElevation: -1.57,
    }),
    LevelNode.parse({
      id: 'level_rdc',
      parentId: 'building_a',
      level: 0,
      height: 3.02,
      children: ['slab_rdc', 'wall_ouest'],
    }),
    WallNode.parse({
      id: 'wall_ouest',
      parentId: 'level_rdc',
      start: [0.15, 0.15],
      end: [0.15, 15.35],
      height: 2.5,
      thickness: 0.3,
    }),
    LevelNode.parse({
      id: 'level_etage',
      name: 'Étage',
      parentId: 'building_a',
      level: 1,
      height: 2.55,
      children: ['slab_etage', 'zone_ch', 'roof_n', 'roof_s'],
    }),
    LevelNode.parse({
      id: 'level_toit',
      name: 'Roof',
      parentId: 'building_a',
      level: 2,
      height: 3.23,
      children: ['roof_a'],
    }),
    ...['rdc', 'etage'].map((id, i) =>
      SlabNode.parse({
        id: `slab_${id}`,
        parentId: `level_${id}`,
        plateRole: 'base',
        elevation: 0.05,
        thickness: i ? 0.52 : 0.05,
        polygon: i ? contour(4, 12) : contour(0, 15.5),
      }),
    ),
    ZoneNode.parse({
      id: 'zone_ch',
      name: 'Chambre',
      parentId: 'level_etage',
      spaceRole: 'room',
      polygon: [
        [0.3, 4.3],
        [3.3, 4.3],
        [3.3, 8.3],
        [0.3, 8.3],
      ],
    }),
    RidgeVentNode.parse({
      id: 'rvent_a',
      parentId: 'rseg_a',
      roofSegmentId: 'rseg_a',
      height: 0.1,
    }),
  ]
  for (const [id, z, depth, wallHeight] of [
    ['a', 8, 7.7, 0.27310792417],
    ['n', 2.15, 4, 0.37499447615],
    ['s', 13.6, 3.5, 0.37499447615],
  ] as const) {
    const principal = id === 'a'
    liste.push(
      RoofNode.parse({
        id: `roof_${id}`,
        parentId: principal ? 'level_toit' : 'level_etage',
        position: [5.3, principal ? 0 : -0.47, z],
        visible: !(id === 'n' && masquerNord),
        children: [`rseg_${id}`],
      }),
      RoofSegmentNode.parse({
        id: `rseg_${id}`,
        parentId: `roof_${id}`,
        position: [0, id === 's' ? decalageSud : 0, 0],
        rotation: id === 'n' ? Math.PI : 0,
        roofType: principal ? 'gable' : 'shed',
        pitch: principal ? 40 : 6,
        width: 10.3,
        depth,
        wallHeight,
        wallThickness: 0.3,
        deckThickness: 0.126,
        shingleThickness: 0.014,
        overhang: principal ? 0 : 0.10055082795635,
        gableOverhang: 0.1,
        trim: { back: principal ? 0 : 0.15 },
        metadata: { rainwaterLanding: !principal },
        children: principal ? ['rvent_a'] : [],
      }),
    )
  }
  return Object.fromEntries(liste.map((n) => [n.id, n])) as Record<AnyNodeId, AnyNode>
}

test('en lecture seule les murs reposent sur la dalle dès le chargement et après rechargement', () => {
  const scene = useScene.getState()
  const fermer = preparerLecture()
  try {
    for (const elevation of [0.05, 0.08]) {
      const nodes = retrait()
      const dalle = nodes.slab_rdc!
      if (dalle.type !== 'slab') throw new Error('Dalle absente')
      dalle.elevation = elevation
      scene.setScene(nodes, ['building_a'])
      const graphe = useScene.getState().nodes
      const mur = graphe.wall_ouest!
      if (mur.type !== 'wall') throw new Error('Mur absent')
      const appui = spatialGridManager.getSlabSupportForWall(
        'level_rdc',
        mur.start,
        mur.end,
        0,
        mur.thickness,
      )
      expect(appui.elevation).toBeCloseTo(elevation, 7)
      const haut = getWallTop(mur, 'level_rdc', graphe, appui.elevation, 0)
      expect(lireNiveaux(graphe)[1]!.bas + haut).toBeCloseTo(2.45 + elevation, 7)
    }
  } finally {
    fermer()
    scene.unloadScene()
    spatialGridManager.clear()
  }
})

test('les appentis ne transforment pas l’étage en toiture et ne changent pas ses pièces', () => {
  const nodes = retrait()
  const niveaux = lireNiveaux(nodes)
  expect(niveaux.map((n) => [n.index, n.toit])).toEqual([
    [-1, false],
    [0, false],
    [1, false],
    [2, true],
  ])
  const etage = niveaux[2]!
  expect(etage.sol).toBeCloseTo(3.02, 7)
  expect(etage.haut).toBeCloseTo(5.52, 7)
  const pieces = niveaux.flatMap((n) => piecesDuNiveau(nodes, n))
  expect(pieces).toHaveLength(1)
  expect(pieces[0]!.surface).toBeCloseTo(12, 7)
  expect(pieces[0]!.sol).toBe(etage.sol)
  const cadre = lireEmprise(nodes, niveaux)
  expect(cadre.min[1]).toBeCloseTo(-0.1, 7)
  expect(cadre.max[1]).toBeCloseTo(15.6, 7)
  expect(cadre.haut).toBeCloseTo(9.306398525, 7)
})

test('la façade distingue le R+1 des égouts bas, même à 3 cm d’écart', () => {
  const nodes = retrait()
  const lignes = hauteursFacade(nodes, lireNiveaux(nodes))
  expect(lignes.map((h) => [h.nom, cote(h.valeur)])).toEqual([
    ['Sommet', '+9,306'],
    ['Égout', '+5,85'],
    ['R+1', '+3,02'],
    ['Égout bas', '+2,989'],
    ['RDC', '0,00'],
  ])
  expect(lignes[3]!.y).toBeCloseTo(3 - 0.1 * Math.tan(Math.PI / 30), 7)
  const textes = positionsCotes(
    lignes.map((h) => 500 - h.y * 45),
    50,
    550,
    34,
  )
  expect(textes[3]! - textes[2]!).toBeCloseTo(34, 7)
})

test('seuls les égouts bas visibles à la même altitude partagent une cote', () => {
  for (const [delta, cache, nombre] of [
    [0.0001, false, 1],
    [0.08, false, 2],
    [0.08, true, 1],
  ] as const) {
    const nodes = retrait(delta, cache)
    const bas = hauteursFacade(nodes, lireNiveaux(nodes)).filter((h) => h.nom === 'Égout bas')
    expect(bas).toHaveLength(nombre)
    expect(bas[0]!.valeur).toBeCloseTo(2.989489576 + (delta === 0.08 ? delta : 0), 7)
  }
})
