import {
  Matrix4,
  type OrthographicCamera,
  type PerspectiveCamera,
  Vector3,
  type Vector3Tuple,
} from 'three'
import type { Jardin } from '../implantation/donnees'

export type VueStudio = {
  version: 1
  position: Vector3Tuple
  cible: Vector3Tuple
  soleil?: Vector3Tuple
  mode: 'complet' | 'contexte' | 'batiment' | 'projet'
  ambiance: 'neutre' | 'chaude' | 'douce'
  arbres: 'opaques' | 'attenues'
  niveau?: number
  coupeM?: number
} & (
  | { projection: 'perspective'; fovDeg: number }
  | { projection: 'orthographique'; largeurM: number }
)

const entre = (n: number, min: number, max: number) => Number.isFinite(n) && n >= min && n <= max
const point = (p: Vector3Tuple) =>
  Array.isArray(p) && p.length === 3 && p.every((v) => entre(v, -10000, 10000))

export function demandeStudio(url: URL) {
  if (url.hostname !== '127.0.0.1' || url.searchParams.get('studio') !== '1') return false
  if (url.pathname !== '/maquette/aps' || url.searchParams.size !== 1)
    throw Error('Route de capture locale invalide.')
  return true
}

export function lireVue(valeur: unknown): VueStudio {
  const v = valeur as VueStudio
  if (
    v?.version !== 1 ||
    !point(v.position) ||
    !point(v.cible) ||
    !entre(new Vector3(...v.position).distanceTo(new Vector3(...v.cible)), 0.05, 5000) ||
    !['complet', 'contexte', 'batiment', 'projet'].includes(v.mode) ||
    !['neutre', 'chaude', 'douce'].includes(v.ambiance) ||
    !['opaques', 'attenues'].includes(v.arbres) ||
    (v.soleil !== undefined &&
      (!point(v.soleil) || Math.abs(Math.hypot(...v.soleil) - 1) > 1e-4)) ||
    (v.niveau !== undefined && !Number.isSafeInteger(v.niveau)) ||
    (v.coupeM !== undefined && (v.niveau === undefined || !entre(v.coupeM, 0.01, 20))) ||
    (v.mode === 'contexte' && v.niveau !== undefined) ||
    (v.projection === 'perspective'
      ? !entre(v.fovDeg, 1, 160) || 'largeurM' in v
      : v.projection !== 'orthographique' || !entre(v.largeurM, 0.1, 5000) || 'fovDeg' in v) ||
    Object.keys(v).some(
      (k) =>
        ![
          'version',
          'position',
          'cible',
          'soleil',
          'mode',
          'ambiance',
          'arbres',
          'niveau',
          'coupeM',
          'projection',
          'largeurM',
          'fovDeg',
        ].includes(k),
    )
  )
    throw Error('Paramètres de capture invalides.')
  return v
}

export const transparent = (v: VueStudio) => v.mode === 'batiment' || v.mode === 'projet'

export function jardinStudio(jardin: Jardin | null, v: VueStudio) {
  if (jardin?.fonds.length) throw Error('Fond privé interdit en capture.')
  if (v.mode === 'batiment' || v.niveau !== undefined) return null
  if (!jardin) return null
  const avant = v.mode === 'contexte'
  if (avant !== (jardin.etat === 'avant')) throw Error('État du jardin incompatible avec la vue.')
  const objets = jardin.objets.filter((o) => {
    if (v.mode === 'projet') return o.etat === 'cree' && o.couche !== 'voisins'
    if (avant) return o.etat === 'conserve' || o.etat === 'depose'
    return o.etat !== 'depose'
  })
  return { ...jardin, objets }
}

type Camera = PerspectiveCamera | OrthographicCamera
export function cadrer(camera: Camera, v: VueStudio, largeur: number, hauteur: number) {
  if (![largeur, hauteur].every((n) => entre(n, 64, 8192)))
    throw Error('Format de capture invalide.')
  if (v.projection === 'perspective') {
    if (!('isPerspectiveCamera' in camera)) return false
    camera.aspect = largeur / hauteur
    camera.fov = v.fovDeg
    camera.zoom = 1
  } else {
    if (!('isOrthographicCamera' in camera)) return false
    camera.left = -largeur / 2
    camera.right = largeur / 2
    camera.top = hauteur / 2
    camera.bottom = -hauteur / 2
    camera.zoom = largeur / v.largeurM
  }
  camera.clearViewOffset()
  camera.position.set(...v.position)
  const cible = new Vector3(...v.cible)
  const distance = camera.position.distanceTo(cible)
  camera.near = Math.min(1, Math.max(0.005, distance / 1000))
  camera.far = Math.max(1000, distance + 500)
  const vertical = cible.x === camera.position.x && cible.z === camera.position.z
  if (vertical) camera.up.set(0, 0, -1)
  else camera.up.set(0, 1, 0)
  camera.lookAt(cible)
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
  return true
}

export function preuveCamera(camera: Camera, v: VueStudio, largeur: number, hauteur: number) {
  const position = camera.getWorldPosition(new Vector3())
  const direction = camera.getWorldDirection(new Vector3())
  const cible = position
    .clone()
    .addScaledVector(direction, position.distanceTo(new Vector3(...v.cible)))
  return {
    ...v,
    ...('isPerspectiveCamera' in camera
      ? { projection: 'perspective', fovDeg: camera.getEffectiveFOV() }
      : { projection: 'orthographique', largeurM: (camera.right - camera.left) / camera.zoom }),
    position: position.toArray(),
    cible: cible.toArray(),
    largeur,
    hauteur,
    near: camera.near,
    far: camera.far,
    vueProjection: new Matrix4()
      .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      .toArray(),
    transparent: transparent(v),
  }
}
