import { existsSync, lstatSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  catalogueBibliothequeDepuisManifeste,
  type EntreeBibliotheque,
  FICHIER_BIBLIOTHEQUE_VALIDE,
  lireManifesteBibliotheque,
} from '@pascal-app/core'

/** Dossier privé de la bibliothèque 3D Villarêva, commun à Studio et au MCP. */
export function dossierBibliotheque(): string {
  if (process.env.PASCAL_LIBRARY_DIR?.trim()) return resolve(process.env.PASCAL_LIBRARY_DIR.trim())
  const donnees = process.env.PASCAL_DATA_DIR?.trim() || join(homedir(), '.pascal/data')
  return resolve(donnees, 'bibliotheque-3d')
}

function manifesteBrut(): unknown {
  const fichier = join(dossierBibliotheque(), 'manifeste.json')
  if (!existsSync(fichier)) return null
  try {
    return JSON.parse(readFileSync(fichier, 'utf8'))
  } catch {
    return null
  }
}

export function catalogueBibliotheque(): EntreeBibliotheque[] {
  return catalogueBibliothequeDepuisManifeste(manifesteBrut())
}

const TYPES: Record<string, string> = {
  glb: 'model/gltf-binary',
  webp: 'image/webp',
  png: 'image/png',
  jpg: 'image/jpeg',
}

/**
 * Lit un fichier déclaré au manifeste (modèle GLB ou vignette), sans lien
 * symbolique ni chemin hors du dossier de l'objet.
 */
export function lireFichierBibliotheque(
  id: string,
  fichier: string,
): { octets: Buffer; type: string } | null {
  if (!/^[a-z0-9][a-z0-9-]{1,80}$/.test(id) || !FICHIER_BIBLIOTHEQUE_VALIDE.test(fichier))
    return null
  const dossier = dossierBibliotheque()
  const manifeste = lireManifesteBibliotheque(manifesteBrut())
  const objet = manifeste.objets.find((o) => o.id === id)
  if (!objet) return null
  const autorises = [objet.fichiers.modele, objet.fichiers.vignette].filter(Boolean)
  if (!autorises.includes(fichier)) return null
  const chemin = join(dossier, 'objets', id, fichier)
  try {
    if (!lstatSync(chemin).isFile()) return null
    const octets = readFileSync(chemin)
    const extension = fichier.split('.').pop()?.toLowerCase() ?? ''
    const type = TYPES[extension]
    if (!type) return null
    return { octets, type }
  } catch {
    return null
  }
}
