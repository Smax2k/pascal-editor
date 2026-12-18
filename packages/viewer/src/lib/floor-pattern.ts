import { materialColor, mix, smoothstep, uv } from 'three/tsl'
import type { NodeMaterial } from 'three/webgpu'

// Floor plate UVs are in building metres, continuous across partition cuts
// and thresholds. Stagger the end joints, then soften sub-pixel courses.
export function setFloorPattern(material: NodeMaterial, boards: boolean) {
  const u = uv().x.div(boards ? 1.65 : 0.6)
  const v = uv().y.div(boards ? 0.185 : 0.6)
  const row = v.floor()
  const x = boards ? u.add(row.mul(0.381966)) : u
  const dx = u.fwidth().max(boards ? 0.0015 : 0.005)
  const dy = v.fwidth().max(boards ? 0.013 : 0.005)
  const end = x.add(0.5).fract().sub(0.5).abs()
  const side = v.add(0.5).fract().sub(0.5).abs()
  const joint = smoothstep(0, dx, end)
    .min(smoothstep(0, dy, side))
    .oneMinus()
  const cell = row.mul(71.37).add(x.floor().mul(15.91)).sin().mul(153.1).fract().sub(0.5)
  const tone = cell.mul(boards ? 0.22 : 0.054).add(1)
  const gain = tone.sub(joint.mul(boards ? 0.2 : 0.29))
  const fade = smoothstep(0.14, 0.52, dx.max(dy))
  material.colorNode = materialColor.rgb.mul(mix(gain, 1, fade))
}
