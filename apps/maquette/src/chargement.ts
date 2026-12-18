import {
  acquireSceneReadOnlyLease,
  configureArtifactStore,
  DEFAULT_EXTERIOR_WALL_FINISH,
  getLevelElevations,
  getPitchedCoverY,
  getRoofSegmentDeckReach,
  getRoofSegmentVisibleTopBounds,
  initSpatialGridSync,
  levelLocalToWorldXZ,
  levelPlaneWorldY,
  loadPlugin,
  type RoofSegmentNode,
  type SiteNode,
  SLAB_TOP_SLOT_DEFAULT,
  STAIR_RAILING_SLOT_DEFAULT,
  servesAsRoofLevel,
  useScene,
} from '@pascal-app/core'
import { renderPlugin } from '@pascal-app/nodes/render'
import { configureViewer, setSlotDefaultOverrides, useViewer } from '@pascal-app/viewer'
import { ancienPlancher } from './ancien-plancher'
import { lireTerrain, surTerrain, type Terrain } from './terrain'

export type Niveau = {
  id: string
  nom: string
  index: number
  toit: boolean
  bas: number
  sol: number
  haut: number
}
export type Emprise = { min: [number, number]; max: [number, number]; bas: number; haut: number }
export type Maquette = {
  nom: string
  sousTitre?: string
  niveaux: Niveau[]
  batimentId: string | null
  emprise: Emprise
  terrain: Terrain | null
  parcelle: Emprise | null
}

type Graphe = {
  nodes: Record<string, Record<string, unknown> & { type: string; id: string }>
  rootNodeIds: string[]
  materials?: unknown
  collections?: unknown
  installedPlugins?: unknown
}

// /maquette/<jeton> en production ; ?scene=…&artifacts=… pour un essai local.
function sources() {
  const params = new URLSearchParams(location.search)
  const jeton = location.pathname.split('/').filter(Boolean).at(-1) ?? ''
  const api = `/api/maquettes/public/${encodeURIComponent(jeton)}`
  return {
    scene: params.get('scene') ?? api,
    artefacts: params.get('artifacts') ?? `${api}/artifacts/`,
  }
}

type Noeuds = ReturnType<typeof useScene.getState>['nodes']

// Le niveau de toiture de Pascal est une aide à l'édition. Sa hauteur
// forfaitaire ne comprend ni les couches du rampant, ni la faîtière.
function hauteurCouverture(segment: RoofSegmentNode, nodes: Noeuds) {
  if (segment.roofType === 'flat')
    return segment.wallHeight + segment.deckThickness + segment.shingleThickness
  if (segment.roofType === 'shed' && !segment.arc && !segment.shedFootprintPieces)
    return getPitchedCoverY(segment, getRoofSegmentVisibleTopBounds(segment).minZ)
  if (segment.roofType !== 'gable') return null
  let sommet = getPitchedCoverY(segment, 0)
  for (const id of segment.children ?? []) {
    const piece = nodes[id as keyof Noeuds]
    if (piece?.type !== 'ridge-vent' || !piece.visible) continue
    const [, y, z] = piece.position
    const appui = piece.surfaceBinding
      ? y
      : getPitchedCoverY(segment, z) + Math.max(-2, Math.min(2, y))
    sommet = Math.max(sommet, appui + piece.height)
  }
  return sommet
}

export function lireNiveaux(nodes: Noeuds): Niveau[] {
  const elevations = getLevelElevations(nodes)
  const tous = Object.values(nodes)
  return tous
    .filter((n) => n.type === 'level')
    .map((n) => ({ n, index: Number(n.level ?? 0) }))
    .sort((a, b) => a.index - b.index)
    .map(({ n, index }) => {
      const toit = servesAsRoofLevel(nodes, n)
      const bas = levelPlaneWorldY(nodes, n.id) ?? 0
      const dalle = tous.find(
        (c) => c.type === 'slab' && c.parentId === n.id && c.plateRole === 'base' && c.visible,
      )
      const sol = bas + (dalle?.type === 'slab' ? dalle.elevation : 0)
      let haut = toit ? -Infinity : bas + (elevations.get(n.id)?.height ?? 0)
      for (const segment of tous) {
        if (segment.type !== 'roof-segment' || !segment.parentId || !segment.visible) continue
        const roof = nodes[segment.parentId as keyof typeof nodes]
        if (roof?.type !== 'roof' || !roof.visible || roof.parentId !== n.id) continue
        const h = hauteurCouverture(segment, nodes)
        if (h !== null) haut = Math.max(haut, bas + roof.position[1] + segment.position[1] + h)
      }
      if (!Number.isFinite(haut)) haut = bas + (elevations.get(n.id)?.height ?? 0)
      return {
        id: n.id,
        nom: toit ? 'Toiture' : String(n.name ?? `Niveau ${index}`),
        index,
        toit,
        bas,
        sol,
        haut,
      }
    })
}

function cadre(points: [number, number][], bas: number, haut: number): Emprise {
  const xs = points.map((p) => p[0])
  const zs = points.map((p) => p[1])
  if (!points.length) return { min: [-5, -5], max: [5, 5], bas, haut }
  return {
    min: [Math.min(...xs), Math.min(...zs)],
    max: [Math.max(...xs), Math.max(...zs)],
    bas,
    haut,
  }
}

