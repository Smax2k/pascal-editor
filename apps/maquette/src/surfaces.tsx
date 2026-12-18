import { useFrame } from '@react-three/fiber'
import { type RefObject, useMemo } from 'react'
import { Vector3 } from 'three'
import { demiTailleEtiquette, type Piece, tientDans } from './pieces'

type Props = { conteneur: RefObject<HTMLDivElement | null>; pieces: Piece[] }
const format = new Intl.NumberFormat('fr-FR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

export function Surfaces({ conteneur, pieces }: Props) {
  return (
    <div className="surfaces" ref={conteneur}>
      {pieces.map((p) => (
        <div className="piece" key={p.id}>
          <strong>{p.nom}</strong>
          <span>{format.format(p.surface)} m²</span>
        </div>
      ))}
    </div>
  )
}

// En vue de dessus, la caméra est orthographique et le nord reste en haut.
// En dézoomant, masquer les textes qui franchiraient un mur.
export function PositionSurfaces({ conteneur, pieces }: Props) {
  const v = useMemo(() => new Vector3(), [])
  useFrame(({ camera, size: { width, height } }) => {
    const root = conteneur.current
    if (!root || !('isOrthographicCamera' in camera)) return
    const echelle = camera.zoom
    const obstacles: Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>[] = Array.from(
      document.querySelectorAll('.entete, .panneau'),
      (element) => element.getBoundingClientRect(),
    )
    camera.updateMatrixWorld()
    pieces.forEach((piece, i) => {
      const el = root.children[i] as HTMLElement | undefined
      if (!el) return
      const w = demiTailleEtiquette(el.offsetWidth),
        h = demiTailleEtiquette(el.offsetHeight)
      for (const forme of [piece.libre, piece.net]) {
        for (const p of piece.reperes) {
          if (!tientDans(forme, p, w / echelle, h / echelle)) continue
          v.set(p[0], piece.sol, p[1]).project(camera)
          const x = Math.round(((1 + v.x) * width) / 2)
          const y = Math.round(((1 - v.y) * height) / 2)
          if (
            x < w ||
            x + w > width ||
            y < h ||
            y + h > height ||
            obstacles.some(
              (r) => x - w < r.right && x + w > r.left && y - h < r.bottom && y + h > r.top,
            )
          )
            continue
          el.style.visibility = 'visible'
          el.style.transform = `translate(${x}px,${y}px) translate(-50%, -50%)`
          obstacles.push({ left: x - w, right: x + w, top: y - h, bottom: y + h })
          return
        }
      }
      el.style.visibility = 'hidden'
    })
  })
  return null
}
