'use client'

import { useScene } from '@pascal-app/core'
import { useEditor } from '@pascal-app/editor'
import { isGuideVisible, useViewer } from '@pascal-app/viewer'
import { Eye, EyeOff } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'

export function SurveyPlanButton({ preview = false }: { preview?: boolean }) {
  const active = useEditor((state) => state.isPreviewMode === preview)
  const guides = useScene(
    useShallow((state) =>
      Object.values(state.nodes).filter(
        (node) =>
          node.type === 'guide' &&
          node.metadata?.generatedBy === 'plan-maison-3d:fond' &&
          node.visible !== false,
      ),
    ),
  )
  const shown = useViewer(
    (state) =>
      state.showGuides &&
      guides.some((node) => node.type === 'guide' && isGuideVisible(node, state.guideVisibility)),
  )
  if (!active || !guides.length) return null

  const Icon = shown ? Eye : EyeOff
  const toggle = () => {
    const viewer = useViewer.getState()
    viewer.setGuideVisibility(
      guides.map((guide) => guide.id),
      !shown,
    )
    if (!shown && !viewer.showGuides) viewer.setShowGuides(true)
  }
  return (
    <button
      aria-label="Plan du géomètre"
      aria-pressed={shown}
      className={`flex shrink-0 items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 font-medium text-foreground text-sm transition-colors hover:bg-accent aria-pressed:border-emerald-400/60 aria-pressed:bg-emerald-900 aria-pressed:text-white ${
        preview ? 'absolute top-16 right-4 z-40 bg-background shadow-md sm:top-4' : ''
      }`}
      onClick={toggle}
      title={`${shown ? 'Masquer' : 'Afficher'} le plan du géomètre`}
      type="button"
    >
      <Icon aria-hidden className="size-4" />
      <span className="hidden sm:inline">Plan du géomètre</span>
    </button>
  )
}
