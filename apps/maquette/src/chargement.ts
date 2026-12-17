import {
  acquireSceneReadOnlyLease,
  configureArtifactStore,
  loadPlugin,
  useScene,
} from '@pascal-app/core'
import { renderPlugin } from '@pascal-app/nodes/render'
import { configureViewer, useViewer } from '@pascal-app/viewer'

export type Niveau = { id: string; nom: string; index: number; toit: boolean }
export type Emprise = { min: [number, number]; max: [number, number]; hauteur: number }
export type Maquette = {
  nom: string
  sousTitre?: string
  niveaux: Niveau[]
  batimentId: string | null
  emprise: Emprise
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

function lireNiveaux(graphe: Graphe): Niveau[] {
  return Object.values(graphe.nodes)
    .filter((n) => n.type === 'level')
    .map((n) => ({ n, index: Number(n.level ?? 0) }))
    .sort((a, b) => a.index - b.index)
    .map(({ n, index }) => {
      const toit = Object.values(graphe.nodes).some((c) => c.parentId === n.id && c.type === 'roof')
      return { id: n.id, nom: toit ? 'Toiture' : String(n.name ?? `Niveau ${index}`), index, toit }
    })
}

function lireEmprise(graphe: Graphe): Emprise {
  const points = Object.values(graphe.nodes)
    .filter((n) => n.type === 'wall')
    .flatMap((n) => [n.start, n.end] as [number, number][])
  const xs = points.map((p) => p[0])
  const zs = points.map((p) => p[1])
  const niveaux = Object.values(graphe.nodes).filter((n) => n.type === 'level')
  const hauteur = Math.max(
    3,
    ...niveaux.map((n) => Number(n.baseElevation ?? 0) + Number(n.height ?? 0)),
  )
  if (!points.length) return { min: [-5, -5], max: [5, 5], hauteur }
  return {
    min: [Math.min(...xs), Math.min(...zs)],
    max: [Math.max(...xs), Math.max(...zs)],
    hauteur,
  }
}

export async function charger(): Promise<Maquette> {
  const { scene, artefacts } = sources()
  configureViewer({ assetsBaseUrl: location.origin })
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
  acquireSceneReadOnlyLease()
  type Entree = Parameters<ReturnType<typeof useScene.getState>['setScene']>
  useScene.getState().setScene(
    graphe.nodes as unknown as Entree[0],
    graphe.rootNodeIds as Entree[1],
    {
      materials: graphe.materials,
      collections: graphe.collections,
      installedPlugins: graphe.installedPlugins,
    } as Entree[2],
  )
  const batiment = Object.values(graphe.nodes).find((n) => n.type === 'building')
  useViewer.getState().resetSelection()
  if (batiment) useViewer.getState().setSelection({ buildingId: batiment.id as never })
  useViewer.getState().setLevelMode('stacked')
  return {
    nom: donnees.nom ?? 'Maquette 3D',
    sousTitre: donnees.sousTitre,
    niveaux: lireNiveaux(graphe),
    batimentId: batiment?.id ?? null,
    emprise: lireEmprise(graphe),
  }
}
