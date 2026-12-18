import { getWallBaseElevationForNodes } from '../../hooks/spatial-grid/spatial-grid-manager'
import { FLAT_GROUND_Y } from '../../lib/site-ground-height'
import { heightAt } from '../../lib/terrain-field'
import { persistedTerrainFieldOf } from '../../lib/terrain-source-persisted'
import { queryNodes } from '../../runtime/node-queries'
import { type DownspoutNode, usesAutomaticDownspoutLength } from '../../schema/nodes/downspout'
import {
  computeGutterEaveY,
  type GutterNode,
  getGutterFasciaMount,
} from '../../schema/nodes/gutter'
import type { RoofSegmentNode } from '../../schema/nodes/roof-segment'
import type { SiteNode } from '../../schema/nodes/site'
import type { AnyNode, AnyNodeId } from '../../schema/types'
import { getLevelElevations } from '../../services/storey'
import { computeDownspoutPath, effectiveWallJog, routingForOutlet } from './downspout-routing'
import { placeGutterOutlet } from './outlet-lookup'
import { rainwaterLandings, rotateAndTranslate } from './rainwater-landing'
import { DOWNSPOUT_SPLASH, downspoutPipeDims } from './rainwater-profile'

const DEFAULT_MAX_RUN_PER_DOWNSPOUT_M = 10
const OUTLET_END_INSET_M = 0.16
const CONNECTION_TOLERANCE_M = 0.1
const CONNECTION_TOLERANCE_SQ = CONNECTION_TOLERANCE_M * CONNECTION_TOLERANCE_M

type Point2D = readonly [number, number]
type GutterEnd = {
  gutterIndex: number
  offset: number
  point: Point2D
}

export type AutoDownspoutPlacement = {
  gutterId: GutterNode['id']
  offset: number
}

export type AutomaticDownspoutInput = {
  segments: readonly RoofSegmentNode[]
  gutters: readonly GutterNode[]
  downspouts: readonly DownspoutNode[]
  maxRunPerDownspout?: number
}

// A point on the gutter's own mesh, expressed in gutter-mesh-local
// coordinates: `alongX` is the signed distance from the gutter center along
// its length, `outwardZ` the outward offset from the eave line. For a curved
// run the flat (alongX, outwardZ) is bent onto the concentric arc descriptor
// (matches the mapping the outlet lookup + gutter geometry use); a straight
// gutter passes through unchanged.
function gutterMeshPoint(gutter: GutterNode, alongX: number, outwardZ: number): Point2D {
  const arc = gutter.arc
  if (!arc) return [alongX, outwardZ]
  const signedRef = (Math.sign(arc.centerZ) || 1) * arc.radius
  if (Math.abs(signedRef) < 1e-9) return [alongX, outwardZ]
  const phi = (alongX - arc.centerX) / signedRef
  const radial = outwardZ - arc.centerZ
  return [arc.centerX - radial * Math.sin(phi), arc.centerZ + radial * Math.cos(phi)]
}

function gutterPointInRoofFrame(
  gutter: GutterNode,
  segment: RoofSegmentNode | undefined,
  offset: number,
): Point2D {
  const local = rotateAndTranslate(
    gutterMeshPoint(gutter, offset, 0),
    gutter.position,
    gutter.rotation ?? 0,
  )
  return segment ? rotateAndTranslate(local, segment.position, segment.rotation ?? 0) : local
}

