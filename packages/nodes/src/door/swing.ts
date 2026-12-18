import type { DoorNode } from '@pascal-app/core'

type SwingDoor = Pick<DoorNode, 'doorType' | 'hingesSide' | 'handleSide' | 'swingDirection'> &
  Partial<Pick<DoorNode, 'openingKind' | 'source'>>

const flip = (side: 'left' | 'right') => (side === 'left' ? 'right' : 'left')

/** Whether a door swings on hinges (the panel's Swing section), so its swing can be swapped. */
export function canSwapDoorSwing(door: SwingDoor): boolean {
  return (
    !door.source &&
    door.openingKind !== 'opening' &&
    (door.doorType === 'hinged' || door.doorType === 'double' || door.doorType === 'french')
  )
}

/** Whether a door has one hinge side to swap: a single hinged leaf. */
export function canSwapDoorHinge(door: SwingDoor): boolean {
  return canSwapDoorSwing(door) && door.doorType === 'hinged'
}

/** The leaf hung from `side`'s jamb, with its handle on the free edge opposite the hinges. */
export function hingesSidePatch(side: 'left' | 'right'): Partial<DoorNode> {
  return { hingesSide: side, handleSide: flip(side) }
}

/** The leaf hung from the other jamb: hinges and handle trade sides, so the handle stays on the free edge. */
export function swapDoorHingePatch(door: SwingDoor): Partial<DoorNode> {
  return { hingesSide: flip(door.hingesSide), handleSide: flip(door.handleSide) }
}

/** The leaf swinging into the other side of the wall. */
export function swapDoorSwingPatch(door: SwingDoor): Partial<DoorNode> {
  return { swingDirection: door.swingDirection === 'inward' ? 'outward' : 'inward' }
}

export { placementSwing } from '@pascal-app/core'
