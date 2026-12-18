import {
  difference,
  getWallBodyCenterOffset,
  getWallChordFrame,
  getWallThickness,
  intersection,
  isCurvedWall,
  isFloorAnchoredOpening,
  type PlateLevelContext,
  type PlateSurfacePartition,
  parseRoomFinishRole,
  plateFinishKey,
  type Ring,
  union,
} from '@pascal-app/core'

// A transient mesh bucket. Picking keeps the underlying room's paint route.
export const SILL_PREFIX = 'sill:'
const SILL_COLOR = '#bdb9b1'

function exteriorBands(context: PlateLevelContext) {
  const bands: Ring[] = []
  for (const door of context.openings ?? []) {
    if (
      door.type !== 'door' ||
      door.openingKind !== 'door' ||
      door.source ||
      !door.frameDepth ||
      !isFloorAnchoredOpening(door)
    )
      continue
    const wall = context.walls.find((w) => w.id === door.parentId)
    if (!wall || isCurvedWall(wall)) continue
    const sign =
      wall.frontSide === 'exterior' && wall.backSide === 'interior'
        ? 1
        : wall.backSide === 'exterior' && wall.frontSide === 'interior'
          ? -1
          : 0
    if (!sign) continue

    const half = getWallThickness(wall) / 2
    const offset = sign * door.position[2]
    const outside = offset + door.frameDepth / 2
    if (outside >= half - 1e-6 || outside <= -half) continue
    // The runners sit directly on the floor. Keep the bed between them
    // neutral as well, independent of which leaf is currently over it.
    const inset =
      door.doorType === 'sliding' && door.slidingTracks
        ? Math.max(-half, offset - door.frameDepth / 2)
        : outside
    const { start, tangent, normal, length } = getWallChordFrame(wall)
    const left = Math.max(0, door.position[0] - door.width / 2)
    const right = Math.min(length, door.position[0] + door.width / 2)
    if (right <= left) continue
    const point = (station: number, depth: number): [number, number] => {
      const z = getWallBodyCenterOffset(wall) + sign * depth
      return [
        start.x + tangent.x * station + normal.x * z,
        start.y + tangent.y * station + normal.y * z,
      ]
    }
    bands.push([point(left, inset), point(right, inset), point(right, half), point(left, half)])
  }
  return union(bands)
}

/** Split only the indicative room pattern, after manual slabs and regions
 * have taken priority. Never mutate the shared partition or add a layer. */
export function withExteriorSills(partition: PlateSurfacePartition, context: PlateLevelContext) {
  if (!context.zones.some((zone) => zone.floor?.pattern)) return partition
  const bands = exteriorBands(context)
  if (!bands.length) return partition
  const cells = partition.cells.flatMap((cell) => {
    const room = parseRoomFinishRole(cell.role)
    if (!room || room.regionId) return [cell]
    const floor = context.zones.find((z) => z.id === room.zoneId)?.floor
    if (
      !floor?.pattern ||
      floor.script ||
      floor.finish !== cell.finish ||
      typeof cell.finish !== 'string' ||
      cell.finish.startsWith('library:')
    )
      return [cell]
    const polygons = intersection(cell.polygons, bands)
    if (!polygons.length) return [cell]
    const rest = difference(cell.polygons, bands)
    return [
      ...(rest.length ? [{ ...cell, polygons: rest }] : []),
      {
        role: SILL_PREFIX + cell.role,
        finish: SILL_COLOR,
        materialKey: plateFinishKey(SILL_COLOR),
        polygons,
      },
    ]
  })
  return { ...partition, cells }
}
