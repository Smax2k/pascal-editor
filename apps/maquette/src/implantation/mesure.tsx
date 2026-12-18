import { useFrame, useThree } from '@react-three/fiber'
import { type RefObject, useEffect, useMemo } from 'react'
import { type Camera, Plane, Raycaster, Vector2, Vector3 } from 'three'
import type { Point } from './donnees'

export function pointSite(camera: Camera, x: number, y: number) {
  const rayon = new Raycaster()
  rayon.setFromCamera(new Vector2(x, y), camera)
  const p = rayon.ray.intersectPlane(new Plane(new Vector3(0, 1, 0), 0), new Vector3())
  return p && ([p.x, p.z] as Point)
}

export function longueur([a, b]: Point[]) {
  return Math.hypot(a[0] - b[0], a[1] - b[1])
}

type Props = { ligne: RefObject<HTMLDivElement | null>; points: Point[] }
export function OutilMesure({ ligne, points, poser }: Props & { poser: (p: Point[]) => void }) {
  const { gl, camera, invalidate } = useThree()
  useEffect(() => {
    const canvas = gl.domElement
    let origine: PointerEvent | null = null
    const debut = (ev: PointerEvent) => {
      origine = ev.isPrimary && ev.button === 0 ? ev : null
    }
    const annuler = () => {
      origine = null
    }
    const fin = (ev: PointerEvent) => {
      if (!origine || origine.pointerId !== ev.pointerId) return
      const depart = origine
      annuler()
      if (Math.hypot(ev.clientX - depart.clientX, ev.clientY - depart.clientY) > 5) return
      const r = canvas.getBoundingClientRect()
      const p = pointSite(
        camera,
        (2 * (ev.clientX - r.left)) / r.width - 1,
        1 - (2 * (ev.clientY - r.top)) / r.height,
      )
      if (p) poser(points.length === 1 ? [points[0], p] : [p])
    }
    canvas.addEventListener('pointerdown', debut)
    canvas.addEventListener('pointerup', fin)
    canvas.addEventListener('pointercancel', annuler)
    invalidate()
    return () => {
      canvas.removeEventListener('pointerdown', debut)
      canvas.removeEventListener('pointerup', fin)
      canvas.removeEventListener('pointercancel', annuler)
    }
  }, [camera, gl, points, poser, invalidate])
  const v = useMemo(() => new Vector3(), [])
  useFrame(({ size }) => {
    const el = ligne.current
    if (!points.length || !el) return
    camera.updateMatrixWorld()
    const positions = points.map(([X, Z]) => {
      v.set(X, 0, Z).project(camera)
      return [((v.x + 1) * size.width) / 2, ((1 - v.y) * size.height) / 2]
    })
    const [x, y] = positions[0]
    const [u, w] = positions[1] ?? positions[0]
    el.style.transform = `translate(${x}px, ${y}px) rotate(${Math.atan2(w - y, u - x)}rad)`
    el.style.width = `${Math.hypot(u - x, w - y)}px`
  })
  return null
}

export function LectureMesure({ ligne, points, fermer }: Props & { fermer: () => void }) {
  return (
    <>
      {points.length > 0 && <div ref={ligne} className="mesure-trait" />}
      <div className="aide mesure">
        <output>
          {points.length === 2
            ? `Distance horizontale : ${longueur(points).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m`
            : points.length === 1
              ? 'Placer le second point'
              : 'Placer le premier point'}
        </output>
        <button className="bouton" type="button" onClick={fermer}>
          Terminer
        </button>
      </div>
    </>
  )
}
