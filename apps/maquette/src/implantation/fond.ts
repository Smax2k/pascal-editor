import { FLAT_GROUND_Y, heightAtSample, type TerrainField } from '@pascal-app/core'
import { BufferAttribute, BufferGeometry } from 'three'
import type { Point } from './donnees'

// Inverse des deux axes de l'image dans le site. L'origine texture est en bas.
export function projection(coins: Point[]) {
  const [[x, z], b, , d] = coins
  const ux = b[0] - x,
    uz = b[1] - z,
    vx = d[0] - x,
    vz = d[1] - z
  const det = ux * vz - uz * vx
  return (X: number, Z: number): Point => [
    ((X - x) * vz - (Z - z) * vx) / det,
    1 - ((Z - z) * ux - (X - x) * uz) / det,
  ]
}

// Prolonger d'une rangée sur les bords pour ne pas couper la rue. Au-delà
// du relevé, ce prolongement horizontal n'est pas une altitude mesurée.
export function nappe(coins: Point[], champ: TerrainField | null) {
  const uv = projection(coins)
  const axe = (i: 0 | 1, n: number) => {
    const valeurs = coins.map((p) => p[i])
    const debut = Math.min(...valeurs)
    const fin = Math.max(...valeurs)
    if (!champ) return [debut, fin]
    const lignes = Array.from({ length: n }, (_, j) => champ.origin[i] + j * champ.spacing)
    if (debut < lignes[0]) lignes.unshift(debut)
    if (fin > lignes[lignes.length - 1]) lignes.push(fin)
    return lignes
  }
  const xs = axe(0, champ?.cols ?? 0)
  const zs = axe(1, champ?.rows ?? 0)
  const positions = new Float32Array(xs.length * zs.length * 3)
  const uvs = new Float32Array(xs.length * zs.length * 2)
  const indices = new Uint32Array((xs.length - 1) * (zs.length - 1) * 6)
  let k = 0
  for (let j = 0; j < zs.length; j++) {
    for (let i = 0; i < xs.length; i++) {
      const x = xs[i],
        z = zs[j]
      const a = i + xs.length * j
      const y = champ
        ? heightAtSample(
            champ,
            Math.min(
              champ.cols - 1,
              Math.max(0, Math.round((x - champ.origin[0]) / champ.spacing)),
            ),
            Math.min(
              champ.rows - 1,
              Math.max(0, Math.round((z - champ.origin[1]) / champ.spacing)),
            ),
          )
        : FLAT_GROUND_Y
      positions.set([x, y, z], a * 3)
      uvs.set(uv(x, z), a * 2)
      if (i + 1 < xs.length && j + 1 < zs.length) {
        const d = a + xs.length
        indices.set([a, d, a + 1, a + 1, d, d + 1], k)
        k += 6
      }
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(positions, 3))
  g.setAttribute('uv', new BufferAttribute(uvs, 2))
  g.setIndex(new BufferAttribute(indices, 1))
  return g
}
