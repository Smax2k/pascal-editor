import {
  type FloorplanGeometry,
  area as footprintArea,
  formatAreaLabel,
  type GeometryContext,
  polygonInteriorPoint,
  type ZoneNode,
  zoneNetFloorArea,
} from '@pascal-app/core'

export function buildZoneContextualDimensions(
  node: ZoneNode,
  ctx: GeometryContext,
): FloorplanGeometry | null {
  if (node.autoFromWalls && node.enclosureStatus === 'open') return null
  const polygon = node.polygon
  if (polygon.length < 3) return null
  // Fork Villarêva : surface nette (nu intérieur des murs, escalier et trémie déduits), comme
  // le métré du plan 2D ; à l'axe des murs sans scène.
  const area = ctx.sceneNodes
    ? zoneNetFloorArea(node, ctx.sceneNodes as Readonly<Record<string, never>>)
    : footprintArea([{ outer: polygon, holes: node.holes ?? [] }])
  const centroid = polygonInteriorPoint(node, true)
  if (area <= 1e-6) return null

  return {
    kind: 'dimension-label',
    appearance: 'outlined',
    cx: centroid[0],
    cy: centroid[1],
    text: formatAreaLabel(area, ctx.viewState?.unit ?? 'metric', 1),
    angle: 0,
  }
}
