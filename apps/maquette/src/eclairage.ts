import type { SitePresentation } from '@pascal-app/core'
import { setKeyLightDirectionOverride } from '@pascal-app/viewer'
import { useLayoutEffect } from 'react'
import type { Vue } from './pose'

// Une maquette doit se lire de la même façon à toute heure. Les ombres
// donnent du relief et ne constituent pas une étude d'ensoleillement.
export const ECLAIRAGE: SitePresentation = {
  edges: 'off',
  shadows: true,
  lighting: {
    background: '#f4f6f7',
    backgroundSky: '#d8ebf3',
    ambient: { color: '#fffcf8', intensity: 0.46 },
    hemi: { sky: '#f8fbff', ground: '#e8e2d9', intensity: 0.95 },
    environment: { source: 'gradient', intensity: 0.4 },
    lights: [
      {
        position: [4.8, 9.3, 6.6],
        color: '#fff8f1',
        intensity: 2.85,
        castShadow: true,
        shadow: { mapSize: 2048, radius: 2.5, intensity: 0.64, bias: -0.0002, normalBias: 0.024 },
      },
    ],
  },
  postprocessing: { ambientOcclusion: false, colorGrading: false },
}

// Sans accélération, garder le verre et les rangs de couverture tout en
// évitant la carte d'ombres et le calcul des reflets d'environnement.
export const ECLAIRAGE_LEGER: SitePresentation = {
  shadows: false,
  edges: 'off',
  lighting: {
    ambient: { color: '#fcfdff', intensity: 0.62 },
    hemi: { sky: '#f7fbff', ground: '#c4b8a6', intensity: 0.95 },
    lights: [{ position: [10, 14, 12], color: '#fffaf2', intensity: 3.1 }],
  },
}

export function useEclairage(logiciel: boolean, vue: Vue, interieur: boolean, visite: boolean) {
  useLayoutEffect(() => {
    if (logiciel || visite) return
    // Vue rasante : éclairer le parement regardé. Sur les plans, limiter
    // l'ombre d'une cloison à quelques dizaines de centimètres.
    const directions: Record<Vue, [number, number, number] | null> = {
      nord: [0.42, 1, -0.7],
      sud: [-0.42, 1, 0.7],
      est: [0.7, 1, 0.42],
      ouest: [-0.7, 1, -0.42],
      dessus: [-0.23, 1, 0.17],
      parcelle: [0.18, 1, 0.13],
      implantation: [0.18, 1, 0.13],
      perspective: interieur ? [-0.32, 1, 0.24] : null,
    }
    setKeyLightDirectionOverride(directions[vue])
    return () => setKeyLightDirectionOverride(null)
  }, [interieur, logiciel, visite, vue])
  return logiciel ? ECLAIRAGE_LEGER : ECLAIRAGE
}
