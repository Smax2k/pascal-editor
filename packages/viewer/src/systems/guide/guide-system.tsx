import { type GuideNode, sceneRegistry, useScene } from '@pascal-app/core'
import { useEffect } from 'react'
import useViewer from '../../store/use-viewer'

export function isGuideVisible(guide: GuideNode, overrides: Record<string, boolean>) {
  return (
    guide.visible !== false && (overrides[guide.id] ?? guide.metadata?.hiddenByDefault !== true)
  )
}

export const GuideSystem = () => {
  const showGuides = useViewer((state) => state.showGuides)
  const overrides = useViewer((state) => state.guideVisibility)

  useEffect(() => {
    const guides = sceneRegistry.byType.guide || new Set()
    guides.forEach((guideId) => {
      const node = sceneRegistry.nodes.get(guideId)
      const guide = useScene.getState().nodes[guideId]
      if (node && guide?.type === 'guide') {
        node.visible = showGuides && isGuideVisible(guide, overrides)
      }
    })
  }, [showGuides, overrides])

  return null
}
