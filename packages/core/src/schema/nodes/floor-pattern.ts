import { z } from 'zod'

/** Indicative joints on a room's paint, with no change to the walking surface. */
export const FloorPattern = z.enum(['boards', 'tiles'])
