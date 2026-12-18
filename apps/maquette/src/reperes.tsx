import { useFrame } from '@react-three/fiber'
import { type RefObject, useMemo } from 'react'
import { Vector3 } from 'three'
import { placerEtiquettes } from './etiquettes'
import { cote, type Sol, type Terrain } from './terrain'

type Conteneur = { conteneur: RefObject<HTMLDivElement | null> }

export function Reperes({ conteneur, terrain, sol }: Conteneur & { terrain: Terrain; sol: Sol }) {
  return (
    <div className="reperes" data-sol={sol} ref={conteneur}>
      {terrain.reperes.map((p) => {
        const h = p[sol]
        if (h == null || !Number.isFinite(h)) return null
        return (
          <div className="point" key={p.id} data-x={p.x} data-y={h} data-z={p.z}>
            <span>
              <b>{p.id}</b> {cote(h, terrain.zeroNGF)}
            </span>
          </div>
        )
      })}
    </div>
  )
}

// Repères du plan de masse : même numérotation et seules les mesures du
// relevé sont libellées. Mesurer les textes avant de déplacer les étiquettes :
// une cote relative et une altitude NGF ont des largeurs différentes.
export function PositionReperes({ conteneur }: Conteneur) {
  const v = useMemo(() => new Vector3(), [])
  useFrame(({ camera, size: { width, height } }) => {
    const root = conteneur.current
    if (!root) return
    const zones = Array.from(document.querySelectorAll('.entete, .panneau, .cartouche-sol'), (el) =>
      el.getBoundingClientRect(),
    )
    const points = []
    const caches = []
    camera.updateMatrixWorld()
    for (const point of root.children) {
      const { dataset } = point as HTMLDivElement
      v.set(Number(dataset.x), Number(dataset.y), Number(dataset.z)).project(camera)
      const x = Math.round(((1 + v.x) * width) / 2)
      const y = Math.round(((1 - v.y) * height) / 2)
      if (Math.abs(v.z) > 1 || x < 0 || y < 0 || x > width || y > height) {
        caches.push(point as HTMLElement)
        continue
      }
      const label = point.firstElementChild as HTMLElement
      points.push({
        point: point as HTMLElement,
        label,
        x,
        y,
        w: label.offsetWidth,
        h: label.offsetHeight,
      })
    }
    const poses = placerEtiquettes(points, width, height, zones)
    for (const point of caches) point.style.visibility = 'hidden'
    points.forEach(({ point, label, x, y }, i) => {
      point.style.visibility = 'visible'
      point.style.transform = `translate(${x}px,${y}px)`
      const pose = poses[i]
      label.style.visibility = pose ? 'inherit' : 'hidden'
      if (pose) label.style.transform = `translate(${pose.x}px,${pose.y}px)`
    })
  })
  return null
}
