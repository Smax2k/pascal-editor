import {
  type AnyNodeId,
  computeDownspoutPath,
  DOWNSPOUT_SPLASH,
  type DownspoutNode,
  type DownspoutPath,
  type DownspoutRouting,
  downspoutPipeDims,
  effectiveWallJog,
  type GutterNode,
  type RoofSegmentNode,
  resolveGutterOutletById,
  routingForOutlet,
  type SceneApi,
  usesAutomaticDownspoutLength,
} from '@pascal-app/core'

export function effectiveDownspoutTerminal(node: DownspoutNode) {
  const discharge = node.metadata?.rainwaterDischarge
  if ((discharge === 'straight' || discharge === 'kickout') && usesAutomaticDownspoutLength(node))
    return discharge
  return node.terminal ?? 'splash'
}

type MeshPath = DownspoutPath & {
  anchor: number
  omitSplash?: boolean
  seat?: { bed: readonly number[]; top: number }
}

// Ground length is the distance to the survey, not the height of the lip.
// Keep that anchor (including the kick's horizontal offset) for old scenes.
export function downspoutMeshPath(
  node: DownspoutNode,
  routing?: DownspoutRouting | null,
): MeshPath {
  const terminal = effectiveDownspoutTerminal(node)
  const path = computeDownspoutPath(
    node.length,
    effectiveWallJog(node, routing),
    terminal !== 'straight',
  )
  const anchor = path.bottom[1]
  if (!usesAutomaticDownspoutLength(node) || node.metadata?.rainwaterDischarge)
    return { ...path, anchor }
  if (path.bottom[2] === path.wallRunZ) return { ...path, anchor, omitSplash: true }
  const samples = node.metadata?.rainwaterBed
  const bed =
    Array.isArray(samples) && samples.length === 4 && samples.every(Number.isFinite)
      ? samples
      : [0, 0, 0, 0]
  const top = terminal === 'splash' ? Math.max(0, ...bed) + DOWNSPOUT_SPLASH.thickness : 0
  const clearance = downspoutPipeDims(node, routing).halfZ + 0.015
  // On a very short drop leave room for the elbow before adding a block.
  const available = path.wallRunTopY - path.wallRunBottomY - 0.001
  const omitSplash = top + clearance > available
  const rise = omitSplash ? Math.min(available, clearance) : top + clearance
  path.wallRunBottomY += rise
  path.points[3]![1] += rise
  path.bottom[1] += rise
  return { ...path, anchor, omitSplash, seat: { bed, top } }
}

export {
  computeDownspoutPath,
  type DownspoutPath,
  type DownspoutRouting,
  downspoutPipeDims,
  effectiveWallJog,
} from '@pascal-app/core'

export function computeDownspoutRouting(
  gutter: GutterNode,
  segment: Pick<RoofSegmentNode, 'overhang'> & Partial<Pick<RoofSegmentNode, 'roofType'>>,
  outletId: string | undefined,
): DownspoutRouting | null {
  const outlet = resolveGutterOutletById(gutter, outletId)
  return outlet ? routingForOutlet(gutter, segment, outlet) : null
}

/** Walk downspout → gutter → segment for the editing handles. */
export function resolveDownspoutRouting(
  node: DownspoutNode,
  sceneApi: SceneApi,
): DownspoutRouting | null {
  if (!node.gutterId) return null
  const gutter = sceneApi.get<GutterNode>(node.gutterId as AnyNodeId)
  if (gutter?.type !== 'gutter') return null
  const segment = gutter.roofSegmentId
    ? sceneApi.get<RoofSegmentNode>(gutter.roofSegmentId as AnyNodeId)
    : undefined
  return computeDownspoutRouting(gutter, segment ?? { overhang: 0 }, node.outletId)
}
