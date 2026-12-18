import { type SitePresentation, sceneRegistry, useScene } from '@pascal-app/core'
import {
  getLevelPresentationY,
  getPendingWallRebuildCount,
  holdViewerFrames,
  pendingSceneBuildCount,
  SceneEnvironment,
  setKeyLightDirectionOverride,
  siteSurfaces,
  useViewer,
  Viewer,
} from '@pascal-app/viewer'
import { useFrame } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { type DirectionalLight, type Mesh, Vector3 } from 'three'
import type { Maquette } from '../chargement'
import { Construction } from '../construction'
import { Coupe } from '../coupe'
import { ECLAIRAGE, ECLAIRAGE_LEGER } from '../eclairage'
import { Exterieurs } from '../implantation/jardin'
import { cadrer, preuveCamera, transparent, type VueStudio } from './contrat'

const aucun = new Set<string>()

function eclairage(v: VueStudio, logiciel: boolean): SitePresentation {
  const base = logiciel ? ECLAIRAGE_LEGER : ECLAIRAGE
  const cle = base.lighting!.lights![0]
  const douce = v.ambiance === 'douce'
  const chaude = v.ambiance === 'chaude'
  return {
    ...base,
    lighting: {
      ...base.lighting,
      ambient: douce ? { color: '#f5f8ff', intensity: 0.9 } : base.lighting?.ambient,
      lights: [
        {
          ...cle,
          position: v.soleil ?? cle.position,
          color: chaude ? '#ffcc95' : cle.color,
          intensity: douce ? 1.65 : cle.intensity,
          shadow: douce && cle.shadow ? { ...cle.shadow, intensity: 0.32 } : cle.shadow,
        },
      ],
    },
  }
}

// Chaque arbre natif possède son matériau. Conserver le test de profondeur et
// la découpe des feuilles, y compris si le moteur change le niveau de détail.
function attenuerArbres() {
  for (const id of sceneRegistry.byType.tree ?? []) {
    sceneRegistry.nodes.get(id)?.traverse((objet) => {
      const o = objet as Mesh
      if (
        !o.isMesh ||
        Array.isArray(o.material) ||
        o.material.name !== 'tree-foliage-and-wood' ||
        o.material.transparent
      )
        return
      o.material.transparent = true
      o.material.opacity = 0.38
      o.material.alphaTest *= 0.38
      o.material.depthWrite = false
      o.material.needsUpdate = true
      o.castShadow = false
    })
  }
}

function PriseDeVue({
  vue,
  pret,
  publier,
}: {
  vue: VueStudio
  pret: boolean
  publier: (preuve: string) => void
}) {
  const trames = useRef(0)
  const derniere = useRef('')
  useFrame(({ camera, size, scene, invalidate }) => {
    const { width, height } = size
    if (!cadrer(camera, vue, width, height)) return
    if (transparent(vue) || vue.niveau !== undefined)
      for (const objet of siteSurfaces()) objet.visible = false
    if (vue.arbres === 'attenues') attenuerArbres()
    if (!pret || pendingSceneBuildCount() || getPendingWallRebuildCount()) {
      trames.current = 0
      return
    }
    const { nodes } = useScene.getState()
    const etat = useViewer.getState()
    for (const id of sceneRegistry.byType.level ?? []) {
      const objet = sceneRegistry.nodes.get(id)
      if (
        objet &&
        Math.abs(objet.position.y - getLevelPresentationY(id, nodes, etat.levelMode)) > 0.001
      ) {
        invalidate()
        return
      }
    }
    const lumiere = scene.getObjectByProperty('type', 'DirectionalLight') as
      | DirectionalLight
      | undefined
    if (!lumiere || (vue.coupeM !== undefined && !etat.sectionEnabled)) return
    const direction = lumiere.position.clone().sub(lumiere.target.position).normalize()
    if (vue.soleil && direction.distanceTo(new Vector3(...vue.soleil).normalize()) > 1e-5) {
      invalidate()
      return
    }
    if (++trames.current < 4) {
      invalidate()
      return
    }
    const preuve = JSON.stringify({
      ...preuveCamera(camera, vue, width, height),
      directionLumiere: direction.toArray(),
      ombres: etat.shadows && lumiere.castShadow,
      altitudeCoupeM: etat.sectionEnabled ? etat.sectionPosition : null,
      batiments: sceneRegistry.byType.building?.size ?? 0,
      nombreArbres: sceneRegistry.byType.tree?.size ?? 0,
    })
    if (derniere.current !== preuve) {
      derniere.current = preuve
      publier(preuve)
    }
  }, 8)
  return null
}

export function CaptureStudio({ maquette, vue }: { maquette: Maquette; vue: VueStudio }) {
  const [pret, setPret] = useState(false)
  const [preuve, publier] = useState('')
  const [erreur, echec] = useState(false)
  const logiciel = useViewer((s) => s.softwareRenderer)
  const site = useScene((s) => Object.values(s.nodes).find((n) => n.type === 'site'))
  const presentation = useMemo(() => eclairage(vue, logiciel), [vue, logiciel])
  const niveau = maquette.niveaux.find((n) => n.index === vue.niveau && !n.toit)
  const alpha = transparent(vue)
  useLayoutEffect(() => {
    if (!preuve && !erreur) return holdViewerFrames('capture-studio')
  }, [preuve, erreur])
  useLayoutEffect(() => {
    setKeyLightDirectionOverride(vue.soleil ?? null)
    useViewer.setState({
      transparentBackground: alpha,
      groundPresentation: {
        hidden: alpha || !!niveau,
        excavation: false,
        parcel: '#a0af83',
        surroundings: '#c2c6af',
        boundary: '#52614d',
      },
    })
    return () => {
      setKeyLightDirectionOverride(null)
      useViewer.setState({ transparentBackground: false, groundPresentation: undefined })
    }
  }, [alpha, niveau, vue])
  if (erreur)
    return (
      <div className="erreur" role="alert">
        Capture impossible.
      </div>
    )
  return (
    <div
      className="ecran"
      data-studio="1"
      data-alpha={alpha}
      data-camera={preuve || undefined}
      aria-busy={!pret || !preuve}
    >
      <Viewer
        transparent={alpha}
        daylight={false}
        defaultRender={{ shading: 'rendered' }}
        disablePostFx={logiciel}
        stableProjection
        presentation={presentation}
        onRenderError={() => echec(true)}
        onSceneReadyChange={setPret}
        sceneReadyMaxWaitMs={45000}
        renderContext="viewer"
        renderMode="on-demand"
        selectionManager="custom"
        useBvh={false}
      >
        <Construction />
        {!logiciel && <SceneEnvironment />}
        {site && maquette.jardin && (
          <Exterieurs
            site={site}
            jardin={maquette.jardin}
            sol={vue.mode === 'contexte' ? 'TN' : (maquette.terrain?.initial ?? 'TF')}
            cache={false}
            masques={aucun}
            plat={false}
            alpha={0}
            erreur={() => echec(true)}
          />
        )}
        {niveau && vue.coupeM !== undefined && (
          <Coupe niveau={niveau} altitude={niveau.sol + vue.coupeM} />
        )}
        <PriseDeVue vue={vue} pret={pret} publier={publier} />
      </Viewer>
    </div>
  )
}
