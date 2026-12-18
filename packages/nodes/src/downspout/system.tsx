'use client'

import {
  type AnyNode,
  type AnyNodeId,
  affectedAutomaticDownspoutIds,
  automaticDownspoutUpdates,
  type SceneApi,
  usesAutomaticDownspoutLength,
} from '@pascal-app/core'
import { useEffect } from 'react'

export function initializeAutomaticDownspoutSync(sceneApi: SceneApi) {
  const applyChanges = sceneApi.applyChanges
  const subscribeNodes = sceneApi.subscribeNodes
  if (!(applyChanges && subscribeNodes)) return () => {}
  const automaticIds = new Set<AnyNodeId>()
  for (const node of Object.values(sceneApi.nodes())) {
    if (node.type === 'downspout' && usesAutomaticDownspoutLength(node)) {
      automaticIds.add(node.id as AnyNodeId)
    }
  }
  let syncing = false
  const apply = (nodes: Record<AnyNodeId, AnyNode>, candidateIds: Iterable<AnyNodeId>) => {
    const updates = automaticDownspoutUpdates(nodes, candidateIds)
    if (updates.length === 0) return
    syncing = true
    sceneApi.pauseHistory()
    try {
      applyChanges({ update: updates })
    } finally {
      sceneApi.resumeHistory()
      syncing = false
    }
  }
  apply(sceneApi.nodes() as Record<AnyNodeId, AnyNode>, automaticIds)
  return subscribeNodes((nodes, previous, changedIds) => {
    if (syncing) return
    for (const id of changedIds) {
      const node = nodes[id]
      if (node?.type === 'downspout' && usesAutomaticDownspoutLength(node)) automaticIds.add(id)
      else if (previous[id]?.type === 'downspout') automaticIds.delete(id)
    }
    const affected = affectedAutomaticDownspoutIds(nodes, previous, changedIds, automaticIds)
    if (affected.size > 0) apply(nodes as Record<AnyNodeId, AnyNode>, affected)
  })
}

const DownspoutSystem = ({ sceneApi }: { sceneApi: SceneApi }) => {
  useEffect(() => initializeAutomaticDownspoutSync(sceneApi), [sceneApi])
  return null
}

export default DownspoutSystem
