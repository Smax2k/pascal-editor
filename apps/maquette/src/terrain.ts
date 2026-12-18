import {
  type AnyNode,
  type AnyNodeId,
  automaticDownspoutUpdates,
  decodeTerrainField,
  type SiteNode,
  TerrainData,
} from '@pascal-app/core'

export type Sol = 'TN' | 'TF'
export type Repere = { id: string; x: number; z: number; TN?: number; TF?: number }
export type Terrain = {
  initial: Sol
  double: boolean
  reperes: Repere[]
  zeroNGF?: number
  intervalle?: number
  pentes: Partial<Record<Sol, number>>
  autre: (sol: Sol) => SiteNode | null
  points: [number, number][]
  choisir: (sol: Sol) => void
}

export function surTerrain(original: Record<AnyNodeId, AnyNode>, site: SiteNode) {
  const nodes = { ...original, [site.id]: site }
  for (const { id, data } of automaticDownspoutUpdates(nodes)) {
    const descente = nodes[id]
    if (descente?.type === 'downspout') nodes[id] = { ...descente, ...data }
  }
  return nodes
}

// Les projets antérieurs n'ont pas de relevé. En cas de grille manquante
// ou illisible on ne propose jamais un second terrain fictif.
export function lireTerrain(
  site: SiteNode | undefined,
  charger: (site: SiteNode) => void,
): Terrain | null {
  if (!site?.polygon?.points.length) return null
  const info = (
    site.metadata as
      | {
          planMaison?: {
            ground?: string
            natural?: unknown
            survey?: Repere[]
            zeroNGF?: number
            contourInterval?: number
            sectionSlopePct?: Partial<Record<Sol, number>>
          }
        }
      | undefined
  )?.planMaison
  if (!info || (info.ground !== 'TF' && info.ground !== 'TN') || !decodeTerrainField(site.terrain))
    return null
  const natural = TerrainData.safeParse(info.natural)
  const tn =
    info.ground === 'TF' && natural.success && decodeTerrainField(natural.data)
      ? { ...site, terrain: natural.data }
      : null
  const releve = Array.isArray(info.survey) ? info.survey : []
  let actif = info.ground
  return {
    initial: info.ground,
    double: tn !== null,
    autre: (sol) => tn && (sol === 'TF' ? tn : site),
    pentes: {
      TN: Number.isFinite(info.sectionSlopePct?.TN) ? info.sectionSlopePct?.TN : undefined,
      TF: Number.isFinite(info.sectionSlopePct?.TF) ? info.sectionSlopePct?.TF : undefined,
    },
    reperes: releve
      .filter(
        (p) =>
          p &&
          /^P\d{1,4}$/.test(p.id) &&
          Number.isFinite(p.x) &&
          Number.isFinite(p.z) &&
          (Number.isFinite(p.TN) || Number.isFinite(p.TF)),
      )
      .slice(0, 1024),
    zeroNGF: Number.isFinite(info.zeroNGF) ? info.zeroNGF : undefined,
    intervalle:
      Number.isFinite(info.contourInterval) && Number(info.contourInterval) > 0
        ? info.contourInterval
        : undefined,
    points: site.polygon.points,
    choisir(sol) {
      if (!tn || actif === sol) return
      charger(sol === 'TN' ? tn : site)
      actif = sol
    },
  }
}

export function cote(z: number, zero?: number) {
  const somme = z + (zero ?? 0)
  const valeur = Math.abs(somme) < 0.0005 ? 0 : somme
  return `${zero == null && valeur > 0 ? '+' : ''}${valeur.toLocaleString('fr-FR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 3,
  })}`
}
