import { type AnyNode, getPitchedCoverY, getRoofSegmentDeckReach } from '@pascal-app/core'
import { useFrame } from '@react-three/fiber'
import { type RefObject, useMemo } from 'react'
import { Vector3 } from 'three'
import type { Emprise, Niveau } from './chargement'
import { faitages } from './couverture'
import type { Facade } from './profil'
import { cote } from './terrain'
import './hauteurs.css'

type Hauteur = { nom: string; y: number; valeur: number }
type Props = { conteneur: RefObject<HTMLDivElement | null>; hauteurs: Hauteur[] }

// Les lignes sont projetées à l'altitude réelle de la scène, mais les
// inscriptions sont relatives au sol fini du RDC, même sur une ancienne scène.
export function hauteursFacade(
  nodes: Record<string, AnyNode>,
  niveaux: Niveau[],
  vue?: Facade,
): Hauteur[] {
  const tous = Object.values(nodes)
  const sols = niveaux.filter(
    (n) =>
      !n.toit &&
      n.index >= 0 &&
      nodes[n.id]?.visible &&
      tous.some(
        (d) => d.type === 'slab' && d.parentId === n.id && d.plateRole === 'base' && d.visible,
      ),
  )
  const rdc = sols.find((n) => n.index === 0)
  if (!rdc || new Set(sols.map((n) => n.index)).size !== sols.length) return []
  const ligne = (nom: string, y: number) => ({ nom, y, valeur: y - rdc.sol })
  const result = sols.map((n) => ligne(n.index ? `R+${n.index}` : 'RDC', n.sol))
  const ajouter = (nom: string, y: number) => {
    if (Number.isFinite(y) && !result.some((h) => h.nom === nom && Math.abs(h.y - y) < 0.0005))
      result.push(ligne(nom, y))
  }
  for (const niveau of niveaux.filter((n) => nodes[n.id]?.visible)) {
    if (niveau.sommetBlocs !== undefined) {
      ajouter('Sommet', niveau.sommetBlocs)
      continue
    }
    const pans = tous.flatMap((s) => {
      if (s.type !== 'roof-segment' || !s.visible || !s.parentId) return []
      const toit = nodes[s.parentId]
      if (toit?.type !== 'roof' || !toit.visible || toit.parentId !== niveau.id) return []
      return [{ s, toit, base: niveau.bas + toit.position[1] + s.position[1] }]
    })
    if (!pans.length) continue
    if (!niveau.toit) {
      for (const { s, base } of pans) {
        if (s.roofType !== 'shed' || !s.metadata?.rainwaterLanding) continue
        const rive = s.depth / 2 + getRoofSegmentDeckReach(s).z
        const y = base + getPitchedCoverY(s, rive)
        ajouter('Égout bas', y)
      }
      continue
    }
    const parent = nodes[niveau.id]?.parentId
    const bat = parent ? nodes[parent] : null
    const pignons = pans.filter(({ s }) => s.roofType === 'gable')
    for (const f of faitages(pignons, nodes, bat?.type === 'building' ? bat : null, rdc.sol, vue)) {
      if (f.cache) continue
      ajouter('Égout', f.egout)
      ajouter(pignons.length > 1 ? 'Faîtage' : 'Sommet', f.sommet)
    }
    if (pans.every(({ s }) => s.roofType === 'flat')) {
      ajouter('Terrasse', niveau.haut)
    }
  }
  return result.sort((a, b) => b.y - a.y)
}

export function Hauteurs({ conteneur, hauteurs }: Props) {
  return (
    <div className="cotes-facade" ref={conteneur}>
      {hauteurs.map(({ nom, y, valeur }) => (
        <div className="cote-facade" key={`${nom}-${y}`}>
          <svg aria-hidden="true">
            <path />
          </svg>
          <span>
            {nom}
            <b>
              {valeur === 0 ? '±' : ''}
              {cote(valeur)} m
            </b>
          </span>
        </div>
      ))}
    </div>
  )
}

// Espacer les textes, en gardant la ligne de rappel à la cote exacte.
export function positionsCotes(ys: number[], haut: number, bas: number, pas: number) {
  const positions: (number | null)[] = []
  let precedent = haut - pas / 2
  let places = Math.floor((bas - haut) / pas)
  for (const y of ys) {
    if (y < haut || y > bas || places <= 0) {
      positions.push(null)
      continue
    }
    places--
    precedent = Math.max(y, precedent + pas)
    positions.push(precedent)
  }
  let suivant = bas + pas / 2
  for (let i = positions.length - 1; i >= 0; i--) {
    const y = positions[i]
    if (y === null) continue
    suivant = Math.min(y, suivant - pas)
    positions[i] = suivant
  }
  return positions
}

export function PositionHauteurs({ conteneur, hauteurs, cadre }: Props & { cadre: Emprise }) {
  const v = useMemo(() => new Vector3(), [])
  useFrame(({ camera, size: { width, height } }) => {
    const racine = conteneur.current
    if (!racine || !('isOrthographicCamera' in camera)) return
    const boite = (s: string) => document.querySelector(s)?.getBoundingClientRect()
    const haut = Math.max(boite('.entete')?.bottom ?? 0, boite('.cartouche-sol')?.bottom ?? 0) + 6
    const bas = (boite('.vues')?.top ?? height) - 6
    camera.updateMatrixWorld()
    const [a, b] = [cadre.min, cadre.max].map(
      ([x, z]) => ((1 + v.set(x, 0, z).project(camera).x) * width) / 2,
    )
    const bord = Math.max(a, b)
    const origine = Math.max(0, (a + b) / 2)
    const gauche = Math.min(width - racine.offsetWidth - 8, bord + 42)
    const ys = hauteurs.map(({ y }) => ((1 - v.set(0, y, 0).project(camera).y) * height) / 2)
    const pas = ((racine.firstElementChild as HTMLElement | null)?.offsetHeight ?? 0) + 5
    const positions = positionsCotes(ys, haut, bas, pas)
    const panneau = boite('.niveaux')
    Array.from(racine.children).forEach((el, i) => {
      const cible = positions[i]
      const element = el as HTMLElement
      if (
        cible == null ||
        bord < 0 ||
        gauche < origine + 20 ||
        (panneau && gauche < panneau.right && cible < panneau.bottom + pas / 2)
      ) {
        element.style.visibility = 'hidden'
        return
      }
      element.style.visibility = 'visible'
      element.style.transform = `translate(${gauche}px,${cible}px) translateY(-50%)`
      const dy = ys[i] - cible
      const debut = Math.min(-18, origine - gauche)
      const rappel = `M${debut} ${dy}H-16L-6 0H0`
      const path = element.querySelector('path')
      if (path?.getAttribute('d') !== rappel) path?.setAttribute('d', rappel)
    })
  })
  return null
}
