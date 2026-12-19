import { refuse } from '../agent-tools/refusal'
import { type AnyNode, isDefaultDownspoutNode, isDefaultGutterNode } from '../schema'
import {
  isDerivedNode,
  manualSurfaceHoles,
  reconcilerOwnedFields,
} from '../store/derived-node-guard'
import { planOwnedFloorOpenings } from '../systems/owned-floor-openings'
import type { SceneChanges, SceneNodes } from './types'

const equal = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((value, index) => equal(value, b[index]))
  if (record(a) && record(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)])
    return [...keys].every((key) => equal(a[key], b[key]))
  }
  return false
}
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

/** What a script's compile produced, against what was asked of it (`GeometryScriptSource`). */
const COMPILE_OUTPUTS = ['artifact', 'manifest', 'images', 'inputs']
const scriptSource = (value: unknown): value is Record<string, unknown> =>
  record(value) && value.kind === 'script' && typeof value.script === 'string'
const intent = (source: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(source).filter(([key]) => !COMPILE_OUTPUTS.includes(key)))

/**
 * Between conversions Pascal rebuilds what it derives: the reconciler a derived surface's outline,
 * holes and openings, a script's compile on its new outline, the order of children. None of it is
 * a person's edit, so none of it may refuse the design's next revision; a person's cut-out in a
 * derived surface (`personView`), and any script code or params they changed, still are.
 */
const reconcilerOwned = (current: AnyNode) =>
  new Set<string>(isDerivedNode(current) ? reconcilerOwnedFields(current) : [])

/**
 * A derived surface's holes never follow the design: the host's reconciler re-cuts the room ones
 * from the walls the revision did change and re-applies a person's, while its guard refuses a room
 * hole written by anyone else (the outline it strips silently).
 */
const SURFACE_HOLES = new Set(['holes', 'holeMetadata'])

/**
 * What the opening planner (`planOwnedFloorOpenings`) writes on an opening a stair or an elevator
 * cuts through a slab or ceiling: the outline, the surface it is drawn on (the first the outline
 * crosses: a margin or a rebuilt plate moves it) and the cuts it keeps per surface, all read from
 * the owner and the surfaces. Nothing a person draws lives there: an opening drawn by hand has no
 * surface (the planner moves it with its owner's pose) and stays an edit like any other node.
 */
const OWNER_CUT = ['polygon', 'surfaceId', 'legacyPlateCuts', 'legacyCeilingCuts']

const ownerCut = (node: AnyNode | undefined, scene: SceneNodes) =>
  node?.type === 'floor-opening' &&
  (node.source === 'stair' || node.source === 'elevator') &&
  !!node.ownerId &&
  !!node.surfaceId &&
  scene[node.ownerId as keyof SceneNodes]?.type === node.source

const sameOwner = (a: AnyNode, b: AnyNode) =>
  a.type === 'floor-opening' &&
  b.type === 'floor-opening' &&
  a.source === b.source &&
  a.ownerId === b.ownerId

/**
 * The owner cuts whose outline in the current scene is the planner's own: the planner, run on that
 * scene, neither rewrites nor drops them. One it would change was reshaped by hand (or is stale):
 * it is compared as an edit.
 */
function plannedOwnerCuts(current: SceneNodes) {
  const cuts = Object.values(current).filter((node) => ownerCut(node, current))
  if (!cuts.length) return new Set<string>()
  const pending = new Set(
    planOwnedFloorOpenings(current as Record<string, AnyNode>).flatMap((patch) =>
      patch.op === 'create' ? [] : [patch.id as string],
    ),
  )
  return new Set(cuts.map((node) => node.id).filter((id) => !pending.has(id)))
}

/** A value as a person edits it: every script in it without its compile. */
const asEdited = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(asEdited)
  if (!record(value)) return value
  const kept = scriptSource(value) ? intent(value) : value
  return Object.fromEntries(Object.entries(kept).map(([key, entry]) => [key, asEdited(entry)]))
}

/**
 * A node as a person edits it: without what Pascal derives on it, its children in any order, and
 * on a derived surface the holes they cut themselves.
 */
function personView(node: AnyNode, owned: ReadonlySet<string>) {
  const view = asEdited(
    Object.fromEntries(Object.entries(node).filter(([key]) => !owned.has(key))),
  ) as Record<string, unknown>
  if (Array.isArray(view.children)) view.children = [...view.children].sort()
  if (isDerivedNode(node)) view.manualHoles = manualSurfaceHoles(node)
  return view
}

