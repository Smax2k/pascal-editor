import type { AssetInput } from '../schema'

/** Préfixe des identifiants d'objets de la bibliothèque 3D Villarêva. */
export const PREFIXE_BIBLIOTHEQUE = 'vr3d:'

export type PoseBibliotheque = 'sol' | 'mur' | 'plafond'

export type CategoriesBibliotheque = Record<string, { nom: string; pascal: string }>

/** Doit rester aligné sur skills/bibliotheque-3d/bibliotheque.mjs (Studio). */
export const CATEGORIES_BIBLIOTHEQUE: CategoriesBibliotheque = {
  salon: { nom: 'Salon', pascal: 'furniture' },
  'salle-a-manger': { nom: 'Salle à manger', pascal: 'furniture' },
  chambre: { nom: 'Chambre', pascal: 'furniture' },
  rangement: { nom: 'Rangement', pascal: 'furniture' },
  bureau: { nom: 'Bureau', pascal: 'furniture' },
  cuisine: { nom: 'Cuisine', pascal: 'kitchen' },
  'salle-de-bain': { nom: 'Salle de bain', pascal: 'bathroom' },
  electromenager: { nom: 'Électroménager', pascal: 'appliance' },
  eclairage: { nom: 'Éclairage', pascal: 'furniture' },
  chauffage: { nom: 'Chauffage et climatisation', pascal: 'appliance' },
  decoration: { nom: 'Décoration', pascal: 'furniture' },
  jardin: { nom: 'Jardin et terrasse', pascal: 'outdoor' },
  vegetation: { nom: 'Végétation', pascal: 'outdoor' },
  vehicules: { nom: 'Véhicules', pascal: 'outdoor' },
  divers: { nom: 'Divers', pascal: 'furniture' },
}

const POSES: Record<PoseBibliotheque, string> = { sol: 'floor', mur: 'wall', plafond: 'ceiling' }

export type ObjetBibliotheque = {
  id: string
  nom: string
  categorie: string
  description?: string
  tags?: string[]
  poser?: PoseBibliotheque
  hauteurSurface?: number
  fichiers: { modele: string; vignette?: string }
  sha256: string
  octets?: number
  dimensions: [number, number, number]
  triangles?: number
}

export type EntreeBibliotheque = AssetInput & {
  categorie: string
  categorieNom: string
  description: string
  triangles: number
  provenance: { fournisseur: string; auteur: string; licence: string; url: string }
}

export type ManifesteBibliotheque = { version: number; objets: ObjetBibliotheque[] }

const ID = /^[a-z0-9][a-z0-9-]{1,80}$/
const FICHIER = /^[a-zA-Z0-9._-]+$/

export const identifiantBibliotheque = (id: unknown): id is string =>
  typeof id === 'string' &&
  id.startsWith(PREFIXE_BIBLIOTHEQUE) &&
  ID.test(id.slice(PREFIXE_BIBLIOTHEQUE.length))

export const estObjetBibliotheque = (asset: { id?: unknown } | null | undefined): boolean =>
  identifiantBibliotheque(asset?.id)

export const urlFichierBibliotheque = (id: string, fichier: string): string =>
  `/api/bibliotheque/fichiers/${encodeURIComponent(id)}/${encodeURIComponent(fichier)}`

export const urlModeleBibliotheque = (id: string): string =>
  urlFichierBibliotheque(id, 'modele.glb')

