import {
  type AnyNode,
  type AnyNodeId,
  calculateLevelMiters,
  difference,
  getOpeningWallCut,
  getWallPlanFootprint,
  getWallTop,
  levelLocalToWorldXZ,
  type Ring,
  useScene,
  type WallNode,
  wallSupportForNodes,
} from '@pascal-app/core'
import { useViewer } from '@pascal-app/viewer'
import { useLayoutEffect, useMemo } from 'react'
import { ShapeUtils, Vector2 } from 'three'
import type { Niveau } from './chargement'

// Une tête de mur inclinée peut ne traverser la coupe que sur une partie
// de sa longueur. Intersecter le contour avec le demi-plan encore bâti.
function sousSommet(mur: WallNode, contour: Ring, debut: number, fin: number): Ring {
  if (debut <= 0 && fin <= 0) return []
  if (debut > 0 && fin > 0) return contour
  const [x, z] = mur.start
  const dx = mur.end[0] - x,
    dz = mur.end[1] - z
  const hauteur = ([a, b]: Ring[number]) =>
    debut + ((fin - debut) * ((a - x) * dx + (b - z) * dz)) / (dx * dx + dz * dz)
  const resultat: Ring = []
  for (const [i, a] of contour.entries()) {
    const b = contour[(i + 1) % contour.length]
    const ha = hauteur(a),
      hb = hauteur(b)
    if (ha > 0) resultat.push(a)
    if (ha > 0 !== hb > 0) {
      const t = ha / (ha - hb)
      resultat.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
    }
  }
  return resultat
}

// Fermer uniquement les murs que le plan horizontal traverse. Pascal donne
// les onglets, les appuis et la réservation réelle de chaque porte ou baie.
export function sectionsMurs(nodes: Record<AnyNodeId, AnyNode>, niveau: Niveau, altitude: number) {
  const etage = nodes[niveau.id as AnyNodeId]
  if (etage?.type !== 'level' || !etage.visible || !etage.parentId) return null
  const batiment = nodes[etage.parentId as AnyNodeId]
  if (batiment?.type !== 'building' || !batiment.visible) return null
  const murs = Object.values(nodes).filter(
    (n): n is WallNode => n.type === 'wall' && n.parentId === etage.id && n.visible,
  )
  const onglets = calculateLevelMiters(murs)
  const y = altitude - niveau.bas
  const positions: number[] = []
  for (const mur of murs) {
    const appui = wallSupportForNodes(mur, nodes)
    if (y <= appui.elevation) continue
    const contour = getWallPlanFootprint(mur, onglets).map(({ x, y }): [number, number] => [x, y])
    const hauteur = (t: number) => getWallTop(mur, etage.id, nodes, appui.elevation, t) - y
    const plein = sousSommet(mur, contour, hauteur(0), hauteur(1))
    if (plein.length < 3) continue
    const baies = []
    for (const id of mur.children) {
      const enfant = nodes[id as AnyNodeId]
      if (enfant?.type !== 'door' && enfant?.type !== 'window') continue
      const { bottom, top, band } = getOpeningWallCut(mur, enfant, nodes, appui, onglets)
      if (bottom < y && y < top && band.length >= 3) baies.push({ outer: band, holes: [] })
    }
    for (const { outer, holes } of difference(plein, baies)) {
      const vecteurs = (anneau: Ring) => anneau.map(([x, z]) => new Vector2(x, z))
      const faces = ShapeUtils.triangulateShape(vecteurs(outer), holes.map(vecteurs))
      const points = [outer, ...holes].flat().map(([x, z]) => levelLocalToWorldXZ(batiment, x, z))
      for (const [a, b, c] of faces) {
        // Le repère 2D (x, z) est inversé vu du dessus.
        for (const i of [a, c, b]) positions.push(points[i][0], altitude, points[i][1])
      }
    }
  }
  return positions.length ? new Float32Array(positions) : null
}

export function Coupe({ niveau, altitude }: { niveau: Niveau; altitude: number }) {
  const nodes = useScene((s) => s.nodes)
  const positions = useMemo(() => sectionsMurs(nodes, niveau, altitude), [nodes, niveau, altitude])
  useLayoutEffect(() => {
    useViewer.setState({
      sectionEnabled: true,
      sectionAxis: 'y',
      sectionFlipped: false,
      sectionPosition: altitude,
      sectionShadows: 'cut',
    })
    return () => {
      useViewer.setState({ sectionEnabled: false })
    }
  }, [altitude])
  if (!positions) return null
  return (
    <mesh name="Sections de murs">
      <bufferGeometry>
        <bufferAttribute args={[positions, 3]} attach="attributes-position" />
      </bufferGeometry>
      <meshBasicMaterial color="#59615c" toneMapped={false} />
    </mesh>
  )
}
