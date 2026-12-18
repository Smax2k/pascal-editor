import { getRoofSegmentDeckReach, type Ring, type RoofSegmentNode, union } from '@pascal-app/core'
import { ShapeUtils, Vector2, Vector3 } from 'three'

// Joining two tessellated solids along only part of an edge leaves T-junctions.
// On a uniform terrace, triangulate the *outside* of the deck once instead.
// Each piece remains independently editable in the plan.
export function flatDeckFaces(segments: RoofSegmentNode[]): Vector3[][] | null {
  const first = segments[0]
  if (!first || segments.length < 2) return null
  const bottom = first.position[1]
  const top = bottom + first.deckThickness + first.shingleThickness
  if (!(top > bottom)) return null
  const footprints: Ring[] = []
  for (const piece of segments) {
    if (
      piece.roofType !== 'flat' ||
      piece.wallHeight !== 0 ||
      piece.rotation !== 0 ||
      piece.pitch !== 0 ||
      piece.position[1] !== bottom ||
      piece.fascia ||
      piece.arc ||
      piece.deckThickness !== first.deckThickness ||
      piece.shingleThickness !== first.shingleThickness
    )
      return null
    const [x, , z] = piece.position
    const extra = getRoofSegmentDeckReach(piece)
    const w = piece.width / 2 + extra.x,
      d = piece.depth / 2 + extra.z
    footprints.push([
      [x - w, z - d],
      [x + w, z - d],
      [x + w, z + d],
      [x - w, z + d],
    ])
  }
  const up: Vector3[][] = [],
    rest: Vector3[][] = []
  const vectors = (ring: Ring) => ring.map(([x, z]) => new Vector2(x, z))
  for (const { outer, holes } of union(footprints)) {
    const rings = [outer, ...holes]
    const points = rings.flat()
    const lower = points.map(([x, z]) => new Vector3(x, bottom, z))
    const upper = points.map(([x, z]) => new Vector3(x, top, z))
    for (const [a, b, c] of ShapeUtils.triangulateShape(vectors(outer), holes.map(vectors))) {
      // Positive winding in XZ faces down in Y-up coordinates.
      up.push([upper[a!]!, upper[c!]!, upper[b!]!])
      rest.push([lower[a!]!, lower[b!]!, lower[c!]!])
    }
    let start = 0
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i++) {
        const a = start + i,
          b = start + ((i + 1) % ring.length)
        rest.push([lower[a]!, upper[a]!, upper[b]!, lower[b]!])
      }
      start += ring.length
    }
  }
  return up.length ? [...up, ...rest] : null
}
