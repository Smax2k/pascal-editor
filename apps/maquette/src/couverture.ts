import {
  type AnyNode,
  type AnyNodeId,
  type BlockNode,
  type BuildingNode,
  getPitchedCoverY,
  getRoofSegmentDeckReach,
  getRoofSegmentVisibleTopBounds,
  levelLocalToWorldXZ,
  levelPlaneWorldY,
  type RoofNode,
  type RoofSegmentNode,
} from '@pascal-app/core'
import type { Facade } from './profil'

// Hauteur au-dessus de l'origine du segment, faîtière comprise.
export function hauteurCouverture(segment: RoofSegmentNode, nodes: Record<string, AnyNode>) {
  if (segment.roofType === 'flat')
    return segment.wallHeight + segment.deckThickness + segment.shingleThickness
  if (segment.roofType === 'shed' && !segment.arc && !segment.shedFootprintPieces)
    return getPitchedCoverY(segment, getRoofSegmentVisibleTopBounds(segment).minZ)
  if (segment.roofType !== 'gable') return null
  let sommet = getPitchedCoverY(segment, 0)
  for (const id of segment.children ?? []) {
    const piece = nodes[id]
    if (piece?.type !== 'ridge-vent' || !piece.visible) continue
    const [, y, z] = piece.position
    const appui = piece.surfaceBinding
      ? y
      : getPitchedCoverY(segment, z) + Math.max(-2, Math.min(2, y))
    sommet = Math.max(sommet, appui + piece.height)
  }
  return sommet
}

export function blocCouverture(n: AnyNode): n is BlockNode {
  return n.type === 'block' && n.metadata?.generatedBy === 'plan-maison-3d:couvertures'
}

export function sommetCouverture(
  nodes: Record<AnyNodeId, AnyNode>,
  batiment: BuildingNode,
  blocs: BlockNode[],
  bas: number,
) {
  // Les sommets, y compris les accessoires (cheminée, couvertine), sont
  // dans le repère du niveau. Ne pas réintroduire un volume masqué via sa cote.
  if (blocs.length) {
    let sommet = -Infinity
    for (const b of blocs) {
      if (!b.visible) continue
      for (const v of b.topology.vertices) {
        const y = bas + b.position[1] + v.position[1]
        if (Number.isFinite(y)) sommet = Math.max(sommet, y)
      }
    }
    return Number.isFinite(sommet) ? sommet : undefined
  }
  // En l'absence de blocs identifiés, le sommet déclaré est relatif au sol fini.
  const info = batiment.metadata?.couvertureStudio as { sommetMm?: number } | undefined
  const mm = info?.sommetMm
  if (typeof mm !== 'number' || !Number.isFinite(mm) || mm <= 0) return
  const tous = Object.values(nodes)
  const rdc = tous.find((c) => c.type === 'level' && c.level === 0 && c.parentId === batiment.id)
  if (!rdc) return
  const dalle = tous.find(
    (c) => c.type === 'slab' && c.parentId === rdc.id && c.plateRole === 'base',
  )
  const plan = levelPlaneWorldY(nodes, rdc.id)
  if (dalle?.type === 'slab' && plan !== null) return plan + dalle.elevation + mm / 1000
}

function placer(x: number, z: number, objet: RoofNode | RoofSegmentNode | BlockNode) {
  const c = Math.cos(objet.rotation)
  const s = Math.sin(objet.rotation)
  return [objet.position[0] + x * c + z * s, objet.position[2] + z * c - x * s] as const
}

export function pointBloc(bloc: BlockNode, batiment: BuildingNode, x: number, z: number) {
  return levelLocalToWorldXZ(batiment, ...placer(x, z, bloc))
}

export function pointToit(
  s: RoofSegmentNode,
  toit: RoofNode,
  batiment: BuildingNode | null,
  x: number,
  z: number,
) {
  const [u, v] = placer(x, z, s)
  return levelLocalToWorldXZ(batiment, ...placer(u, v, toit))
}

type Pan = { s: RoofSegmentNode; toit: RoofNode; base: number }
type Repere = { altitudeMm: number; visible: boolean }
type Facades = { version: number; zero: string; vues: { side: string; faitages: Repere[] }[] }

// Les boutons suivent le site ; les indications de visibilité suivent le bâti.
// En vue oblique, aucune des quatre élévations du bâti ne correspond exactement.
function indications(batiment: BuildingNode | null, vue: Facade) {
  const info = batiment?.metadata?.facadesStudio as Facades | undefined
  if (info?.version !== 1 || info.zero !== 'sol-fini-rdc' || !Array.isArray(info.vues)) return []
  const quart = (batiment?.rotation[1] ?? 0) / (Math.PI / 2)
  if (Math.abs(quart - Math.round(quart)) > 1e-6) return []
  const direction = { nord: 0, est: 1, sud: 2, ouest: 3 }[vue] + Math.round(quart)
  const side = 'NESO'[((direction % 4) + 4) % 4]
  const lignes = info.vues.find((v) => v?.side === side)?.faitages
  return Array.isArray(lignes) ? lignes : []
}

export function faitages(
  pans: Pan[],
  nodes: Record<string, AnyNode>,
  batiment: BuildingNode | null,
  zero: number,
  vue?: Facade,
) {
  const reperes = vue && pans.length > 1 ? indications(batiment, vue) : []
  const axe = vue === 'est' || vue === 'ouest' ? 1 : 0
  const sens = vue === 'nord' || vue === 'ouest' ? -1 : 1
  const lignes = pans.map(({ s, toit, base }) => {
    const rive = getRoofSegmentDeckReach(s)
    const demi = s.width / 2 + rive.x
    const a = pointToit(s, toit, batiment, -demi, 0)
    const b = pointToit(s, toit, batiment, demi, 0)
    const devant = [a[1 - axe] * sens, b[1 - axe] * sens]
    const y = base + getPitchedCoverY(s, 0)
    return {
      y,
      sommet: base + (hauteurCouverture(s, nodes) ?? 0),
      egout: base + getPitchedCoverY(s, s.depth / 2 + rive.z),
      gauche: Math.min(a[axe], b[axe]),
      droite: Math.max(a[axe], b[axe]),
      proche: Math.max(...devant),
      loin: Math.min(...devant),
    }
  })
  return lignes.map((ligne) => {
    const correspondances = reperes.filter(
      (r) =>
        Number.isFinite(r?.altitudeMm) &&
        typeof r.visible === 'boolean' &&
        Math.abs(r.altitudeMm / 1000 + zero - ligne.y) < 0.0005,
    )
    // Sans indications dans l'export, ne masquer que le cas certain d'un
    // rampant de face, plus haut, entièrement devant le faîtage considéré.
    const cache = correspondances.length
      ? correspondances.every((r) => !r.visible)
      : !!vue &&
        lignes.some(
          (p) =>
            p.y > ligne.sommet &&
            p.egout < ligne.y &&
            p.proche - p.loin < 1e-6 &&
            p.loin >= ligne.proche - 1e-6 &&
            p.gauche <= ligne.gauche &&
            p.droite >= ligne.droite,
        )
    return { ...ligne, cache }
  })
}
