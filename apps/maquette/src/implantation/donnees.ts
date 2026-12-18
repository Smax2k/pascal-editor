import type { AnyNode, AnyNodeId, SiteNode } from '@pascal-app/core'
import type { Emprise } from '../chargement'
import type { Sol } from '../terrain'

export type Point = [number, number]
export type Fond = { png: string; coins: Point[]; opacite: number; ordre: number }
export type Surface = { positions: number[]; indices: number[]; couleur: string; opacite?: number }
type Objet = {
  id: string
  couche: string
  etat?: string
  nodeId?: string
  point?: Point
} & Partial<Record<Sol, Surface[]>>
export type Jardin = {
  version: 1
  etat: 'avant' | 'apres'
  masquerBatiment?: boolean
  couches: { id: string; libelle: string }[]
  objets: Objet[]
  fonds: Fond[]
}
type Plan = {
  ancrage?: { nord?: string; pose?: { rotation?: number[] } }
  jardin?: Jardin
}

const deg = (angle: number) => (angle * 180) / Math.PI
const tour = (angle: number) => ((angle % 360) + 360) % 360
export function angleTexte(angle: number) {
  return `${tour(Math.round(angle * 10) / 10).toLocaleString('fr-FR', { maximumFractionDigits: 1 })}°`
}

export function orientation(site?: SiteNode) {
  const ancrage = (site?.metadata?.planMaison as Plan | undefined)?.ancrage
  const statut = ancrage?.nord
  const angle = site?.northRotation
  const nord =
    typeof angle === 'number' &&
    Number.isFinite(angle) &&
    (statut === 'mesure' || statut === 'confirme' || statut === 'propose')
      ? tour(deg(angle))
      : null
  const y = ancrage?.pose?.rotation?.[1]
  const bati = typeof y === 'number' && Number.isFinite(y) ? tour(-deg(y)) : null
  const axes = (offset: number | null) =>
    ['N', 'E', 'S', 'O'].map((axe, i) => ({
      axe,
      azimut: nord === null || offset === null ? null : tour(offset + i * 90 - nord),
    }))
  return { nord, propose: statut === 'propose', bati, site: axes(0), facades: axes(bati) }
}

const point = (p: Point) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)
const alpha = (n: number) => Number.isFinite(n) && n >= 0 && n <= 1
function valide(s: Surface) {
  return (
    s &&
    /^#[\da-f]{6}$/i.test(s.couleur) &&
    (s.opacite === undefined || alpha(s.opacite)) &&
    Array.isArray(s.positions) &&
    s.positions.length >= 9 &&
    s.positions.length % 3 === 0 &&
    s.positions.every(Number.isFinite) &&
    Array.isArray(s.indices) &&
    s.indices.length >= 3 &&
    s.indices.length % 3 === 0 &&
    s.indices.every((i) => Number.isInteger(i) && i >= 0 && i < s.positions.length / 3)
  )
}

// Les exports publics doivent être purgés à la source. Une scène de travail
// reçue par erreur ne doit jamais être ouverte par une visionneuse publique.
export const local = (hostname: string) => ['127.0.0.1', 'localhost', '[::1]'].includes(hostname)

// Le moteur découpe le terrain sous les dalles même si le groupe 3D est
// invisible. Retirer la branche projetée de la seule copie de présentation.
export function sansProjet(nodes: Record<AnyNodeId, AnyNode>, site: SiteNode, id: string) {
  const enfants = new Map<string, AnyNodeId[]>()
  for (const n of Object.values(nodes)) {
    if (!n.parentId) continue
    const liste = enfants.get(n.parentId) ?? []
    liste.push(n.id)
    enfants.set(n.parentId, liste)
  }
  const copie = { ...nodes }
  const retirer = new Set([id])
  for (const cle of retirer) {
    delete copie[cle as AnyNodeId]
    for (const enfant of enfants.get(cle) ?? []) retirer.add(enfant)
  }
  copie[site.id] = { ...site, children: site.children.filter((c) => c !== id) }
  return copie
}

export function lireJardin(site: SiteNode | undefined, hostname: string) {
  const jardin = (site?.metadata?.planMaison as Plan | undefined)?.jardin
  if (!jardin) return null
  const { version, couches, objets, fonds = [], etat } = jardin
  if (!Array.isArray(fonds) || (fonds.length && !local(hostname)))
    throw Error('Fond privé interdit sur ce lien.')
  if (
    version !== 1 ||
    !['avant', 'apres'].includes(etat) ||
    !Array.isArray(couches) ||
    !Array.isArray(objets) ||
    !couches.every((c) => c && typeof c.id === 'string' && typeof c.libelle === 'string') ||
    new Set(couches.map((c) => c.id)).size !== couches.length ||
    !objets.every(
      (o) =>
        o &&
        typeof o.id === 'string' &&
        couches.some((c) => c.id === o.couche) &&
        (!o.point || point(o.point)) &&
        [o.TN, o.TF].every(
          (meshes) => meshes === undefined || (Array.isArray(meshes) && meshes.every(valide)),
        ),
    ) ||
    new Set(objets.map((o) => o.id)).size !== objets.length
  )
    throw Error('Géométrie ou couches du jardin invalides.')
  for (const fond of fonds) {
    if (
      !fond ||
      !Array.isArray(fond.coins) ||
      fond.coins.length !== 4 ||
      !fond.coins.every(point) ||
      !alpha(fond.opacite) ||
      !Number.isFinite(fond.ordre) ||
      typeof fond.png !== 'string' ||
      !/^data:image\/png;base64,iVBORw0KGgo[a-zA-Z0-9+/]*={0,2}$/.test(fond.png)
    )
      throw Error('Fond privé invalide.')
    const [a, b, c, d] = fond.coins
    const det = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0])
    if (Math.abs(det) < 1e-8 || Math.hypot(...c.map((v, i) => v - b[i] - d[i] + a[i])) > 0.001)
      throw Error('Calage du fond privé invalide.')
  }
  return {
    version,
    couches,
    objets,
    etat,
    masquerBatiment: etat === 'avant' && jardin.masquerBatiment === true,
    fonds: [...fonds].sort((a, b) => a.ordre - b.ordre),
  }
}

// Le cadrage reste stable quand des couches disparaissent ou quand le sol change.
export function cadreSite(parcelle: Emprise, jardin: Jardin | null) {
  const { min, max } = parcelle
  const e: Emprise = { ...parcelle, min: [...min], max: [...max] }
  function inclure(x: number, z: number) {
    e.min[0] = Math.min(e.min[0], x)
    e.min[1] = Math.min(e.min[1], z)
    e.max[0] = Math.max(e.max[0], x)
    e.max[1] = Math.max(e.max[1], z)
  }
  for (const o of jardin?.objets ?? []) {
    if (o.point) inclure(...o.point)
    for (const { positions: p } of [...(o.TN ?? []), ...(o.TF ?? [])]) {
      for (let i = 0; i < p.length; i += 3) {
        inclure(p[i], p[i + 2])
        e.bas = Math.min(e.bas, p[i + 1])
        e.haut = Math.max(e.haut, p[i + 1])
      }
    }
  }
  return e
}
