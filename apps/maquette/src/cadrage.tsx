import { OrbitControls } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import { type PerspectiveCamera, Vector3 } from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import type { Emprise } from './chargement'

export type Vue = 'perspective' | 'dessus' | 'nord' | 'sud' | 'est' | 'ouest'

export const VUES: { id: Vue; nom: string }[] = [
  { id: 'perspective', nom: '3/4' },
  { id: 'dessus', nom: 'Dessus' },
  { id: 'sud', nom: 'Sud' },
  { id: 'nord', nom: 'Nord' },
  { id: 'est', nom: 'Est' },
  { id: 'ouest', nom: 'Ouest' },
]

// Plan Pascal : x vers l'est, z vers le sud, y vers le haut.
// La distance tient compte du champ de vision et du format de l'écran : en
// portrait, c'est l'angle horizontal, étroit, qui borne le cadrage.
function poseDe(vue: Vue, e: Emprise, fov: number, aspect: number, marge = 1) {
  const cx = (e.min[0] + e.max[0]) / 2
  const cz = (e.min[1] + e.max[1]) / 2
  const lx = e.max[0] - e.min[0]
  const lz = e.max[1] - e.min[1]
  const rayon = 0.5 * Math.hypot(lx, lz, e.hauteur)
  const vertical = (fov * Math.PI) / 180
  const horizontal = 2 * Math.atan(Math.tan(vertical / 2) * aspect)
  const d = (rayon / Math.sin(Math.min(vertical, horizontal) / 2)) * 1.08 * marge
  const cible = new Vector3(cx, e.hauteur * 0.42, cz)
  const direction = {
    perspective: new Vector3(-0.55, 0.5, 0.68),
    dessus: new Vector3(0, 1, 0.0001),
    sud: new Vector3(0, 0.12, 1),
    nord: new Vector3(0, 0.12, -1),
    est: new Vector3(1, 0.12, 0),
    ouest: new Vector3(-1, 0.12, 0),
  }[vue].normalize()
  return { position: cible.clone().addScaledVector(direction, d), cible }
}

// ?camera=x,y,z,cx,cy,cz impose la première pose (captures de contrôle).
function poseImposee() {
  const v = new URLSearchParams(location.search).get('camera')?.split(',').map(Number)
  if (!v || v.length !== 6 || v.some((n) => !Number.isFinite(n))) return null
  return { position: new Vector3(v[0], v[1], v[2]), cible: new Vector3(v[3], v[4], v[5]) }
}

export function Cadrage({
  emprise,
  vue,
  tour,
  actif,
}: {
  emprise: Emprise
  vue: Vue
  tour: number
  actif: boolean
}) {
  const controles = useRef<OrbitControlsImpl>(null)
  const { camera, invalidate, size } = useThree()
  const animation = useRef<{
    depart: Vector3
    arrivee: Vector3
    cibleDepart: Vector3
    cibleArrivee: Vector3
    t: number
  } | null>(null)

  // `tour` relance le cadrage même si la vue demandée n'a pas changé.
  useEffect(() => {
    const p = camera as PerspectiveCamera
    const { position, cible } =
      (tour === 0 ? poseImposee() : null) ??
      poseDe(vue, emprise, p.fov ?? 50, size.width / size.height)
    const c = controles.current
    animation.current = {
      depart: camera.position.clone(),
      arrivee: position,
      cibleDepart: c ? c.target.clone() : cible.clone(),
      cibleArrivee: cible,
      t: tour === 0 ? 1 : 0,
    }
    invalidate()
  }, [vue, tour, emprise, camera, invalidate, size.width, size.height])

  useFrame((_, delta) => {
    const a = animation.current
    const c = controles.current
    if (!a || !c || !actif) return
    a.t = Math.min(1, a.t + delta / 0.7)
    const k = 1 - (1 - a.t) ** 3
    camera.position.lerpVectors(a.depart, a.arrivee, k)
    c.target.lerpVectors(a.cibleDepart, a.cibleArrivee, k)
    c.update()
    if (a.t >= 1) animation.current = null
    invalidate()
  })

  return (
    <OrbitControls
      ref={controles as never}
      enabled={actif}
      enableDamping
      makeDefault
      maxPolarAngle={Math.PI * 0.495}
      minDistance={1.5}
      maxDistance={120}
    />
  )
}
