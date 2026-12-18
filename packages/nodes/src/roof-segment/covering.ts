import type { Material } from 'three'
import { float, materialColor, mix, normalLocal, positionLocal, smoothstep } from 'three/tsl'
import type { NodeMaterial } from 'three/webgpu'

// Keep the scene paint and lighting. The courses are laid out in metres on
// the sloping deck so changing pitch, scale or orientation never stretches
// a tile. Only the segment owns this clone; cached paints stay untouched.
export function courseMaterial(source: Material, covering: unknown) {
  if (covering !== 'slate' && covering !== 'tile' && covering !== 'standing-seam') return null
  if (
    !('isNodeMaterial' in source) ||
    ('map' in source && source.map) ||
    ('colorNode' in source && source.colorNode)
  )
    return null
  const material = source.clone() as NodeMaterial
  const metal = covering === 'standing-seam'
  const tile = covering === 'tile'
  const x = positionLocal.x.div(metal ? 0.5 : tile ? 0.25 : 0.22)
  const slope = normalLocal.y.abs().max(0.01)
  const y = positionLocal.z
    .abs()
    .div(slope)
    .div(tile ? 0.33 : 0.15)
  const row = metal ? float(0) : y.floor()
  const column = covering === 'slate' ? x.add(row.mul(0.5).fract()) : x
  const dx = x.fwidth().max(0.013)
  const dy = y.fwidth().max(0.018)
  const along = column.add(0.5).fract().sub(0.5).abs()
  const across = y.add(0.5).fract().sub(0.5).abs()
  const joint = smoothstep(0, dx.mul(0.86), along).oneMinus()
  const overlap = smoothstep(0, dy.mul(1.05), across).oneMinus()
  const tone = column.floor().mul(17.347).add(row.mul(75.31)).sin().mul(146.17).fract()
  const detail = metal
    ? joint.mul(0.5).add(0.98)
    : tone.mul(0.21).add(0.94).sub(joint.mul(0.29)).sub(overlap.mul(0.45)).add(y.fract().mul(0.08))
  const footprint = metal ? dx : dx.max(dy)
  const gain = mix(detail, float(1), smoothstep(0.2, 0.62, footprint))
  material.colorNode = materialColor.rgb.mul(gain)
  return material
}
