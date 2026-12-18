import {
  acquireSceneReadOnlyLease,
  configureArtifactStore,
  DEFAULT_EXTERIOR_WALL_FINISH,
  getLevelElevations,
  getRoofSegmentDeckReach,
  initSpatialGridSync,
  levelLocalToWorldXZ,
  levelPlaneWorldY,
  loadPlugin,
  type SiteNode,
  SLAB_TOP_SLOT_DEFAULT,
  STAIR_RAILING_SLOT_DEFAULT,
  servesAsRoofLevel,
  useScene,
} from '@pascal-app/core'
import { renderPlugin } from '@pascal-app/nodes/render'
import { configureViewer, setSlotDefaultOverrides, useViewer } from '@pascal-app/viewer'
import { ancienPlancher } from './ancien-plancher'
import {
  blocCouverture,
  hauteurCouverture,
  pointBloc,
  pointToit,
  sommetCouverture,
} from './couverture'
import {
  cadreSite,
  type Jardin,
  lireJardin,
  local,
  orientation,
  sansProjet,
} from './implantation/donnees'
import { demandeStudio, jardinStudio, lireVue, type VueStudio } from './studio/contrat'
import { lireTerrain, surTerrain, type Terrain } from './terrain'

export type Niveau = {
  id: string
  nom: string
  index: number
  toit: boolean
  bas: number
  sol: number
  haut: number
  sommetBlocs?: number
}
export type Emprise = { min: [number, number]; max: [number, number]; bas: number; haut: number }
export type Maquette = {
  studio?: VueStudio
  nom: string
  sousTitre?: string
  niveaux: Niveau[]
  batimentId: string | null
  emprise: Emprise
  terrain: Terrain | null
  parcelle: Emprise | null
  implantation: Emprise | null
  jardin: Jardin | null
  masquerProjet: (masque: boolean) => void
  orientation: ReturnType<typeof orientation>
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
  const params = new URLSearchParams(local(location.hostname) ? location.search : '')
  const jeton = location.pathname.split('/').filter(Boolean).at(-1) ?? ''
  const api = `/api/maquettes/public/${encodeURIComponent(jeton)}`
  return {
    scene: params.get('scene') ?? api,
    artefacts: params.get('artifacts') ?? `${api}/artifacts/`,
  }
}

type Noeuds = ReturnType<typeof useScene.getState>['nodes']