function lireObjet(valeur: unknown): ObjetBibliotheque | null {
  if (!valeur || typeof valeur !== 'object') return null
  const objet = valeur as Partial<ObjetBibliotheque>
  if (typeof objet.id !== 'string' || !ID.test(objet.id)) return null
  if (typeof objet.nom !== 'string' || !objet.nom.trim()) return null
  if (typeof objet.categorie !== 'string' || !CATEGORIES_BIBLIOTHEQUE[objet.categorie]) return null
  if (!objet.fichiers || objet.fichiers.modele !== 'modele.glb') return null
  if (objet.fichiers.vignette !== undefined && !FICHIER.test(objet.fichiers.vignette)) return null
  if (typeof objet.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(objet.sha256)) return null
  if (
    !Array.isArray(objet.dimensions) ||
    objet.dimensions.length !== 3 ||
    !objet.dimensions.every((v) => typeof v === 'number' && Number.isFinite(v) && v > 0)
  )
    return null
  if (objet.poser !== undefined && !(objet.poser in POSES)) return null
  return objet as ObjetBibliotheque
}

/** Lit un manifeste de bibliothèque sans jamais lever sur une entrée isolée invalide. */
export function lireManifesteBibliotheque(valeur: unknown): ManifesteBibliotheque {
  if (!valeur || typeof valeur !== 'object') return { version: 1, objets: [] }
  const brut = valeur as { version?: unknown; objets?: unknown }
  if (brut.version !== 1 || !Array.isArray(brut.objets)) return { version: 1, objets: [] }
  const objets: ObjetBibliotheque[] = []
  const ids = new Set<string>()
  for (const entree of brut.objets) {
    const objet = lireObjet(entree)
    if (!objet || ids.has(objet.id)) continue
    ids.add(objet.id)
    objets.push(objet)
  }
  return { version: 1, objets }
}

/** Entrée de catalogue Pascal correspondant à un objet de la bibliothèque. */
export function entreeCatalogueBibliotheque(objet: ObjetBibliotheque): EntreeBibliotheque {
  const categorie = CATEGORIES_BIBLIOTHEQUE[objet.categorie] ?? CATEGORIES_BIBLIOTHEQUE.divers!
  const pose = objet.poser ?? 'sol'
  const tags = [...new Set([POSES[pose]!, objet.categorie, ...(objet.tags ?? [])])]
  const source = (objet as { source?: Record<string, unknown> }).source ?? {}
  const entree: EntreeBibliotheque = {
    id: `${PREFIXE_BIBLIOTHEQUE}${objet.id}`,
    category: categorie.pascal,
    name: objet.nom,
    tags,
    thumbnail: objet.fichiers.vignette
      ? urlFichierBibliotheque(objet.id, objet.fichiers.vignette)
      : '',
    src: urlModeleBibliotheque(objet.id),
    dimensions: [...objet.dimensions] as [number, number, number],
    offset: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    categorie: objet.categorie,
    categorieNom: categorie.nom,
    description: objet.description ?? '',
    triangles: objet.triangles ?? 0,
    provenance: {
      fournisseur: String(source.fournisseur ?? ''),
      auteur: String(source.auteur ?? ''),
      licence: String(source.licence ?? ''),
      url: String(source.url ?? ''),
    },
  }
  if (pose === 'mur') entree.attachTo = 'wall-side'
  if (pose === 'plafond') entree.attachTo = 'ceiling'
  if (typeof objet.hauteurSurface === 'number' && objet.hauteurSurface > 0)
    entree.surface = { height: objet.hauteurSurface }
  return entree
}

export function catalogueBibliothequeDepuisManifeste(valeur: unknown): EntreeBibliotheque[] {
  return lireManifesteBibliotheque(valeur).objets.map(entreeCatalogueBibliotheque)
}

/** Champs strictement nécessaires au placement d'un objet dans une scène Pascal. */
export function assetDepuisEntreeBibliotheque(entree: EntreeBibliotheque): AssetInput {
  const asset: AssetInput = {
    id: entree.id,
    category: entree.category,
    name: entree.name,
    tags: entree.tags,
    thumbnail: entree.thumbnail ?? '',
    src: entree.src,
    dimensions: entree.dimensions,
    offset: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
  }
  if (entree.attachTo) asset.attachTo = entree.attachTo
  if (entree.surface) asset.surface = entree.surface
  return asset
}

export { FICHIER as FICHIER_BIBLIOTHEQUE_VALIDE }
