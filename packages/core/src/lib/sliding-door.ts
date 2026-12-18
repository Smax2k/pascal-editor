import type { DoorNode } from '../schema/nodes/door'
import { DEFAULT_WALL_THICKNESS } from '../systems/wall/wall-footprint'
import { openingHostFacing } from './opening-casing'

type Slider = Pick<
  DoorNode,
  | 'leafCount'
  | 'slidingStyle'
  | 'slideDirection'
  | 'slidingTracks'
  | 'rotation'
  | 'frameDepth'
  | 'width'
  | 'frameThickness'
>

export const DOOR_LEAF_GAP = 0.006

/** Door-local metres. Plan, live view, exported animation and walker use the same panels. */
export function slidingPanels(
  node: Slider,
  frameDepth = node.frameDepth ?? DEFAULT_WALL_THICKNESS,
) {
  const count = Math.max(2, Math.min(4, node.leafCount ?? 2))
  const sign = node.slideDirection === 'right' ? 1 : -1
  const width = Math.max(0.001, node.width - 2 * node.frameThickness)
  if (node.slidingTracks) {
    const tracks = Math.min(node.slidingTracks, count)
    const spacing = Math.min(0.043, Math.max(frameDepth - 0.016, frameDepth * 0.6) / tracks)
    const overlap = Math.min(0.032, width / (2 * count))
    const pitch = (width - overlap) / count
    const reverse = openingHostFacing(node) === -1
    return Array.from({ length: count }, (_, index) => {
      // Start on the interior track at the wall's start, even for a reversed host.
      const track = (reverse ? count - 1 - index : index) % tracks
      const z = spacing * (track - (tracks - 1) / 2) + Math.min(0.002, frameDepth * 0.02)
      // A repeated track leaves its end panel parked. With four leaves on
      // two tracks the two centre leaves each slide over their own end.
      let target = index
      if (count === 4 && tracks === 2) target = index < 2 ? 0 : 3
      else if (sign < 0 && index < tracks) target = 0
      else if (sign > 0 && index >= count - tracks) target = count - 1
      return {
        index,
        x: (index - (count - 1) / 2) * pitch,
        z,
        width: pitch + overlap,
        depth: spacing * 0.92,
        travel: (target - index) * pitch,
      }
    })
  }
  // Saved patio and closet doors have a different overlap and track offset.
  const pitch = width / count
  return Array.from({ length: count }, (_, index) => {
    const front =
      node.slidingStyle === 'bypass'
        ? index % 2 === (count === 3 || sign < 0 ? 1 : 0)
        : count === 4
          ? index === 1 || index === 2
          : count === 3
            ? index === 1
            : index === (sign < 0 ? 1 : 0)
    const travel = front
      ? (count === 4 && node.slidingStyle !== 'bypass' ? (index === 1 ? -1 : 1) : sign) *
        (count === 2 ? width * 0.44 : pitch)
      : 0
    return {
      index,
      x: count === 2 ? (index === 0 ? -1 : 1) * width * 0.23 : -width / 2 + pitch * (index + 0.5),
      z: front ? 0.036 : -0.026,
      width: Math.max(0.001, (count === 2 ? width * 0.54 : pitch + 0.02) - DOOR_LEAF_GAP),
      depth: 0.04,
      travel,
    }
  })
}