export function lireNiveaux(nodes: Noeuds): Niveau[] {
  const elevations = getLevelElevations(nodes)
  const tous = Object.values(nodes)
  const volumes = tous.filter(blocCouverture)
  return tous
    .filter((n) => n.type === 'level')
    .map((n) => ({ n, index: Number(n.level ?? 0) }))
    .sort((a, b) => a.index - b.index)
    .map(({ n, index }) => {
      const blocs = volumes.filter((b) => b.parentId === n.id)
      // L'export peut omettre le rôle du niveau. Le support horizontal
      // portant les volumes de couverture ne constitue pas un étage habité.
      const toit =
        servesAsRoofLevel(nodes, n) ||
        (n.level > 0 &&
          blocs.length > 0 &&
          tous.some((c) => c.parentId === n.id && c.type === 'roof') &&
          !tous.some((c) => c.parentId === n.id && (c.type === 'wall' || c.type === 'slab')))
      const bas = levelPlaneWorldY(nodes, n.id) ?? 0
      const dalle = tous.find(
        (c) => c.type === 'slab' && c.parentId === n.id && c.plateRole === 'base' && c.visible,
      )
      const sol = bas + (dalle?.type === 'slab' ? dalle.elevation : 0)
      const bat = n.parentId ? nodes[n.parentId as keyof Noeuds] : null
      const sommetBlocs =
        toit && n.visible && bat?.type === 'building' && bat.visible
          ? sommetCouverture(nodes, bat, blocs, bas)
          : undefined
      let haut = toit ? (sommetBlocs ?? -Infinity) : bas + (elevations.get(n.id)?.height ?? 0)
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
        ...(sommetBlocs !== undefined && { sommetBlocs }),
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
    if (blocCouverture(node)) {
      const batiment = batimentDe(node.parentId)
      if (batiment?.visible && node.parentId && nodes[node.parentId as keyof Noeuds]?.visible)
        for (const {
          position: [x, , z],
        } of node.topology.vertices)
          points.push(pointBloc(node, batiment, x, z))
    }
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
    for (const i of [-1, 1])
      for (const j of [-1, 1]) {
        const u = i * (node.width / 2 + extra.x),
          v = j * (node.depth / 2 + extra.z)
        points.push(pointToit(node, roof, batiment, u, v))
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
  const capture = demandeStudio(new URL(location.href))
  if (capture) {
    // Même un graphe mal formé ne doit pas introduire de ressources distantes.
    const regle = document.createElement('meta')
    regle.httpEquiv = 'Content-Security-Policy'
    regle.content =
      "default-src 'none'; script-src 'self' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self' blob: data:; img-src 'self' blob: data:; worker-src 'self' blob:"
    document.head.append(regle)
  }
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
  const reponse = await fetch(scene, {
    headers: { accept: 'application/json' },
    ...(capture && { redirect: 'error', credentials: 'omit' }),
  })
  if (reponse.status === 404)
    throw new Error('Ce lien de maquette est introuvable ou a été retiré.')
  if (!reponse.ok) throw new Error(`Maquette indisponible (${reponse.status}).`)
  const donnees = (await reponse.json()) as {
    nom?: string
    sousTitre?: string
    graph?: Graphe
    studio?: unknown
  } & Graphe
  const studio = capture ? lireVue(donnees.studio) : undefined
  if (studio && !donnees.graph) throw Error('Graphe de capture absent.')
  const graphe = donnees.graph ?? donnees
  const exterieurs = lireJardin(
    Object.values(graphe.nodes).find((n) => n.type === 'site') as SiteNode | undefined,
    location.hostname,
  )
  const jardin = studio ? jardinStudio(exterieurs, studio) : exterieurs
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
  let original = await ancienPlancher(graphe.nodes as unknown as Entree[0])
  if (studio) {
    const sites = Object.values(original).filter((n) => n.type === 'site')
    const batiments = Object.values(original).filter((n) => n.type === 'building')
    const terrain = sites[0]
    if (sites.length !== 1 || batiments.length !== 1 || batiments[0].parentId !== terrain.id)
      throw Error('Une implantation unique est requise pour la capture.')
    const arbres = new Set(jardin?.objets.map((o) => o.nodeId))
    for (const n of Object.values(original)) {
      if (n.parentId !== terrain.id || n.type === 'building') continue
      if (n.type !== 'tree') throw Error('Objet de site non qualifié pour la capture.')
      if (!arbres.has(n.id)) original = sansProjet(original, original[terrain.id] as SiteNode, n.id)
    }
    if (studio.mode === 'contexte')
      original = sansProjet(original, original[terrain.id] as SiteNode, batiments[0].id)
  }
  const site = Object.values(original).find((n): n is SiteNode => n.type === 'site')
  // Recharger en mémoire depuis le même instantané pour que les découpes
  // et les cotes voient le même terrain. Aucune écriture du projet Pascal.
  const batiment = Object.values(original).find((n) => n.type === 'building')
  let versionSite = site
  let masque = false
  const montrer = (version: SiteNode) => {
    versionSite = version
    const nodes = surTerrain(original, version)
    afficher(masque && batiment ? sansProjet(nodes, version, batiment.id) : nodes)
  }
  const terrain = lireTerrain(site, montrer)
  if ((jardin?.etat === 'avant' || studio?.mode === 'contexte') && terrain?.double)
    terrain.choisir('TN')
  else afficher(site ? surTerrain(original, site) : original)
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
  useViewer.getState().resetSelection()
  useViewer.setState({ hiddenLevelShadows: false, wallMode: 'up', sectionEnabled: false })
  useViewer
    .getState()
    .setCameraMode(studio?.projection === 'orthographique' ? 'orthographic' : 'perspective')
  if (batiment) useViewer.getState().setSelection({ buildingId: batiment.id as never })
  useViewer.getState().setLevelMode('stacked')
  if (studio?.niveau !== undefined) {
    const niveau = niveaux.find((n) => n.index === studio.niveau && !n.toit)
    if (!niveau || !batiment) throw Error('Niveau de capture introuvable.')
    useViewer.getState().setSelection({ buildingId: batiment.id, levelId: niveau.id as never })
    useViewer.setState({ hideLevelsAboveSelection: true })
  }
  return {
    studio,
    nom: donnees.nom ?? 'Maquette 3D',
    sousTitre: donnees.sousTitre,
    niveaux,
    batimentId: batiment?.id ?? null,
    emprise,
    terrain,
    parcelle,
    implantation: parcelle ? cadreSite(parcelle, jardin) : null,
    jardin,
    masquerProjet(valeur) {
      if (!versionSite || !jardin?.masquerBatiment || masque === valeur) return
      masque = valeur
      montrer(versionSite)
    },
    orientation: orientation(site),
  }
}