// The gutter's mount height in the host segment's local frame. Lean-to gutters
// can be raised to a shared eave line (stored as `leanToGutterEaveY` metadata by
// the lean-to assembly); the renderer mounts there rather than at the segment's
// own eave, so the outlet elevation must read the prescribed value when present.
function prescribedGutterEaveY(gutter: GutterNode): number | null {
  const metadata = gutter.metadata
  if (!(metadata && typeof metadata === 'object' && !Array.isArray(metadata))) return null
  const value = (metadata as Record<string, unknown>).leanToGutterEaveY
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

type Pipe = Pick<DownspoutNode, 'shape' | 'diameter' | 'standoff' | 'terminal'>
type Discharge = { length: number; roofTerminal?: 'straight' | 'kickout'; bed?: number[] }

export function resolveAutomaticDownspoutLength(
  nodes: Record<AnyNodeId, AnyNode>,
  segment: RoofSegmentNode,
  gutter: GutterNode,
  outletOffset: number,
  pipe?: Pipe,
  outletDiameter = 0.07,
): number {
  return resolveDischarge(nodes, segment, gutter, outletOffset, pipe, outletDiameter).length
}

function resolveDischarge(
  nodes: Record<AnyNodeId, AnyNode>,
  segment: RoofSegmentNode,
  gutter: GutterNode,
  outletOffset: number,
  pipe: Pipe | undefined,
  outletDiameter: number,
): Discharge {
  const roofCandidate = segment.parentId ? nodes[segment.parentId as AnyNodeId] : undefined
  const roof = roofCandidate?.type === 'roof' ? roofCandidate : undefined
  const roofParent = roof?.parentId ? nodes[roof.parentId as AnyNodeId] : undefined
  const leanTo = roofParent?.type === 'lean-to-extension' ? roofParent : undefined
  const wallCandidate = leanTo?.parentId ? nodes[leanTo.parentId as AnyNodeId] : undefined
  const wall = wallCandidate?.type === 'wall' ? wallCandidate : undefined
  const levelCandidate = wall?.parentId ? nodes[wall.parentId as AnyNodeId] : roofParent
  const level = levelCandidate?.type === 'level' ? levelCandidate : undefined
  const elevations = level ? getLevelElevations(nodes) : undefined
  const source = level && elevations?.get(level.id)
  const buildingCandidate = source?.buildingId ? nodes[source.buildingId as AnyNodeId] : undefined
  const building = buildingCandidate?.type === 'building' ? buildingCandidate : undefined
  const site = queryNodes<SiteNode>(nodes, { type: 'site' })[0]
  const terrain = persistedTerrainFieldOf(site)
  const buildingY = building?.position?.[1] ?? 0
  const outletWorldY =
    buildingY +
    (source?.baseY ?? 0) +
    (wall ? getWallBaseElevationForNodes(wall, nodes) : 0) +
    (leanTo?.position[1] ?? 0) +
    (roof?.position?.[1] ?? 0) +
    (segment.position?.[1] ?? 0) +
    (prescribedGutterEaveY(gutter) ?? computeGutterEaveY(segment)) -
    Math.max(0.04, gutter.size)

  // A site draws flat ground just below the datum. Standalone roof
  // assemblies (no site) still use their own local zero.
  const flat = site ? FLAT_GROUND_Y : 0
  const flatDrop = { length: Math.max(0.1, outletWorldY - flat) }
  const decks =
    building && source && elevations ? rainwaterLandings(nodes, elevations, source, buildingY) : []
  if (!terrain && !decks.length) return flatDrop
  const outlet = placeGutterOutlet(gutter, outletOffset, outletDiameter)
  if (!outlet) return flatDrop
  const routing = routingForOutlet(gutter, segment, outlet)
  const section = pipe ?? { shape: 'auto' as const, diameter: outletDiameter, standoff: 0.02 }
  const jog = effectiveWallJog(section, routing)
  const dims = downspoutPipeDims(section, routing)
  const radius = dims.shape === 'round' ? dims.halfX : Math.hypot(dims.halfX, dims.halfZ)
  const allowKick = pipe?.terminal !== 'straight'
  const wallAngle = wall ? Math.atan2(wall.end[1] - wall.start[1], wall.end[0] - wall.start[0]) : 0
  // The mesh bends a curved gutter first, then routes a straight pipe
  // relative to the drilled collar. Sample the centre of its actual mouth.
  const atLevel = (offset: number, along = 0) => {
    const foot = rotateAndTranslate(
      [outlet.x + along, outlet.z + offset],
      gutter.position,
      gutter.rotation ?? 0,
    )
    const roofPoint = rotateAndTranslate(foot, segment.position, segment.rotation ?? 0)
    const leanToPoint = rotateAndTranslate(roofPoint, roof?.position, roof?.rotation ?? 0)
    const wallLocalPoint = leanTo
      ? rotateAndTranslate(leanToPoint, leanTo.position, leanTo.rotation[1])
      : leanToPoint
    return wall
      ? rotateAndTranslate(wallLocalPoint, [wall.start[0], 0, wall.start[1]], -wallAngle)
      : wallLocalPoint
  }
  const grade = (levelPoint: Point2D) => {
    const [x, z] = rotateAndTranslate(levelPoint, building?.position, building?.rotation?.[1] ?? 0)
    return terrain ? heightAt(terrain, x, z) : flat
  }
  const targetAt = (offset: number) => {
    const levelPoint = atLevel(offset)
    let surface = grade(levelPoint)
    let receiver: (typeof decks)[number] | undefined
    for (const deck of decks) {
      const cover = deck.height(levelPoint)
      if (!(cover < outletWorldY && cover > surface)) continue
      surface = cover
      receiver = deck
    }
    // Keep the entire lip clear, even for an oversize pipe on a steep deck.
    const gap = receiver ? Math.max(0.06, radius / receiver.cosTheta + 0.001) : 0
    return { length: Math.max(0.1, outletWorldY - surface - gap), receiver, surface }
  }
  const run = targetAt(-jog)
  const straight: Discharge = {
    length: run.length,
    roofTerminal: run.receiver ? 'straight' : undefined,
  }
  const z = computeDownspoutPath(run.length, jog, allowKick).bottom[2]
  if (z === -jog) return straight
  const mouth = targetAt(z)
  const kicked = computeDownspoutPath(mouth.length, jog, allowKick)
  // At a cut edge the leg against the wall may meet a higher roof even
  // though the kicked mouth would miss it. Never take that leg through it.
  if (run.receiver && run.receiver !== mouth.receiver && run.length < mouth.length) return straight
  if (kicked.bottom[2] !== z) {
    // The short leg would lose its kick, so the sampling point must be
    // pinned as well. A long grade drop must not grow the kick back.
    if (mouth.receiver && !run.receiver) return { length: run.length, roofTerminal: 'straight' }
    return straight
  }
  if (run.receiver && -kicked.wallRunBottomY > run.length) return straight
  if (!mouth.receiver && terrain && pipe?.terminal === 'splash') {
    const { width, length } = DOWNSPOUT_SPLASH
    const bed = [z, z + length].flatMap((depth) =>
      [-width / 2, width / 2].map((x) => grade(atLevel(depth, x)) - mouth.surface),
    )
    if (bed.some((value) => Math.abs(value) > 1e-6)) return { length: mouth.length, bed }
  }
  return { length: mouth.length, roofTerminal: mouth.receiver ? 'kickout' : undefined }
}

const stackDependencies = new Set<AnyNode['type']>([
  'site',
  'building',
  'level',
  'slab',
  'wall',
  'lean-to-extension',
  'roof',
])

/** A receiver can be on a different roof and level. Use both snapshots
 * so deleting it or withdrawing its designation also restores the run. */
export function affectedAutomaticDownspoutIds(
  nodes: Readonly<Record<AnyNodeId, AnyNode>>,
  previous: Readonly<Record<AnyNodeId, AnyNode>>,
  changedIds: Iterable<AnyNodeId>,
  automaticIds?: ReadonlySet<AnyNodeId>,
): Set<AnyNodeId> {
  const affected = new Set<AnyNodeId>()
  const hosts = new Set<string>()
  let all = false
  for (const id of changedIds) {
    const current = nodes[id]
    const prior = previous[id]
    const node = current ?? prior
    if (!node) continue
    if (node.type === 'downspout') {
      if (current?.type === 'downspout' && usesAutomaticDownspoutLength(current)) affected.add(id)
    } else if (
      stackDependencies.has(node.type) ||
      (node.type === 'roof-segment' &&
        (current?.metadata?.rainwaterLanding === true ||
          prior?.metadata?.rainwaterLanding === true))
    ) {
      all = true
      break
    } else if (node.type === 'roof-segment' || node.type === 'gutter') hosts.add(id)
  }
  if (!all && !hosts.size) return affected
  const candidates = automaticIds ?? queryNodes(nodes, { type: 'downspout' }).map((node) => node.id)
  for (const id of candidates) {
    const pipe = nodes[id]
    if (pipe?.type !== 'downspout' || !pipe.gutterId || !usesAutomaticDownspoutLength(pipe))
      continue
    const gutter = nodes[pipe.gutterId as AnyNodeId]
    if (
      all ||
      hosts.has(pipe.gutterId) ||
      (gutter?.type === 'gutter' && gutter.roofSegmentId && hosts.has(gutter.roofSegmentId))
    )
      affected.add(id)
  }
  return affected
}

// A read-only presentation can switch the survey under a scene. Derive
// the same corrections as the editor without editing the saved graph.
export function automaticDownspoutUpdates(
  nodes: Record<AnyNodeId, AnyNode>,
  candidateIds: Iterable<AnyNodeId> = queryNodes(nodes, { type: 'downspout' }).map(
    (node) => node.id,
  ),
) {
  const updates: {
    id: AnyNodeId
    data: { length: number; metadata?: DownspoutNode['metadata'] }
  }[] = []
  for (const id of candidateIds) {
    const pipe = nodes[id]
    if (pipe?.type !== 'downspout' || !pipe.gutterId || !usesAutomaticDownspoutLength(pipe))
      continue
    const gutter = nodes[pipe.gutterId as AnyNodeId]
    if (gutter?.type !== 'gutter' || !gutter.roofSegmentId) continue
    const segment = nodes[gutter.roofSegmentId as AnyNodeId]
    const outlet = gutter.outlets?.find((entry) => entry.id === pipe.outletId)
    if (segment?.type !== 'roof-segment' || !outlet) continue
    const { length, roofTerminal, bed } = resolveDischarge(
      nodes,
      segment,
      gutter,
      outlet.offset,
      pipe,
      outlet.diameter,
    )
    // Keep the specified terminal intact: moving a roof away must restore
    // the original ground fitting, including an explicit kickout or drain.
    const priorBed = pipe.metadata?.rainwaterBed
    const sameBed = bed
      ? Array.isArray(priorBed) &&
        priorBed.length === bed.length &&
        bed.every((height, i) => Math.abs(height - priorBed[i]) <= 1e-6)
      : priorBed === undefined
    if (!sameBed || roofTerminal !== pipe.metadata?.rainwaterDischarge) {
      const metadata = { ...pipe.metadata }
      if (roofTerminal) metadata.rainwaterDischarge = roofTerminal
      else delete metadata.rainwaterDischarge
      if (bed) metadata.rainwaterBed = bed
      else delete metadata.rainwaterBed
      updates.push({ id, data: { length, metadata } })
    } else if (Math.abs(length - pipe.length) > 1e-6) updates.push({ id, data: { length } })
  }
  return updates
}

function distanceSquared(a: Point2D, b: Point2D) {
  return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2
}

function find(parent: number[], value: number): number {
  let root = value
  while (parent[root] !== root) root = parent[root]!
  while (parent[value] !== value) {
    const next = parent[value]!
    parent[value] = root
    value = next
  }
  return root
}

function union(parent: number[], a: number, b: number) {
  const rootA = find(parent, a)
  const rootB = find(parent, b)
  if (rootA !== rootB) parent[rootB] = rootA
}

function addUniquePlacement(
  placements: AutoDownspoutPlacement[],
  seen: Set<string>,
  gutter: GutterNode,
  offset: number,
) {
  const key = `${gutter.id}:${offset.toFixed(6)}`
  if (seen.has(key)) return
  seen.add(key)
  placements.push({ gutterId: gutter.id, offset })
}

export function planAutomaticDownspouts({
  segments,
  gutters,
  downspouts,
  maxRunPerDownspout = DEFAULT_MAX_RUN_PER_DOWNSPOUT_M,
}: AutomaticDownspoutInput): AutoDownspoutPlacement[] {
  if (gutters.length === 0) return []

  const segmentById = new Map<string, RoofSegmentNode>(
    segments.map((segment) => [segment.id, segment]),
  )
  const parent = gutters.map((_, index) => index)
  const ends: GutterEnd[] = []
  for (let gutterIndex = 0; gutterIndex < gutters.length; gutterIndex++) {
    const gutter = gutters[gutterIndex]!
    const halfLength = Math.max(0, gutter.length) / 2
    const segment = gutter.roofSegmentId ? segmentById.get(gutter.roofSegmentId) : undefined
    ends.push(
      {
        gutterIndex,
        offset: halfLength,
        point: gutterPointInRoofFrame(gutter, segment, halfLength),
      },
      {
        gutterIndex,
        offset: -halfLength,
        point: gutterPointInRoofFrame(gutter, segment, -halfLength),
      },
    )
  }

  const connectedEnds = new Set<number>()
  for (let i = 0; i < ends.length; i++) {
    for (let j = i + 1; j < ends.length; j++) {
      const a = ends[i]!
      const b = ends[j]!
      if (a.gutterIndex === b.gutterIndex) continue
      if (distanceSquared(a.point, b.point) > CONNECTION_TOLERANCE_SQ) continue
      connectedEnds.add(i)
      connectedEnds.add(j)
      union(parent, a.gutterIndex, b.gutterIndex)
    }
  }

  const componentIndices = new Map<number, number[]>()
  for (let index = 0; index < gutters.length; index++) {
    const root = find(parent, index)
    const indices = componentIndices.get(root) ?? []
    indices.push(index)
    componentIndices.set(root, indices)
  }

  const gutterIndexById = new Map<string, number>(
    gutters.map((gutter, index) => [gutter.id, index]),
  )
  const placements: AutoDownspoutPlacement[] = []
  const seen = new Set<string>()
  const safeMaxRun = Math.max(0.5, maxRunPerDownspout)

  for (const indices of componentIndices.values()) {
    const indexSet = new Set(indices)
    const totalLength = indices.reduce(
      (sum, index) => sum + Math.max(0, gutters[index]?.length ?? 0),
      0,
    )
    const requiredCount = Math.max(1, Math.ceil(totalLength / safeMaxRun))
    const manualCount = downspouts.filter((downspout) => {
      if (!downspout.gutterId) return false
      const gutterIndex = gutterIndexById.get(downspout.gutterId)
      if (gutterIndex === undefined || !indexSet.has(gutterIndex)) return false
      const gutter = gutters[gutterIndex]
      return Boolean(
        gutter &&
          downspout.outletId &&
          (gutter.outlets ?? []).some((outlet) => outlet.id === downspout.outletId),
      )
    }).length
    let remaining = Math.max(0, requiredCount - manualCount)
    if (remaining === 0) continue

    const freeEnds = ends.filter(
      (end, endIndex) => indexSet.has(end.gutterIndex) && !connectedEnds.has(endIndex),
    )
    for (const end of freeEnds) {
      if (remaining === 0) break
      const gutter = gutters[end.gutterIndex]!
      const bound = Math.max(0, gutter.length / 2 - OUTLET_END_INSET_M)
      let offset = end.offset >= 0 ? bound : -bound
      const segment = gutter.roofSegmentId ? segmentById.get(gutter.roofSegmentId) : undefined
      if (segment && getGutterFasciaMount(segment)) {
        // A wide rake must not strand the leader beyond the corner of the house.
        const wallEnd = Math.max(
          0,
          (segment.width + segment.wallThickness) / 2 - OUTLET_END_INSET_M,
        )
        const shift = gutter.position[0] * Math.cos(gutter.rotation)
        offset = Math.max(
          -bound,
          Math.min(bound, Math.max(-wallEnd, Math.min(wallEnd, offset + shift)) - shift),
        )
      }
      addUniquePlacement(placements, seen, gutter, offset)
      remaining--
    }

    if (remaining === 0) continue

    const componentGutters = indices
      .map((index) => gutters[index]!)
      .sort((a, b) => b.length - a.length || a.id.localeCompare(b.id))
    const interiorCandidates: AutoDownspoutPlacement[] = []
    let round = 0
    while (interiorCandidates.length < remaining) {
      let addedThisRound = 0
      for (const gutter of componentGutters) {
        const interiorSlots = Math.max(1, Math.ceil(gutter.length / safeMaxRun) - 1)
        if (round >= interiorSlots) continue
        const offset = -gutter.length / 2 + (gutter.length * (round + 1)) / (interiorSlots + 1)
        interiorCandidates.push({ gutterId: gutter.id, offset })
        addedThisRound++
      }
      if (addedThisRound === 0) break
      round++
    }

    for (const candidate of interiorCandidates) {
      if (remaining === 0) break
      const gutter = gutters[gutterIndexById.get(candidate.gutterId)!]!
      addUniquePlacement(placements, seen, gutter, candidate.offset)
      remaining--
    }
  }

  return placements
}
