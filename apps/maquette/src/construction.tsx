import {
  getPendingWallRebuildCount,
  holdLiveFrame,
  pendingSceneBuildCount,
} from '@pascal-app/viewer'
import { useFrame } from '@react-three/fiber'
import { useLayoutEffect, useRef } from 'react'

// Les géométries sont calculées sur plusieurs trames. Pendant ce travail,
// garder la dernière vue (ou le fond initial) évite de dessiner chaque étape
// intermédiaire, particulièrement coûteuse sans accélération graphique.
export function Construction() {
  const liberer = useRef<(() => void) | null>(null)
  useLayoutEffect(() => {
    const fin = holdLiveFrame(15_000)
    liberer.current = fin
    return () => {
      fin()
      liberer.current = null
    }
  }, [])
  useFrame(({ invalidate }) => {
    if (!liberer.current || pendingSceneBuildCount() || getPendingWallRebuildCount()) return
    liberer.current()
    liberer.current = null
    invalidate()
  }, 9)
  return null
}
