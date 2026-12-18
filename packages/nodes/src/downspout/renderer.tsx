'use client'

import {
  type AnyNodeId,
  type DownspoutNode,
  type GutterNode,
  type RoofSegmentNode,
  useLiveNodeOverrides,
  useRegistry,
  useScene,
} from '@pascal-app/core'
import type { JsonValue } from '@pascal-app/core/geometry'
import { type ColorPreset, useNodeEvents, useViewer } from '@pascal-app/viewer'
import { useMemo, useRef } from 'react'
import type * as THREE from 'three'
import { resolveGutterOutletById } from '../gutter/outlet-lookup'
import { segmentHasTrim, segmentTrimKey } from '../shared/segment-trim-clip'
import {
  useNotifyBatchOnChange,
  usePlainPartBuffer,
  usePlainSlotMaterials,
} from '../shared/use-plain-geometry-render'
import {
  buildPlainDownspoutGeometry,
  downspoutMaterialSlots,
  downspoutSegmentLocalPose,
} from './plain-geometry'
import { computeDownspoutRouting } from './routing'

/**
 * Downspout renderer. Mount chain mirrors the gutter's, then places the
 * registered ref at the outlet's segment-local pose so `NodeArrowHandles`
 * reads downspout-local coords directly.
 */
const DownspoutRenderer = ({ node: storeNode }: { node: DownspoutNode }) => {
  const ref = useRef<THREE.Group>(null!)
  useRegistry(storeNode.id, 'downspout', ref)
  const handlers = useNodeEvents(storeNode, 'downspout')
  const shading = useViewer((s) => s.shading)
  const textures = useViewer((s) => s.textures)
  const colorPreset: ColorPreset = useViewer((s) => s.colorPreset)
  const sceneTheme = useViewer((s) => s.sceneTheme)
  const sceneMaterials = useScene((s) => s.materials)

  const overrides = useLiveNodeOverrides(
    (s) => s.get(storeNode.id as AnyNodeId) as Partial<DownspoutNode> | undefined,
  )
  const node = useMemo(
    () => (overrides ? { ...storeNode, ...overrides } : storeNode),
    [storeNode, overrides],
  )

  const gutter = useScene((s) =>
    node.gutterId ? (s.nodes[node.gutterId as AnyNodeId] as GutterNode | undefined) : undefined,
  )
  const gutterOverrides = useLiveNodeOverrides((s) =>
    node.gutterId
      ? (s.get(node.gutterId as AnyNodeId) as Partial<GutterNode> | undefined)
      : undefined,
  )
  const effectiveGutter = useMemo(
    () => (gutter && gutterOverrides ? { ...gutter, ...gutterOverrides } : gutter),
    [gutter, gutterOverrides],
  )

  const segment = useScene((s) =>
    effectiveGutter?.roofSegmentId
      ? (s.nodes[effectiveGutter.roofSegmentId as AnyNodeId] as RoofSegmentNode | undefined)
      : undefined,
  )
  const segmentOverrides = useLiveNodeOverrides((s) =>
    effectiveGutter?.roofSegmentId
      ? (s.get(effectiveGutter.roofSegmentId as AnyNodeId) as Partial<RoofSegmentNode> | undefined)
      : undefined,
  )
  const effectiveSegment = useMemo(
    () => (segment && segmentOverrides ? { ...segment, ...segmentOverrides } : segment),
    [segment, segmentOverrides],
  )

  const routing = useMemo(
    () =>
      effectiveGutter && effectiveSegment
        ? computeDownspoutRouting(effectiveGutter, effectiveSegment, node.outletId)
        : null,
    [effectiveGutter, effectiveSegment, node.outletId],
  )

  const outlet = useMemo(
    () => (effectiveGutter ? resolveGutterOutletById(effectiveGutter, node.outletId) : null),
    [effectiveGutter, node.outletId],
  )
  const pose = useMemo(
    () =>
      effectiveGutter && effectiveSegment && outlet
        ? downspoutSegmentLocalPose(effectiveGutter, effectiveSegment, outlet)
        : null,
    [effectiveGutter, effectiveSegment, outlet],
  )

  const trimKey = segmentTrimKey(effectiveSegment)
  const hasTrim = segmentHasTrim(effectiveSegment)

  const plainResult = useMemo(
    () =>
      buildPlainDownspoutGeometry({
        node,
        // i18n-ignore: geometry detail level, not display copy
        detail: 'high',
        depsVersion: trimKey,
        deps: {
          routing: (routing ?? null) as unknown as JsonValue | null,
          ...(hasTrim && effectiveSegment && effectiveGutter && outlet
            ? {
                segment: effectiveSegment as unknown as JsonValue,
                gutter: effectiveGutter as unknown as JsonValue,
                outlet: { x: outlet.x, y: outlet.y, z: outlet.z },
              }
            : {}),
        },
      }),
    [node, routing, trimKey, hasTrim, effectiveSegment, effectiveGutter, outlet],
  )

  const geometry = usePlainPartBuffer(plainResult.parts[0])
  const { slots, material: finish, materialPreset } = node
  const materialSlots = useMemo(
    () => downspoutMaterialSlots({ slots, material: finish, materialPreset }),
    [slots, finish, materialPreset],
  )
  const [material] = usePlainSlotMaterials(materialSlots, {
    materials: sceneMaterials,
    shading,
    textures,
    colorPreset,
    sceneTheme,
  })

  useNotifyBatchOnChange(
    storeNode.id,
    Boolean(effectiveGutter && effectiveSegment && pose && geometry),
    [
      geometry,
      material,
      node.visible,
      pose?.position[0],
      pose?.position[1],
      pose?.position[2],
      pose?.rotationY,
      effectiveSegment?.position?.[0],
      effectiveSegment?.position?.[1],
      effectiveSegment?.position?.[2],
      effectiveSegment?.rotation,
    ],
  )

  if (!effectiveGutter || !effectiveSegment || !pose) return null

  const segPos = effectiveSegment.position ?? [0, 0, 0]
  const segRotY = effectiveSegment.rotation ?? 0

  return (
    <group position={segPos} rotation-y={segRotY}>
      <group position={pose.position} ref={ref} rotation-y={pose.rotationY} visible={node.visible}>
        {geometry && material && (
          <mesh
            castShadow
            geometry={geometry}
            material={material}
            name="downspout-surface"
            receiveShadow
            {...handlers}
          />
        )}
      </group>
    </group>
  )
}

export default DownspoutRenderer
