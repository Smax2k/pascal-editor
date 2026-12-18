import { queryNodes } from '../../runtime/node-queries'
import {
  getPitchedCoverY,
  getRoofSegmentVisibleTopBounds,
  getSegmentSlopeFrame,
  normalizeRoofSegmentTrim,
  type RoofSegmentNode,
} from '../../schema/nodes/roof-segment'
import type { AnyNode, AnyNodeId } from '../../schema/types'
import type { LevelElevation } from '../../services/storey'

type Point2D = readonly [number, number]

// Match the small clearance on the viewer's CSG trim cutters. The high
// abutment of a shed without fascia meets the wall with no clearance.
const TRIM_CUT_EPSILON = 0.002

export function rotateAndTranslate(
  point: Point2D,
  position: readonly [number, number, number] | undefined,
  rotation: number,
): Point2D {
  const cos = Math.cos(rotation)
  const sin = Math.sin(rotation)
  return [
    (position?.[0] ?? 0) + point[0] * cos + point[1] * sin,
    (position?.[2] ?? 0) - point[0] * sin + point[1] * cos,
  ]
}

function insideCorner(x: number, z: number, cutX: number, cutZ: number) {
  if (!cutX || !cutZ) return true
  const a = cutX + TRIM_CUT_EPSILON
  const b = cutZ + TRIM_CUT_EPSILON
  return x * b + z * a >= a * b - TRIM_CUT_EPSILON * Math.hypot(a, b)
}

// The diagonal cut planes start at the trimmed wall axes, not at the
// outer edges of the overhang. A bounding box alone spans the missing corners.
function landingFootprint(deck: RoofSegmentNode) {
  const trim = normalizeRoofSegmentTrim(deck)
  const { left, right, back, front } = trim
  const bounds = getRoofSegmentVisibleTopBounds({
    ...deck,
    trim: normalizeRoofSegmentTrim({ ...deck, trim: { left, right, back, front } }),
  })
  if (left) bounds.minX += TRIM_CUT_EPSILON
  if (right) bounds.maxX -= TRIM_CUT_EPSILON
  if (front) bounds.maxZ -= TRIM_CUT_EPSILON
  if (back && deck.fasciaHighEdge !== false) bounds.minZ += TRIM_CUT_EPSILON
  return (x: number, z: number) => {
    if (x < bounds.minX || x > bounds.maxX || z < bounds.minZ || z > bounds.maxZ) return false
    const fromLeft = x + deck.width / 2 - left
    const fromRight = deck.width / 2 - right - x
    const fromBack = z + deck.depth / 2 - back
    const fromFront = deck.depth / 2 - front - z
    return (
      insideCorner(fromLeft, fromFront, trim.frontLeftX, trim.frontLeftZ) &&
      insideCorner(fromRight, fromFront, trim.frontRightX, trim.frontRightZ) &&
      insideCorner(fromLeft, fromBack, trim.backLeftX, trim.backLeftZ) &&
      insideCorner(fromRight, fromBack, trim.backRightX, trim.backRightZ)
    )
  }
}

// Compare the two roofs in building coordinates. Only the terrain query
// needs the building's horizontal translation and rotation.
export function rainwaterLandings(
  nodes: Readonly<Record<AnyNodeId, AnyNode>>,
  elevations: ReadonlyMap<string, LevelElevation>,
  source: LevelElevation,
  buildingY: number,
) {
  return queryNodes<RoofSegmentNode>(nodes, { type: 'roof-segment' }).flatMap((deck) => {
    if (
      deck.roofType !== 'shed' ||
      deck.metadata?.rainwaterLanding !== true ||
      deck.roofSystem === 'glazed' ||
      deck.arc ||
      deck.shedFootprintPieces ||
      !deck.parentId
    )
      return []
    const roof = nodes[deck.parentId as AnyNodeId]
    if (roof?.type !== 'roof' || !roof.parentId) return []
    const support = elevations.get(roof.parentId)
    if (!support || support.buildingId !== source.buildingId || support.ordinal >= source.ordinal)
      return []
    const y = buildingY + support.baseY + (roof.position?.[1] ?? 0) + (deck.position?.[1] ?? 0)
    const [cx, cz] = rotateAndTranslate(
      [deck.position?.[0] ?? 0, deck.position?.[2] ?? 0],
      roof.position,
      roof.rotation ?? 0,
    )
    const angle = (roof.rotation ?? 0) + (deck.rotation ?? 0)
    const inside = landingFootprint(deck)
    const { cosTheta } = getSegmentSlopeFrame(deck)
    return [
      {
        cosTheta,
        height(point: Point2D) {
          const [x, z] = rotateAndTranslate([point[0] - cx, point[1] - cz], undefined, -angle)
          return inside(x, z) ? y + getPitchedCoverY(deck, z) : -Infinity
        },
      },
    ]
  })
}
