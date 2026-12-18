import {
  type AnyNode,
  type AnyNodeId,
  area,
  type BuildingNode,
  difference,
  type LevelNode,
  levelPlaneWorldY,
  type MultiPolygon,
  type Ring,
  type SlabNode,
  union,
  zoneNetFootprint,
} from '@pascal-app/core'
import { sha256 } from '@pascal-app/core/runtime'

type Graphe = Record<AnyNodeId, AnyNode>
type Plateforme = { id: string; zMm: number; mm2: number }
export type SolStudio = {
  pieceId: string
  zoneId: string
  netteMm2: number
  plateformes: Plateforme[]
}
type Etage = {
  niveauId: string
  levelId: string
  zMm: number
  netteMm2: number
  pieces: SolStudio[]
}

const repere = (id: string) => typeof id === 'string' && /^[a-z0-9][a-z0-9._-]{0,63}$/i.test(id)
const positif = (n: number) => Number.isSafeInteger(n) && n > 0
const memeCote = (a: number, b: number) => Math.abs(a - b) < 1e-8

// L'export filtré ne porte plus les noms des blocs. Seules les marches
// identifiées par le générateur de cette plateforme peuvent déduire du sol.
function acces(nodes: Graphe, bat: BuildingNode, dalle: SlabNode, sol: number, id: string) {
  const marches: Ring[] = []
  let haut = sol
  for (let i = 1; i <= 60; i++) {
    const cle = sha256(JSON.stringify([bat.id, `${id} marche ${i}`])).slice(0, 8)
    const hash = Array.from(cle, (b) => b.toString(16).padStart(2, '0')).join('')
    const bloc = nodes[`block_${hash}`]
    if (!bloc) break
    if (bloc.type !== 'block' || bloc.parentId !== dalle.parentId || bloc.rotation) return
    const [x, y, z] = bloc.position
    const dessus = bloc.topology.vertices.slice(4)
    if (dessus.length !== 4 || !memeCote(y, sol)) return
    const cote = y + dessus[0].position[1]
    if (cote <= haut || dessus.some((v) => v.position[1] !== dessus[0].position[1])) return
    haut = cote
    marches.push(dessus.map(({ position: [u, , v] }) => [x + u, z + v]))
  }
  if (marches.length >= 2 && memeCote(haut, dalle.elevation)) return marches
}

function verifierSol(
  nodes: Graphe,
  bat: BuildingNode,
  etage: Etage,
  piece: SolStudio,
  sol: number,
  dalles: Set<SlabNode>,
  forme: MultiPolygon,
) {
  const retraits: Ring[] = []
  for (const p of piece.plateformes) {
    if (!p || !repere(p.id) || !positif(p.mm2) || !Number.isSafeInteger(p.zMm)) return false
    const dalle = [...dalles].find(
      (d) =>
        memeCote(d.elevation - sol, (p.zMm - etage.zMm) / 1000) &&
        Math.round(area([{ outer: d.polygon, holes: d.holes }]) * 1e6) === p.mm2 &&
        area(difference(d.polygon, forme)) < 1e-6,
    )
    if (!dalle) return false
    dalles.delete(dalle)
    const marches = acces(nodes, bat, dalle, sol, p.id)
    if (!marches) return false
    retraits.push(...marches)
    if (memeCote(dalle.elevation - dalle.thickness, sol)) retraits.push(dalle.polygon)
  }
  const net = retraits.length ? difference(forme, union(retraits)) : forme
  return Math.round(area(net) * 1e6) === piece.netteMm2
}

// Refuser le bloc entier au premier lien ambigu ou périmé. Le contrôle
// géométrique ne modifie ni le graphe ni le contour de placement Pascal.
export function surfacesStudio(nodes: Graphe, bat: BuildingNode, levelId: string) {
  const ref = bat.metadata?.surfacesStudio as { version: number; niveaux: Etage[] } | undefined
  if (ref?.version !== 1 || !Array.isArray(ref.niveaux)) return
  const tous = Object.values(nodes)
  const niveaux = tous.filter((n): n is LevelNode => n.type === 'level' && n.parentId === bat.id)
  const rdc = niveaux.find((n) => n.level === 0)
  if (!rdc || (bat.groundLevelId && bat.groundLevelId !== rdc.id)) return
  const dalleRdc = tous.find(
    (n) => n.type === 'slab' && n.parentId === rdc.id && n.plateRole === 'base',
  )
  const basRdc = levelPlaneWorldY(nodes, rdc.id)
  if (dalleRdc?.type !== 'slab' || basRdc == null) return
  const zero = basRdc + dalleRdc.elevation
  const ids = new Set<string>(niveaux.map((n) => n.id))
  const zones = tous.filter((n) => n.type === 'zone' && n.parentId && ids.has(n.parentId))
  const restants = new Set(zones.map((n) => n.id))
  const reperes = new Set<string>()
  const resultat = new Map<string, SolStudio>()
  for (const e of ref.niveaux) {
    if (!e || !repere(e.niveauId) || reperes.has(e.niveauId) || !Number.isSafeInteger(e.zMm)) return
    reperes.add(e.niveauId)
    const niveau = niveaux.find((n) => n.id === e.levelId)
    if (!niveau || !ids.delete(niveau.id) || !bat.children.includes(niveau.id)) return
    if (!Array.isArray(e.pieces) || !e.pieces.length || !positif(e.netteMm2)) return
    const dalles = tous.filter((n): n is SlabNode => n.type === 'slab' && n.parentId === niveau.id)
    const base = dalles.find((d) => d.plateRole === 'base')
    const bas = levelPlaneWorldY(nodes, niveau.id)
    if (!base || bas == null || !memeCote(bas + base.elevation - zero, e.zMm / 1000)) return
    const locales = new Set(dalles.filter((d) => d !== base))
    // Au niveau d'arrivée, seule la trémie explicite enlève du sol.
    const sansArrivees = Object.fromEntries(
      Object.entries(nodes).filter(([, n]) => n.type !== 'stair' || n.toLevelId !== e.levelId),
    )
    let somme = 0
    for (const p of e.pieces) {
      if (
        !p ||
        typeof p.zoneId !== 'string' ||
        !positif(p.netteMm2) ||
        !Array.isArray(p.plateformes)
      )
        return
      if (
        typeof p.pieceId !== 'string' ||
        !p.pieceId.startsWith(`${e.niveauId}/`) ||
        !repere(p.pieceId.slice(e.niveauId.length + 1)) ||
        reperes.has(p.pieceId)
      )
        return
      reperes.add(p.pieceId)
      const zone = nodes[p.zoneId as AnyNodeId]
      if (
        zone?.type !== 'zone' ||
        zone.id !== p.zoneId ||
        zone.parentId !== e.levelId ||
        !niveau.children.includes(zone.id) ||
        !restants.delete(zone.id)
      )
        return
      const forme = zoneNetFootprint(zone, sansArrivees)
      if (!verifierSol(nodes, bat, e, p, base.elevation, locales, forme)) return
      for (const plateforme of p.plateformes) {
        if (reperes.has(plateforme.id)) return
        reperes.add(plateforme.id)
      }
      somme += p.netteMm2
      if (e.levelId === levelId) resultat.set(zone.id, p)
    }
    if (locales.size || somme !== e.netteMm2) return
  }
  if (!restants.size) return resultat
}
