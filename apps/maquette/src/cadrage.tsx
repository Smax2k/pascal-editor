import { sceneRegistry, useScene } from '@pascal-app/core'
import { getLevelPresentationY, useViewer } from '@pascal-app/viewer'
import { OrbitControls } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useLayoutEffect, useRef } from 'react'
import { MOUSE, TOUCH, Vector3 } from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import type { Emprise } from './chargement'
import { poseDe, type Vue, zonesLibres } from './pose'

export type { Vue } from './pose'

export const VUES: { id: Vue; nom: string }[] = [
  { id: 'perspective', nom: '3/4' },
  { id: 'dessus', nom: 'Dessus' },
  { id: 'sud', nom: 'Sud' },
  { id: 'nord', nom: 'Nord' },
  { id: 'est', nom: 'Est' },
  { id: 'ouest', nom: 'Ouest' },
]

function espace(width: number, height: number) {
  const cadre = (s: string) => document.querySelector(s)?.getBoundingClientRect()
  const haut = Math.max(cadre('.entete')?.bottom ?? 0, cadre('.cartouche-sol')?.bottom ?? 0)
  const bas = Math.min(cadre('.vues')?.top ?? height, cadre('.aide')?.top ?? height)
  const cotes = cadre('.cotes-facade')
  const utile = cotes ? Math.max(100, width - cotes.width - 16) : width
  return zonesLibres({ width: utile, height }, haut, bas, cadre('.niveaux'))
}

// ?camera=x,y,z,cx,cy,cz impose la première pose (captures de contrôle).
function poseImposee() {
  const v = new URLSearchParams(location.search).get('camera')?.split(',').map(Number)
  if (v?.length !== 6 || v.some((n) => !Number.isFinite(n))) return null
  return { position: new Vector3(v[0], v[1], v[2]), cible: new Vector3(v[3], v[4], v[5]) }
}

export function Cadrage({
  emprise,
  vue,
  tour,
  actif,
  interieur,
  panneauOuvert,
  onCadre,
}: {
  emprise: Emprise
  vue: Vue
  tour: number
  actif: boolean
  interieur: boolean
  panneauOuvert: boolean
  onCadre: (tour: number) => void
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
  // biome-ignore lint/correctness/useExhaustiveDependencies: le panneau change les rectangles mesurés dans espace().
  useLayoutEffect(() => {
    if (
      !actif ||
      size.width <= 0 ||
      size.height <= 0 ||
      (vue === 'perspective') !== 'isPerspectiveCamera' in camera
    )
      return
    // Une rotation de l'écran peut imposer une nouvelle pose sans clic.
    onCadre(-1)
    const imposee = tour === 0 ? poseImposee() : null
    const pose = poseDe(
      vue,
      emprise,
      'fov' in camera ? camera.fov : 50,
      size,
      espace(size.width, size.height),
      interieur,
    )
    if ('isOrthographicCamera' in camera && camera.isOrthographicCamera) {
      camera.zoom = size.height / (2 * pose.demiHauteur)
      camera.updateProjectionMatrix()
    }
    if (!imposee)
      camera.setViewOffset(size.width, size.height, pose.x, pose.y, size.width, size.height)
    const { position, cible } = imposee ?? pose
    const c = controles.current
    animation.current = {
      depart: camera.position.clone(),
      arrivee: position,
      cibleDepart: c ? c.target.clone() : cible.clone(),
      cibleArrivee: cible,
      t:
        tour === 0 ||
        vue !== 'perspective' ||
        matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 1
          : 0,
    }
    invalidate()
    return () => {
      animation.current = null
      camera.clearViewOffset()
    }
  }, [
    vue,
    tour,
    actif,
    emprise,
    interieur,
    camera,
    invalidate,
    size.width,
    size.height,
    panneauOuvert,
    onCadre,
  ])

  useFrame((_, delta) => {
    const a = animation.current
    const c = controles.current
    if (!a || !c || !actif) return
    a.t = Math.min(1, a.t + delta / 0.7)
    const k = 1 - (1 - a.t) ** 3
    camera.position.lerpVectors(a.depart, a.arrivee, k)
    c.target.lerpVectors(a.cibleDepart, a.cibleArrivee, k)
    c.update()
    if (a.t >= 1) {
      // En vue éclatée, le déplacement des niveaux peut finir après celui
      // de la caméra. La vue est prête quand les deux ont atteint leur but.
      const { nodes } = useScene.getState()
      const { levelMode } = useViewer.getState()
      for (const id of sceneRegistry.byType.level ?? []) {
        const obj = sceneRegistry.nodes.get(id)
        if (obj && Math.abs(obj.position.y - getLevelPresentationY(id, nodes, levelMode)) > 0.001) {
          invalidate()
          return
        }
      }
      animation.current = null
      onCadre(tour)
    }
    invalidate()
  })

  return (
    <OrbitControls
      ref={controles as never}
      enabled={actif}
      enableDamping
      enableRotate={vue === 'perspective'}
      mouseButtons={{
        LEFT: vue === 'perspective' ? MOUSE.ROTATE : MOUSE.PAN,
        MIDDLE: MOUSE.DOLLY,
        RIGHT: MOUSE.PAN,
      }}
      touches={{ ONE: vue === 'perspective' ? TOUCH.ROTATE : TOUCH.PAN, TWO: TOUCH.DOLLY_PAN }}
      makeDefault
      maxPolarAngle={Math.PI * 0.5}
      minDistance={1.5}
      maxDistance={Math.max(
        120,
        10 * Math.hypot(emprise.max[0] - emprise.min[0], emprise.max[1] - emprise.min[1]),
      )}
    />
  )
}
