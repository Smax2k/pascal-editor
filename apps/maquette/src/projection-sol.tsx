import { useFrame } from '@react-three/fiber'
import { type RefObject, useMemo } from 'react'
import { Vector3 } from 'three'

// La vue de façade est une élévation : la terre s'arrête au droit des
// murs. Le relief en avant de la maison ne doit pas masquer les baies.
export function ProjectionSol({
  ligne,
  trace,
  remplir = true,
}: {
  ligne: Float32Array
  trace: RefObject<SVGPathElement | null>
  remplir?: boolean
}) {
  const p = useMemo(() => new Vector3(), [])
  useFrame(({ camera, size: { width, height } }) => {
    const chemin = trace.current
    if (!chemin || !('isOrthographicCamera' in camera)) return
    camera.updateMatrixWorld()
    let d = '',
      x = 0,
      gauche = -2,
      bas = height + 2
    for (let i = 0; i < ligne.length; i += 3) {
      p.fromArray(ligne, i).project(camera)
      x = ((1 + p.x) * width) / 2
      const y = ((1 - p.y) * height) / 2
      if (!i) {
        gauche = Math.min(-2, x)
        d = `M${gauche} ${y}`
      }
      d += `L${x.toFixed(2)} ${y.toFixed(2)}`
      bas = Math.max(bas, y + 2)
    }
    d += `H${Math.max(width + 2, x)}`
    if (remplir) d += `V${bas}H${gauche}Z`
    if (chemin.getAttribute('d') !== d) chemin.setAttribute('d', d)
  })
  return null
}
