import {
  FLAT_GROUND_Y,
  persistedTerrainFieldOf,
  type SiteNode,
  sceneRegistry,
  type TerrainField,
} from '@pascal-app/core'
import { SITE_GROUND, SITE_HORIZON, siteSurfaces } from '@pascal-app/viewer'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  type Object3D,
  SRGBColorSpace,
  TextureLoader,
} from 'three'
import { uv } from 'three/tsl'
import { MeshBasicNodeMaterial } from 'three/webgpu'
import type { Sol } from '../terrain'
import type { Fond, Jardin, Surface } from './donnees'
import { nappe } from './fond'

function Volume({ surface }: { surface: Surface }) {
  const forme = useMemo(() => {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(surface.positions, 3))
    g.setIndex(surface.indices)
    g.computeVertexNormals()
    return g
  }, [surface])
  useEffect(() => () => forme.dispose(), [forme])
  const alpha = surface.opacite ?? 1
  return (
    <mesh geometry={forme} receiveShadow>
      <meshStandardMaterial
        color={surface.couleur}
        depthWrite={alpha === 1}
        opacity={alpha}
        polygonOffset
        polygonOffsetFactor={-1}
        polygonOffsetUnits={-1}
        side={DoubleSide}
        transparent={alpha < 1}
      />
    </mesh>
  )
}

function Calque({
  fond,
  champ,
  alpha,
  rang,
  erreur,
}: {
  fond: Fond
  champ: TerrainField | null
  alpha: number
  rang: number
  erreur: () => void
}) {
  const invalider = useThree((s) => s.invalidate)
  const forme = useMemo(() => nappe(fond.coins, champ), [champ, fond])
  const [materiau, definir] = useState<MeshBasicNodeMaterial | null>(null)
  useEffect(() => () => forme.dispose(), [forme])
  useEffect(() => {
    let actif = true
    const m = new MeshBasicNodeMaterial()
    m.transparent = true
    m.depthWrite = false
    m.polygonOffset = true
    m.polygonOffsetFactor = -2
    m.polygonOffsetUnits = -2
    // L'image peut être tournée par rapport à la grille : couper le débord
    // au lieu d'étirer les pixels périphériques jusqu'au bord du terrain.
    const { x, y } = uv()
    m.maskNode = x
      .greaterThanEqual(0)
      .and(x.lessThanEqual(1))
      .and(y.greaterThanEqual(0))
      .and(y.lessThanEqual(1))
    const texture = new TextureLoader().load(
      fond.png,
      (image) => {
        if (!actif) return
        image.colorSpace = SRGBColorSpace
        m.map = image
        definir(m)
        invalider()
      },
      undefined,
      () => {
        if (actif) erreur()
      },
    )
    return () => {
      actif = false
      texture.dispose()
      m.dispose()
    }
  }, [fond, invalider, erreur])
  useLayoutEffect(() => {
    if (!materiau) return
    materiau.opacity = fond.opacite * alpha
    invalider()
  }, [alpha, fond, materiau, invalider])
  return materiau && <mesh geometry={forme} material={materiau} renderOrder={rang + 1} />
}

// Masquer seulement les objets de rendu, sans modifier les nœuds Pascal.
// Les objets peuvent changer après le montage (terrain, chargement des arbres).
function Visibilite({
  jardin,
  masques,
  cache,
}: {
  jardin: Jardin
  masques: Set<string>
  cache: boolean
}) {
  const arbres = useMemo(() => jardin.objets.filter((o) => o.nodeId), [jardin])
  const caches = useMemo(() => new Set<Object3D>(), [])
  // biome-ignore lint/correctness/useExhaustiveDependencies: rétablir les objets à chaque changement de calques, y compris au retour en vue maison.
  useLayoutEffect(() => {
    return () => {
      for (const o of caches) o.visible = true
      caches.clear()
    }
  }, [caches, masques, cache, jardin])
  useFrame(() => {
    const masquer = (o: Object3D) => {
      if (o.visible) caches.add(o)
      o.visible = false
    }
    for (const o of siteSurfaces()) {
      if (
        o.userData[SITE_HORIZON] ||
        (o.userData[SITE_GROUND] && o.userData.pascalExport === 'strip')
      )
        masquer(o)
    }
    for (const arbre of arbres) {
      if (!cache && !masques.has(arbre.couche)) continue
      if (!sceneRegistry.byType.tree?.has(arbre.nodeId as never)) continue
      const objet = sceneRegistry.nodes.get(arbre.nodeId as string)
      if (objet) masquer(objet)
    }
  })
  return null
}

export function Exterieurs({
  site,
  jardin,
  sol,
  masques,
  cache,
  alpha,
  plat,
  erreur,
}: {
  site: SiteNode
  jardin: Jardin
  sol: Sol
  masques: Set<string>
  cache: boolean
  alpha: number
  plat: boolean
  erreur: () => void
}) {
  const champ = useMemo(() => (plat ? null : persistedTerrainFieldOf(site)), [site, plat])
  const limite = useMemo(() => {
    const points = site.polygon.points
    return new Float32Array(
      points.flatMap(([x, z], i) => {
        const [u, v] = points[(i + 1) % points.length]
        return [x, FLAT_GROUND_Y + 0.01, z, u, FLAT_GROUND_Y + 0.01, v]
      }),
    )
  }, [site])
  return (
    <>
      <Visibilite jardin={jardin} masques={masques} cache={cache || plat} />
      {!cache &&
        !plat &&
        jardin.objets.map(
          (o) =>
            !masques.has(o.couche) &&
            o[sol]?.map((surface, i) => <Volume key={`${o.id}-${i}`} surface={surface} />),
        )}
      {!cache && plat && (
        <lineSegments>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[limite, 3]} />
          </bufferGeometry>
          <lineBasicMaterial color="#2f5d50" />
        </lineSegments>
      )}
      {!cache &&
        alpha > 0 &&
        jardin.fonds.map((fond, i) => (
          <Calque key={i} rang={i} fond={fond} champ={champ} alpha={alpha} erreur={erreur} />
        ))}
    </>
  )
}