function merged(base: unknown, current: unknown, next: unknown, path: string): unknown {
  if (equal(base, next) || equal(current, next)) return current
  // A side that changed nothing but compiles has changed nothing: a compile follows its code.
  if (equal(asEdited(base), asEdited(current))) return next
  if (equal(asEdited(base), asEdited(next))) return current
  if (scriptSource(base) && scriptSource(current) && scriptSource(next)) {
    if (equal(intent(current), intent(next))) return next
    refuse(
      'authored_edit_conflict',
      `Both the design and the current scene changed the script at ${path}. Preserve the current edit and resolve this change explicitly.`,
      { path, mutationApplied: false },
    )
  }
  if (record(base) && record(current) && record(next)) {
    const result: Record<string, unknown> = {}
    for (const key of new Set([
      ...Object.keys(base),
      ...Object.keys(current),
      ...Object.keys(next),
    ])) {
      const value = merged(base[key], current[key], next[key], `${path}.${key}`)
      if (value !== undefined) result[key] = value
    }
    return result
  }
  if (
    path.endsWith('.children') &&
    Array.isArray(base) &&
    Array.isArray(current) &&
    Array.isArray(next)
  ) {
    return [
      ...new Set([
        ...current.filter((id) => !base.includes(id) || next.includes(id)),
        ...next.filter((id) => !base.includes(id)),
      ]),
    ]
  }
  refuse(
    'authored_edit_conflict',
    `Both the design and the current scene changed ${path}. Preserve the current edit and resolve this change explicitly.`,
    { path, mutationApplied: false },
  )
}

const SLAB_FACES_FROM_SIDE = ['edge', 'riser', 'underside']

/**
 * A baseline as the scene loads it. A baseline is the node as written, before load: on load,
 * migrateSlabSlots (floor-plate-migration) gives a slab with a side finish its edge, riser and
 * underside where they are missing, the side's own finish. Only a face the current scene holds
 * as that exact copy is discounted: a face painted otherwise, or given while the baseline had it,
 * stays an edit, and a scene not loaded since keeps the baseline as written.
 */
function asLoaded(node: AnyNode | undefined, now: AnyNode | undefined) {
  if (node?.type !== 'slab' || now?.type !== 'slab' || !node.slots?.side) return node
  const missing = SLAB_FACES_FROM_SIDE.filter(
    (key) => node.slots![key] === undefined && now.slots?.[key] === node.slots!.side,
  )
  if (!missing.length) return node
  return {
    ...node,
    slots: { ...node.slots, ...Object.fromEntries(missing.map((key) => [key, node.slots!.side])) },
  } as AnyNode
}

