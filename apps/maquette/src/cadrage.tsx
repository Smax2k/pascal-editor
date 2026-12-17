import { OrbitControls } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import { Vector3 } from 'three'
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
function poseDe(vue: Vue, e: Emprise) {
  const cx = (e.min[0] + e.max[0]) / 2
  const cz = (e.min[1] + e.max[1]) / 2
  const taille = Math.max(e.max[0] - e.min[0], e.max[1] - e.min[1], e.hauteur)
  const d = taille * 1.45
  const cible = new Vector3(cx, e.hauteur * 0.35, cz)
  const h = e.hauteur * 0.45
  const position = {
    perspective: new Vector3(cx - d * 0.62, taille * 0.75, cz + d * 0.78),
    dessus: new Vector3(cx, d * 1.35, cz + 0.01),
    sud: new Vector3(cx, h, cz + d),
    nord: new Vector3(cx, h, cz - d),
    est: new Vector3(cx + d, h, cz),
    ouest: new Vector3(cx - d, h, cz),
  }[vue]
  return { position, cible }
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
  const { camera, invalidate } = useThree()
  const animation = useRef<{
    depart: Vector3
    arrivee: Vector3
    cibleDepart: Vector3
    cibleArrivee: Vector3
    t: number
  } | null>(null)

  // `tour` relance le cadrage même si la vue demandée n'a pas changé.
  useEffect(() => {
    const { position, cible } = poseDe(vue, emprise)
    const c = controles.current
    animation.current = {
      depart: camera.position.clone(),
      arrivee: position,
      cibleDepart: c ? c.target.clone() : cible.clone(),
      cibleArrivee: cible,
      t: tour === 0 ? 1 : 0,
    }
    invalidate()
  }, [vue, tour, emprise, camera, invalidate])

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
