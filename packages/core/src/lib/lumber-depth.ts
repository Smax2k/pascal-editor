import type { NominalLumber } from '../schema/build-up'

// Keep this table independent of the storey services: roof schemas also
// need it to place rainwater goods on the exact section of the fascia.
const inches = (value: number) => value * 0.0254

/** Actual depths of dressed lumber (2021 IRC R602.3 / ALSC PS 20). */
export const LUMBER_DEPTH: Record<NominalLumber, number> = {
  '2x4': inches(3.5),
  '2x6': inches(5.5),
  '2x8': inches(7.25),
  '2x10': inches(9.25),
  '2x12': inches(11.25),
}