export function lireEmprise(nodes: Noeuds, niveaux: Niveau[]): Emprise {
  const points: [number, number][] = []
  const batimentDe = (id: string | null | undefined) => {
    const niveau = id ? nodes[id as keyof Noeuds] : null
    const batiment = niveau?.parentId ? nodes[niveau.parentId as keyof Noeuds] : null
    return batiment?.type === 'building' ? batiment : null
  }
  for (const node of Object.values(nodes)) {
    if (node.visible === false) continue
    if (node.type === 'wall' || (node.type === 'slab' && node.plateRole === 'base')) {
      const batiment = batimentDe(node.parentId)
      for (const [x, z] of node.type === 'wall' ? [node.start, node.end] : node.polygon)
        points.push(levelLocalToWorldXZ(batiment, x, z))
    }
    if (node.type !== 'roof-segment' || !node.parentId) continue
    const roof = nodes[node.parentId as keyof typeof nodes]
    if (roof?.type !== 'roof') continue
    const extra = getRoofSegmentDeckReach(node)
    const batiment = batimentDe(roof.parentId)
    const [dx, , dz] = node.position
    const x = roof.position[0] + dx * Math.cos(roof.rotation) + dz * Math.sin(roof.rotation)
    const z = roof.position[2] + dz * Math.cos(roof.rotation) - dx * Math.sin(roof.rotation)
    const a = roof.rotation + node.rotation
    for (const i of [-1, 1])
      for (const j of [-1, 1]) {
        const u = i * (node.width / 2 + extra.x),
          v = j * (node.depth / 2 + extra.z)
        points.push(
          levelLocalToWorldXZ(
            batiment,
            x + u * Math.cos(a) + v * Math.sin(a),
            z + v * Math.cos(a) - u * Math.sin(a),
          ),
        )
      }
  }
  return cadre(
    points,
    Math.min(0, ...niveaux.map((n) => n.bas)),
    Math.max(3, ...niveaux.map((n) => n.haut)),
  )
}

// WallSystem lit les appuis de dalle dans la grille, même en lecture seule.
// Une initialisation par page suffit pour la scène et les bascules TN/TF.
export function preparerLecture() {
  const liberer = acquireSceneReadOnlyLease()
  const arreter = initSpatialGridSync()
  return () => {
    arreter()
    liberer()
  }
}

export async function charger(): Promise<Maquette> {
  const { scene, artefacts } = sources()
  configureViewer({ assetsBaseUrl: location.origin })
  // Le catalogue de textures de l'éditeur n'est pas distribué. Les pièces
  // ont leur propre finition ; la dalle nue sous les murs reste en béton.
  setSlotDefaultOverrides({
    [SLAB_TOP_SLOT_DEFAULT]: '#cfc9bf',
    [STAIR_RAILING_SLOT_DEFAULT]: '#636363',
    [DEFAULT_EXTERIOR_WALL_FINISH]: '#e9e2d4',
  })
  // Les objets du mobilier sont des artefacts adressés par empreinte : le CRM
  // ne sert que ceux de cette maquette, en lecture seule.
  configureArtifactStore({
    url: (sha) => `${artefacts}${sha}`,
    put: async () => {
      throw new Error('Maquette en lecture seule')
    },
    text: async (sha) => {
      const r = await fetch(`${artefacts}${sha}`)
      return r.ok ? r.text() : null
    },
  })
  const reponse = await fetch(scene, { headers: { accept: 'application/json' } })
  if (reponse.status === 404)
    throw new Error('Ce lien de maquette est introuvable ou a été retiré.')
  if (!reponse.ok) throw new Error(`Maquette indisponible (${reponse.status}).`)
  const donnees = (await reponse.json()) as {
    nom?: string
    sousTitre?: string
    graph?: Graphe
  } & Graphe
  const graphe = donnees.graph ?? donnees
  await loadPlugin(renderPlugin)
  preparerLecture()
  type Entree = Parameters<ReturnType<typeof useScene.getState>['setScene']>
  const afficher = (nodes: Entree[0]) =>
    useScene.getState().setScene(
      nodes,
      graphe.rootNodeIds as Entree[1],
      {
        materials: graphe.materials,
        collections: graphe.collections,
        installedPlugins: graphe.installedPlugins,
      } as Entree[2],
    )
  const original = await ancienPlancher(graphe.nodes as unknown as Entree[0])
  const site = Object.values(original).find((n): n is SiteNode => n.type === 'site')
  // Recharger en mémoire depuis le même instantané pour que les découpes
  // et les cotes voient le même terrain. Aucune écriture du projet Pascal.
  const terrain = lireTerrain(site, (version) => afficher(surTerrain(original, version)))
  afficher(site ? surTerrain(original, site) : original)
  const niveaux = lireNiveaux(useScene.getState().nodes)
  const emprise = lireEmprise(useScene.getState().nodes, niveaux)
  const parcelle =
    site?.polygon?.points && (terrain || (site.metadata as { planMaison?: unknown })?.planMaison)
      ? cadre(
          site.polygon.points,
          Math.min(emprise.bas, ...(terrain?.reperes.flatMap((p) => [p.TN ?? 0, p.TF ?? 0]) ?? [])),
          emprise.haut,
        )
      : null
  const batiment = Object.values(graphe.nodes).find((n) => n.type === 'building')
  useViewer.getState().resetSelection()
  useViewer.setState({ hiddenLevelShadows: false, wallMode: 'up', sectionEnabled: false })
  useViewer.getState().setCameraMode('perspective')
  if (batiment) useViewer.getState().setSelection({ buildingId: batiment.id as never })
  useViewer.getState().setLevelMode('stacked')
  return {
    nom: donnees.nom ?? 'Maquette 3D',
    sousTitre: donnees.sousTitre,
    niveaux,
    batimentId: batiment?.id ?? null,
    emprise,
    terrain,
    parcelle,
  }
}
