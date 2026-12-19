'use client'

import { assetDepuisEntreeBibliotheque, type EntreeBibliotheque } from '@pascal-app/core'
import { activateCatalogItem, triggerSFX, useEditor } from '@pascal-app/editor'
import { ImageOff, Library, Search } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { cn } from '@/lib/utils'

const sansAccents = (texte: string) =>
  texte
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

export function BibliothequePanel() {
  const [objets, setObjets] = useState<EntreeBibliotheque[]>([])
  const [etat, setEtat] = useState<'chargement' | 'pret' | 'erreur'>('chargement')
  const [categorie, setCategorie] = useState('toutes')
  const [recherche, setRecherche] = useState('')
  const selectedItem = useEditor((state) => state.selectedItem)

  useEffect(() => {
    let actif = true
    fetch('/api/bibliotheque', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((donnees: { objets?: EntreeBibliotheque[] }) => {
        if (!actif) return
        setObjets(Array.isArray(donnees.objets) ? donnees.objets : [])
        setEtat('pret')
      })
      .catch(() => {
        if (actif) setEtat('erreur')
      })
    return () => {
      actif = false
    }
  }, [])

  const categories = useMemo(() => {
    const vues = new Map<string, string>()
    for (const objet of objets) vues.set(objet.categorie, objet.categorieNom)
    return [...vues.entries()]
  }, [objets])

  const filtres = useMemo(() => {
    const termes = sansAccents(recherche.trim()).split(/\s+/).filter(Boolean)
    return objets.filter((objet) => {
      if (categorie !== 'toutes' && objet.categorie !== categorie) return false
      if (!termes.length) return true
      const texte = sansAccents(
        [objet.name, objet.categorieNom, objet.description, ...(objet.tags ?? [])].join(' '),
      )
      return termes.every((terme) => texte.includes(terme))
    })
  }, [objets, categorie, recherche])

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 flex-col gap-2 border-border/70 border-b p-2">
        <div className="flex items-center gap-1.5 rounded-lg bg-muted px-2.5 py-1.5">
          <Search aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
          <input
            aria-label="Rechercher dans la bibliothèque"
            className="min-w-0 flex-1 bg-transparent text-xs placeholder:text-muted-foreground focus:outline-none"
            onChange={(event) => setRecherche(event.target.value)}
            placeholder="Canapé, plante, lampadaire…"
            type="text"
            value={recherche}
          />
        </div>
        {categories.length > 0 && (
          <div className="flex flex-wrap gap-1">
            <button
              className={cn(
                'rounded-md px-2 py-0.5 font-medium text-xs transition-colors',
                categorie === 'toutes'
                  ? 'bg-sidebar-accent text-sidebar-accent-foreground'
                  : 'text-muted-foreground hover:bg-sidebar-accent/50 hover:text-foreground',
              )}
              onClick={() => setCategorie('toutes')}
              type="button"
            >
              Toutes
            </button>
            {categories.map(([id, nom]) => (
              <button
                className={cn(
                  'rounded-md px-2 py-0.5 font-medium text-xs transition-colors',
                  categorie === id
                    ? 'bg-sidebar-accent text-sidebar-accent-foreground'
                    : 'text-muted-foreground hover:bg-sidebar-accent/50 hover:text-foreground',
                )}
                key={id}
                onClick={() => setCategorie(id)}
                type="button"
              >
                {nom}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {etat === 'chargement' && (
          <div className="flex h-full items-center justify-center text-muted-foreground text-xs">
            Chargement de la bibliothèque…
          </div>
        )}
        {etat === 'erreur' && (
          <div className="flex h-full items-center justify-center px-4 text-center text-muted-foreground text-xs">
            Bibliothèque indisponible. Vérifier le manifeste local.
          </div>
        )}
        {etat === 'pret' && objets.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center text-muted-foreground text-xs">
            <Library aria-hidden="true" className="size-6 opacity-60" />
            <span>
              Aucun objet pour l’instant. Importer des modèles CC0 avec
              <br />
              <code className="text-[11px]">skills/bibliotheque-3d</code>.
            </span>
          </div>
        )}
        {etat === 'pret' && objets.length > 0 && filtres.length === 0 && (
          <div className="flex h-full items-center justify-center px-4 text-center text-muted-foreground text-xs">
            Aucun objet ne correspond à cette recherche.
          </div>
        )}
        {etat === 'pret' && filtres.length > 0 && (
          <div
            className="grid gap-2"
            style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(90px, 1fr))' }}
          >
            {filtres.map((objet) => {
              const selectionne = selectedItem?.id === objet.id
              return (
                <button
                  className={cn(
                    'group relative flex flex-col gap-1.5 rounded-xl p-1.5 transition-colors hover:cursor-pointer hover:bg-sidebar-accent',
                    selectionne && 'bg-sidebar-accent ring-2 ring-primary-foreground',
                  )}
                  key={objet.id}
                  onClick={() => {
                    triggerSFX('sfx:menu-click')
                    activateCatalogItem(assetDepuisEntreeBibliotheque(objet))
                  }}
                  onMouseEnter={() => triggerSFX('sfx:menu-hover')}
                  title={`${objet.name} — ${objet.provenance.auteur} (${objet.provenance.licence})`}
                  type="button"
                >
                  <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-muted">
                    {objet.thumbnail ? (
                      <img
                        alt={objet.name}
                        className="h-full w-full object-cover"
                        loading="lazy"
                        src={objet.thumbnail}
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center">
                        <ImageOff aria-hidden="true" className="size-5 text-muted-foreground" />
                      </div>
                    )}
                  </div>
                  <span className="truncate px-0.5 text-left font-medium text-[11px] text-muted-foreground group-hover:text-foreground">
                    {objet.name}
                  </span>
                </button>
              )
            })}
          </div>
        )}
      </div>

      <div className="shrink-0 border-border/70 border-t px-2.5 py-2 text-[10px] text-muted-foreground">
        Bibliothèque Villarêva · modèles CC0 · {objets.length} objet{objets.length === 1 ? '' : 's'}
      </div>
    </div>
  )
}
