import {
  type AnyNode,
  type AnyNodeId,
  type BlockNode,
  createBoxBlockTopology,
  sha256Hex,
} from '@pascal-app/core'

const origine = 'plan-maison-3d:soubassement'
type Graphe = Record<AnyNodeId, AnyNode>

// L'ordre des clés peut varier dans l'export. Refuser toute propriété ajoutée
// (liaison à un support, métadonnées de retouche, etc.) ainsi que toute omission.
function identique(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const cles = Object.keys(b)
  return (
    Object.keys(a).length === cles.length &&
    cles.every((k) => Object.hasOwn(a, k) && identique(Reflect.get(a, k), Reflect.get(b, k)))
  )
}

// Les anciens solides Pascal numérotaient les arêtes dans l'ordre de parcours
// des faces. Le nom seul ne suffit pas à reconnaître un bloc resté intact.
function boite(x: number, h: number, z: number) {
  const { vertices, faces } = createBoxBlockTopology(x, h, z)
  const edges = new Map<string, { id: string; vertexIds: string[] }>()
  for (const [i, face] of faces.entries()) {
    face.id = `f${i}`
    const ids = face.vertexIds
    for (const [j, v] of ids.entries()) {
      const vertexIds = [v, ids[(j + 1) % ids.length]].sort()
      const id = `e${vertexIds.join('-')}`
      edges.set(id, { id, vertexIds })
    }
  }
  return { vertices, faces, edges: [...edges.values()] }
}

// Les premiers exports incluaient déjà les 5 cm de la dalle de marche dans
// la pose des deux blocs. La grille spatiale les ajoute à nouveau au rendu.
// Reconnaissance stricte du couple historique de 20 + 7 cm, en lecture seule.
export async function ancienPlancher(nodes: Graphe): Promise<Graphe> {
  const tous = Object.values(nodes)
  const blocs = tous.filter(
    (n): n is BlockNode => n.type === 'block' && n.metadata?.generatedBy === origine,
  )
  const chape = blocs.find((n) => n.name === 'Chape et sol')
  if (!chape?.parentId || chape.position?.[1] !== -0.07) return nodes
  const rdc = nodes[chape.parentId as AnyNodeId]
  if (rdc?.type !== 'level' || rdc.level !== 0 || rdc.baseElevation !== 0 || !rdc.parentId)
    return nodes
  const batiment = nodes[rdc.parentId as AnyNodeId]
  if (batiment?.type !== 'building' || batiment.position[1] !== -0.05) return nodes
  const dalles = tous.filter((n) => n.type === 'slab' && n.parentId === rdc.id)
  const dalle = dalles[0]
  if (
    dalles.length !== 1 ||
    dalle?.type !== 'slab' ||
    dalle.plateRole !== 'base' ||
    !dalle.visible ||
    !dalle.autoFromWalls ||
    dalle.support ||
    dalle.holes?.length ||
    dalle.elevation !== 0.05 ||
    dalle.thickness !== 0.05
  )
    return nodes
  const [x, z] = dalle.polygon[2] ?? []
  if (
    !(x > 0 && z > 0) ||
    !identique(dalle.polygon, [
      [0, 0],
      [x, 0],
      [x, z],
      [0, z],
    ])
  )
    return nodes
  const cle = `${origine}/${batiment.id}/vide`
  const empreinte = async (nom: string) =>
    (await sha256Hex(new TextEncoder().encode(nom))).slice(0, 16)
  const vs = nodes[`level_${await empreinte(cle)}`]
  if (
    vs?.type !== 'level' ||
    vs.level !== -1 ||
    vs.parentId !== batiment.id ||
    vs.metadata?.generatedBy !== origine ||
    vs.name !== 'Vide sanitaire'
  )
    return nodes
  const plancher = blocs.find((n) => n.name === 'Plancher bas' && n.parentId === rdc.id)
  if (!plancher || blocs.filter((n) => n.parentId === rdc.id).length !== 2) return nodes
  for (const [bloc, name, y, h, body] of [
    [plancher, 'Plancher bas', -0.27, 0.2, '#bdb9b1'],
    [chape, 'Chape et sol', -0.07, 0.07, '#d4cfc5'],
  ] as const) {
    const id = `block_${await empreinte(`${cle}/${name}`)}`
    if (
      nodes[bloc.id] !== bloc ||
      !rdc.children.includes(bloc.id) ||
      !identique(bloc, {
        object: 'node',
        type: 'block',
        id,
        name,
        parentId: rdc.id,
        visible: true,
        metadata: { generatedBy: origine },
        children: [],
        position: [x / 2, y, z / 2],
        rotation: 0,
        topology: boite(x, h, z),
        slots: { body },
        slotNames: { body: name },
      })
    )
      return nodes
  }
  return {
    ...nodes,
    [plancher.id]: { ...plancher, position: [x / 2, -0.32, z / 2] },
    [chape.id]: { ...chape, position: [x / 2, -0.12, z / 2] },
  }
}
