import {
  type AnyNode,
  type AnyNodeId,
  area,
  containsPoint,
  difference,
  distanceToBoundary,
  getScaledDimensions,
  levelLocalToWorldXZ,
  type MultiPolygon,
  polygonContainsPolygon,
  polygonInteriorPoint,
  polygonsIntersect,
  polygonsOverlap,
  type Ring,
  rayToPolygon,
  union,
  zoneNetFootprint,
} from '@pascal-app/core'
import { planFootprintCorners } from '@pascal-app/core/plan-footprint'
import type { Niveau } from './chargement'
import { type SolStudio, surfacesStudio } from './surfaces-studio'

type Point = Ring[number]
export type Piece = {
  id: string
  nom: string
  surface: number
  studio?: SolStudio
  sol: number
  net: MultiPolygon
  libre: MultiPolygon
  champ: MultiPolygon
  reperes: Point[]
}

// La surface provient du même contour que le métré Pascal. Le mobilier ne
// change jamais la surface : on ne le retire que pour placer le texte et l'œil.
export function piecesDuNiveau(nodes: Record<AnyNodeId, AnyNode>, niveau: Niveau): Piece[] {
  const etage = nodes[niveau.id as AnyNodeId]
  if (etage?.type !== 'level' || !etage.visible || !etage.parentId || niveau.toit) return []
  const batiment = nodes[etage.parentId as AnyNodeId]
  if (batiment?.type !== 'building' || !batiment.visible) return []
  const references = surfacesStudio(nodes, batiment, etage.id)
  // Les anciens niveaux négatifs servent de vide sanitaire. Seul un
  // sous-sol avec des pièces Studio vérifiées peut porter des étiquettes.
  if (niveau.index < 0 && !references?.size) return []
  const monde = ([x, z]: Point) => levelLocalToWorldXZ(batiment, x, z)
  const niveauVisible = Object.values(nodes).filter((n) => n.parentId === etage.id && n.visible)
  const auSol: Ring[] = [],
    hauts: Ring[] = []
  for (const n of niveauVisible) {
    if (n.type !== 'item' || n.asset.attachTo || n.position[1] > 2) continue
    const taille = getScaledDimensions(n)
    const empreinte = planFootprintCorners(n.position, taille, -n.rotation[1])
    auSol.push(empreinte)
    // On voit au-dessus d'un lit ou d'une table, pas à travers un placard.
    if (n.position[1] <= 1.65 && n.position[1] + taille[1] >= 1.4) hauts.push(empreinte)
  }
  const meubles = union(auSol),
    ecrans = union(hauts)
  const placer = (formes: MultiPolygon) =>
    formes.map(({ outer, holes }) => ({
      outer: outer.map(monde),
      holes: holes.map((h) => h.map(monde)),
    }))
  const pieces: Piece[] = []
  for (const zone of niveauVisible) {
    if (
      zone.type !== 'zone' ||
      zone.spaceRole !== 'room' ||
      !zone.name.trim() ||
      zone.enclosureStatus === 'open' ||
      zone.hasFloor === false ||
      zone.floor?.support === 'open'
    )
      continue
    const forme = zoneNetFootprint(zone, nodes)
    const surface = area(forme)
    if (!(surface > 0)) continue
    const net = placer(forme)
    const libre = placer(difference(forme, meubles)).sort((a, b) => area([b]) - area([a]))
    const champ = ecrans.length ? placer(difference(forme, ecrans)) : net
    const reperes: Point[] = []
    const origine = (zone.metadata as { authorScene?: { seed?: Point } } | undefined)?.authorScene
      ?.seed
    if (Array.isArray(origine) && origine.length === 2 && origine.every(Number.isFinite))
      reperes.push(monde(origine))
    for (const { outer: polygon, holes } of (libre.length ? libre : net).slice(0, 3)) {
      reperes.push(
        polygonInteriorPoint({ polygon, holes }),
        polygonInteriorPoint({ polygon, holes }, true),
      )
    }
    pieces.push({
      id: zone.id,
      nom: zone.name,
      surface,
      studio: references?.get(zone.id),
      sol: niveau.sol,
      net,
      libre,
      champ,
      reperes,
    })
  }
  return pieces.sort((a, b) => b.surface - a.surface)
}

// Les quatre coins seuls ne suffisent pas : une étiquette peut franchir
// une trémie ou le décroché d'une pièce en L entre deux coins.
export function tientDans(formes: MultiPolygon, [x, z]: Point, w: number, h: number) {
  if (!(w > 0 && h > 0)) return false
  const cadre: Ring = [
    [x - w, z - h],
    [x + w, z - h],
    [x + w, z + h],
    [x - w, z + h],
  ]
  return formes.some(
    (forme) =>
      polygonContainsPolygon(forme.outer, cadre) &&
      !polygonsIntersect(forme.outer, cadre) &&
      !forme.holes.some((trou) => polygonsOverlap(trou, cadre)),
  )
}

// Une marge d'un pixel et demi couvre l'arrondi du centre à l'écran
// et celui des dimensions du texte sans écarter les petites pièces.
export function demiTailleEtiquette(pixels: number) {
  return pixels / 2 + 1.5
}

function recul(formes: MultiPolygon, origine: Point, angle: number) {
  const dx = -Math.sin(angle),
    dz = -Math.cos(angle)
  let distance = 20
  for (const { outer, holes } of formes) {
    for (const ring of [outer, ...holes]) {
      const impact = rayToPolygon(ring, origine, dx, dz)
      if (impact) distance = Math.min(distance, impact.distance)
    }
  }
  return distance
}

function orientation(piece: Piece, point: Point) {
  // Mesurer aussi de part et d'autre de l'axe : un rayon isolé passant
  // entre deux meubles ne suffit pas à offrir une bonne vue de la pièce.
  const pas = Math.PI / 32
  const portees = Array.from({ length: 64 }, (_, i) => recul(piece.champ, point, i * pas))
  const vue = (i: number) => portees[(i + 64) % 64]!
  let yaw = 0,
    meilleur = 0
  for (let i = 0; i < portees.length; i++) {
    const libre = Math.min(2, recul(piece.libre, point, i * pas))
    const score =
      vue(i) + Math.min(vue(i - 2), vue(i + 2)) + 0.5 * (vue(i - 4) + vue(i + 4)) + libre
    if (score > meilleur) {
      meilleur = score
      yaw = i * pas
    }
  }
  return yaw
}

function priorite({ nom }: Piece) {
  if (/\b(s[ée]jour|salon|pi[èe]ce de vie|palier|entr[ée]e|hall)\b/i.test(nom)) return 0
  if (/\b(garage|cellier|wc|buanderie|dressing)\b/i.test(nom)) return 2
  return 1
}

export function departVisite(pieces: Piece[]) {
  // Garder le tri par surface pour les légendes. En visite, privilégier
  // les pièces de vie et le palier, puis les autres pièces praticables.
  for (const piece of [...pieces].sort((a, b) => priorite(a) - priorite(b))) {
    const { libre, reperes, sol } = piece
    const point = reperes.find(
      (p) => containsPoint(libre, p) && distanceToBoundary(libre, p) >= 0.48,
    )
    if (!point) continue
    const [x, z] = point
    return { floor: [x, sol, z] as [number, number, number], yaw: orientation(piece, point) }
  }
  return null
}
