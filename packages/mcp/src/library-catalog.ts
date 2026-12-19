import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { catalogueBibliothequeDepuisManifeste } from '@pascal-app/core'
import type { AssetInput } from '@pascal-app/core/schema'

/** Dossier privé de la bibliothèque 3D Villarêva, aligné sur l'éditeur et Studio. */
export function dossierBibliothequePascal(): string {
  if (process.env.PASCAL_LIBRARY_DIR?.trim()) return resolve(process.env.PASCAL_LIBRARY_DIR.trim())
  const donnees = process.env.PASCAL_DATA_DIR?.trim() || join(homedir(), '.pascal/data')
  return resolve(donnees, 'bibliotheque-3d')
}

/**
 * Catalogue MCP des objets CC0 de la bibliothèque locale. Sans manifeste lisible,
 * renvoie undefined pour laisser le serveur sur son catalogue par défaut.
 */
export function chargerCatalogueBibliotheque(
  dossier = dossierBibliothequePascal(),
): AssetInput[] | undefined {
  const fichier = join(dossier, 'manifeste.json')
  if (!existsSync(fichier)) return undefined
  try {
    const manifeste = JSON.parse(readFileSync(fichier, 'utf8')) as unknown
    if (!manifeste || typeof manifeste !== 'object') return undefined
    return catalogueBibliothequeDepuisManifeste(manifeste)
  } catch {
    return undefined
  }
}