/** Apply a design delta against its last candidate, preserving edits made since that candidate. */
export function authoredSceneChanges(
  current: SceneNodes,
  base: SceneNodes,
  next: SceneNodes,
): SceneChanges {
  const create: NonNullable<SceneChanges['create']> = []
  const update: NonNullable<SceneChanges['update']> = []
  const remove: string[] = []
  const effective: Record<string, AnyNode> = { ...current }
  const planned = plannedOwnerCuts(current)
  /** Owner cuts whose outline the merge left to the planner, re-cut below from the merged owner. */
  const recut = new Map<string, string>()
  for (const id of new Set([...Object.keys(base), ...Object.keys(next)])) {
    const now = current[id]
    // Only a node the scene holds was loaded since its baseline.
    const old = asLoaded(base[id], now)
    const desired = next[id]
    if (!old) {
      if (!desired) continue
      if (now) {
        if (!equal(now, desired))
          refuse('authored_id_conflict', `Node ${id} already belongs to existing work.`, {
            mutationApplied: false,
          })
        continue
      }
      create.push({ node: desired, parentId: desired.parentId ?? undefined })
      effective[id] = desired
    } else if (!now) {
      // A person's deletion wins over regeneration, including a same-payload replay.
      delete effective[id]
    } else if (!desired) {
      const owned = reconcilerOwned(now)
      // On load, migrateRoofSurfaceMaterials fills a missing edge from the
      // wall. Only discount that exact copy; a repainted edge or wall stays
      // part of the comparison that protects an edited roof from deletion.
      if (
        old.type === 'roof' &&
        now.type === 'roof' &&
        old.edgeMaterialPreset === undefined &&
        old.edgeMaterial === undefined &&
        old.wallMaterialPreset !== undefined &&
        now.edgeMaterialPreset === old.wallMaterialPreset
      ) {
        owned.add('edgeMaterialPreset')
      }
      // Roof accessories are generated after the candidate reaches the store.
      // They follow a removed segment through its subtree delete. A manually
      // added child (or a run taken over by hand) still blocks that deletion.
      if (
        now.type === 'roof-segment' &&
        old.type === 'roof-segment' &&
        old.metadata?.rainwaterLanding === true
      ) {
        const generated = now.children.filter((childId) => {
          const child = current[childId]
          if (!child || child.parentId !== id) return false
          if (child.type !== 'gutter' && child.type !== 'downspout') return false
          if (
            child.material ||
            child.materialPreset !== 'preset-white' ||
            Object.values(child.slots ?? {}).some((ref) => ref !== old.metadata?.rainwaterColor)
          )
            return false
          if (isDefaultGutterNode(child, now.id))
            return !(child.outlets ?? []).some((o) => !o.generatedBy)
          if (!isDefaultDownspoutNode(child) || child.lengthMode === 'manual') return false
          return !!child.gutterId && isDefaultGutterNode(current[child.gutterId], now.id)
        })
        if (generated.length === now.children.length && !old.children.length) {
          owned.add('children')
          for (const childId of generated) delete effective[childId]
        }
      }
      // An opening that leaves with what cuts it: what the planner wrote on it is not an edit.
      if (planned.has(id) && sameOwner(old, now)) for (const key of OWNER_CUT) owned.add(key)
      if (!equal(personView(now, owned), personView(old, owned)))
        refuse(
          'authored_edit_conflict',
          `Node ${id} was edited after conversion and cannot be removed by regeneration.`,
          { mutationApplied: false },
        )
      remove.push(id)
      delete effective[id]
    } else {
      const owned = reconcilerOwned(now)
      if (
        // The same owner throughout; the surface may move (a margin, a plate the design rebuilds):
        // `planned` tells the planner's surface from one a person picked.
        planned.has(id) &&
        sameOwner(old, now) &&
        sameOwner(desired, now) &&
        ownerCut(desired, next)
      ) {
        for (const key of OWNER_CUT) owned.add(key)
        recut.set(id, (now as { ownerId: string }).ownerId)
      }
      const value = Object.fromEntries(
        [...new Set([...Object.keys(old), ...Object.keys(now), ...Object.keys(desired)])].flatMap(
          (key) => {
            const [b, c, n] = [old, now, desired].map(
              (node) => (node as Record<string, unknown>)[key],
            )
            // Older conversions applied trim colours after writing the roof.
            // Keep a different, hand-painted finish on first adoption, including
            // a role cleared on the segment to show a painted parent instead.
            if (
              old.type === 'roof-segment' &&
              now.type === 'roof-segment' &&
              desired.type === 'roof-segment' &&
              !old.metadata?.covering &&
              now.metadata?.covering &&
              desired.metadata?.covering &&
              key.endsWith('MaterialPreset') &&
              b === undefined &&
              n !== undefined
            ) {
              return c === undefined ? [] : [[key, c]]
            }
            // What the reconciler owns follows the design where it changed, else stays as derived.
            const entry = owned.has(key)
              ? SURFACE_HOLES.has(key) || equal(b, n)
                ? c
                : n
              : merged(b, c, n, `${id}.${key}`)
            return entry === undefined ? [] : [[key, entry]]
          },
        ),
      ) as AnyNode
      // The joint pattern belongs to the design's paint. A previous conversion
      // may predate patterns: never add one over a finish changed by hand.
      if (
        old.type === 'zone' &&
        now.type === 'zone' &&
        value.type === 'zone' &&
        value.floor?.pattern &&
        now.floor?.finish !== old.floor?.finish &&
        value.floor.finish === now.floor?.finish &&
        value.floor.pattern !== now.floor?.pattern
      ) {
        const { pattern: _, ...floor } = value.floor
        value.floor = now.floor?.pattern ? { ...floor, pattern: now.floor.pattern } : floor
      }
      effective[id] = value
      if (!equal(now, value)) {
        const data: Record<string, unknown> = {}
        for (const key of new Set([...Object.keys(now), ...Object.keys(value)])) {
          if (
            !equal((now as Record<string, unknown>)[key], (value as Record<string, unknown>)[key])
          )
            data[key] = (value as Record<string, unknown>)[key]
        }
        update.push({ id, data: data as Partial<AnyNode> })
      }
    }
  }
  if (recut.size) {
    // The merged owner (its pose from the design, its margin as the person left it) gives the
    // outline: what the planner writes on these openings, and only that, joins the changes.
    const patches = planOwnedFloorOpenings(effective, { ownerIds: new Set(recut.values()) })
    for (const patch of patches) {
      const id = patch.op === 'create' ? patch.node.id : patch.id
      if (!recut.has(id)) continue
      if (patch.op !== 'update' || Object.keys(patch.data).some((key) => !OWNER_CUT.includes(key)))
        refuse(
          'authored_edit_conflict',
          `The opening ${id} could not be re-cut from its owner. Preserve the current scene and resolve this change explicitly.`,
          { path: id, mutationApplied: false },
        )
      effective[id] = { ...effective[id]!, ...patch.data } as AnyNode
      const entry = update.find((change) => change.id === id)
      const now = current[id] as Record<string, unknown>
      const data = entry?.data ?? ({} as Record<string, unknown>)
      for (const [key, value] of Object.entries(patch.data)) {
        if (equal(now[key], value)) delete (data as Record<string, unknown>)[key]
        else (data as Record<string, unknown>)[key] = value
      }
      if (!entry && Object.keys(data).length) update.push({ id, data: data as Partial<AnyNode> })
    }
  }
  for (const node of Object.values(effective)) {
    if (node.parentId && !effective[node.parentId])
      refuse(
        'authored_edit_conflict',
        `Removing ${node.parentId} would discard or orphan ${node.id}. Preserve the current hierarchy.`,
        { mutationApplied: false },
      )
  }
  return { create, update, delete: remove }
}
