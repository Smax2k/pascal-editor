import { Vector3 } from 'three'
import type { Emprise } from './chargement'

export type Vue =
  | 'perspective'
  | 'dessus'
  | 'nord'
  | 'sud'
  | 'est'
  | 'ouest'
  | 'parcelle'
  | 'implantation'
type Zone = { left: number; top: number; right: number; bottom: number }
type Ecran = { width: number; height: number }

// L'en-tête et la barre d'outils occupent le haut et le bas. À côté du
// panneau des niveaux ou en dessous : choisir le plus grand cadrage possible.
export function zonesLibres({ width, height }: Ecran, haut: number, bas: number, panneau?: Zone) {
  const marge = Math.max(12, Math.min(42, Math.min(width, height) * 0.045))
  const zone = { left: marge, right: width - marge, top: haut + marge, bottom: bas - marge }
  const possibles = panneau
    ? [
        { ...zone, left: Math.max(zone.left, panneau.right + marge) },
        { ...zone, top: Math.max(zone.top, panneau.bottom + marge) },
      ]
    : [zone]
  const libres = possibles.filter((z) => z.right - z.left > 80 && z.bottom - z.top > 80)
  return libres.length ? libres : [zone]
}

// Plan Pascal : x vers l'est, z vers le sud, y vers le haut. Les huit coins
// sont projetés dans le repère de la caméra avant de résoudre le recul.
export function poseDe(
  vue: Vue,
  e: Emprise,
  fov: number,
  ecran: Ecran,
  zones: Zone[],
  interieur = false,
) {
  const cx = (e.min[0] + e.max[0]) / 2
  const cz = (e.min[1] + e.max[1]) / 2
  const cible = new Vector3(cx, (e.bas + e.haut) / 2, cz)
  const direction = {
    perspective: interieur ? new Vector3(-0.43, 0.92, 0.54) : new Vector3(-0.55, 0.43, 0.73),
    dessus: new Vector3(0, 1, 0.0001),
    parcelle: new Vector3(0, 1, 0.0001),
    implantation: new Vector3(0, 1, 0.0001),
    sud: new Vector3(0, 0, 1),
    nord: new Vector3(0, 0, -1),
    est: new Vector3(1, 0, 0),
    ouest: new Vector3(-1, 0, 0),
  }[vue].normalize()
  const droite = new Vector3().crossVectors(new Vector3(0, 1, 0), direction).normalize()
  const haut = new Vector3().crossVectors(direction, droite)
  const focale = ecran.height / (2 * Math.tan((fov * Math.PI) / 360))
  const coins: { x: number; y: number; z: number }[] = []
  for (const x of [e.min[0], e.max[0]])
    for (const z of [e.min[1], e.max[1]]) {
      for (const y of [e.bas, e.haut]) {
        const p = new Vector3(x, y, z).sub(cible)
        coins.push({ x: p.dot(droite), y: p.dot(haut), z: p.dot(direction) })
      }
    }
  const poses = zones.map((zone) => {
    const w = Math.max(1, zone.right - zone.left),
      h = Math.max(1, zone.bottom - zone.top)
    const part = vue === 'parcelle' || vue === 'implantation' ? 0.92 : 0.96
    let d = 2,
      demiHauteur = 0.01
    for (const p of coins) {
      const k = Math.max(Math.abs(p.x) / w, Math.abs(p.y) / h) / part
      demiHauteur = Math.max(demiHauteur, k * ecran.height)
      d = Math.max(d, p.z + Math.max(1, 2 * focale * k))
    }
    // Décaler le centre optique laisse les verticales et l'orientation
    // intactes, même sur une tablette avec un panneau latéral ouvert.
    const decaler = (taille: number, a: number, b: number, rayon: number) =>
      taille / 2 - Math.min(b - rayon, Math.max(a + rayon, taille / 2))
    const rayon = (axe: 'x' | 'y') =>
      Math.max(
        ...coins.map(
          (p) =>
            Math.abs(p[axe]) *
            (vue === 'perspective' ? focale / (d - p.z) : ecran.height / (2 * demiHauteur)),
        ),
      )
    const x = decaler(ecran.width, zone.left, zone.right, rayon('x'))
    const y = decaler(ecran.height, zone.top, zone.bottom, rayon('y'))
    return {
      position: cible.clone().addScaledVector(direction, d),
      cible,
      demiHauteur,
      x,
      y,
      recul: vue === 'perspective' ? d : demiHauteur,
    }
  })
  return poses.reduce((a, b) => (a.recul < b.recul ? a : b))
}
