import {
  type AnyNode,
  FLAT_GROUND_Y,
  levelLocalToWorldXZ,
  persistedTerrainFieldOf,
  type SiteNode,
} from '@pascal-app/core'
import { buildDrapedPolyline } from '@pascal-app/nodes/render'
import type { Emprise } from './chargement'
import type { Vue } from './pose'

type Point = [number, number]
export type Facade = 'sud' | 'nord' | 'ouest' | 'est'

export function estFacade(vue: Vue): vue is Facade {
  return vue === 'sud' || vue === 'nord' || vue === 'ouest' || vue === 'est'
}

// Dans chaque intervalle de projection, conserver le premier pan rencontré
// par le regard. Un retour en L ou le fond d'un U a sa propre cote de sol.
export function fronts(contours: Point[][], vue: Facade) {
  const axe = vue === 'sud' || vue === 'nord' ? 0 : 1
  const sens = vue === 'sud' || vue === 'ouest' ? 1 : -1
  const signe = vue === 'sud' || vue === 'est' ? 1 : -1
  const abscisse = (p: Point) => p[axe] * sens
  const bornes = [...new Set(contours.flat().map(abscisse))].sort((a, b) => a - b)
  const segments = contours.flatMap((points) =>
    points.map((a, i) => {
      const b = points[(i + 1) % points.length]
      const debut = abscisse(a),
        fin = abscisse(b)
      const point = (t: number): Point => {
        const k = (t - debut) / (fin - debut)
        return [a[0] + k * (b[0] - a[0]), a[1] + k * (b[1] - a[1])]
      }
      return { min: Math.min(debut, fin), max: Math.max(debut, fin), point }
    }),
  )
  const ligne: Point[] = []
  for (let i = 1; i < bornes.length; i++) {
    const gauche = bornes[i - 1],
      droite = bornes[i]
    if (droite - gauche < 1e-8) continue
    const milieu = (gauche + droite) / 2
    let premier = null,
      profondeur = -Infinity
    for (const segment of segments) {
      if (milieu <= segment.min || milieu >= segment.max) continue
      const d = segment.point(milieu)[1 - axe] * signe
      if (d > profondeur) {
        premier = segment
        profondeur = d
      }
    }
    if (!premier) continue
    const debut = premier.point(gauche),
      dernier = ligne.at(-1)
    if (!dernier || Math.hypot(debut[0] - dernier[0], debut[1] - dernier[1]) > 1e-8)
      ligne.push(debut)
    ligne.push(premier.point(droite))
  }
  return ligne
}

export function profilSol(
  nodes: Record<string, AnyNode>,
  vue: Facade,
  cadre: Emprise,
  autre?: SiteNode,
) {
  const site = autre ?? Object.values(nodes).find((n) => n.type === 'site')
  const field = site ? persistedTerrainFieldOf(site) : null
  const contours: Point[][] = []
  for (const dalle of Object.values(nodes)) {
    if (dalle.type !== 'slab' || dalle.plateRole !== 'base' || !dalle.parentId || !dalle.visible)
      continue
    const niveau = nodes[dalle.parentId]
    if (niveau?.type !== 'level' || niveau.level !== 0 || !niveau.parentId || !niveau.visible)
      continue
    const batiment = nodes[niveau.parentId]
    if (batiment?.type === 'building' && batiment.visible)
      contours.push(dalle.polygon.map(([x, z]) => levelLocalToWorldXZ(batiment, x, z)))
  }
  const { min, max } = cadre
  const defaut: Point[] = [min, [max[0], min[1]], max, [min[0], max[1]]]
  const points = fronts(contours.length ? contours : [defaut], vue)
  if (points.length < 2) return null
  // Continuer sur le même plan de coupe de part et d'autre du bâtiment,
  // puis horizontalement au-delà de la grille, comme la surface de Pascal.
  if (field) {
    const axe = vue === 'sud' || vue === 'nord' ? 0 : 1
    const limite = field.origin[axe] + ((axe ? field.rows : field.cols) - 1) * field.spacing
    const gauche: Point = [...points[0]],
      droite: Point = [...points[points.length - 1]]
    const croissant = gauche[axe] < droite[axe]
    gauche[axe] = croissant
      ? Math.min(gauche[axe], field.origin[axe])
      : Math.max(gauche[axe], limite)
    droite[axe] = croissant
      ? Math.max(droite[axe], limite)
      : Math.min(droite[axe], field.origin[axe])
    points.unshift(gauche)
    points.push(droite)
  }
  return buildDrapedPolyline({ points, field, closed: false, lift: field ? 0 : FLAT_GROUND_Y })
    .positions
}
