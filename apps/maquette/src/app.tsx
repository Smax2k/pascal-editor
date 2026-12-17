import { EXPLODED_GAP } from '@pascal-app/core'
import { LiveWalkthroughController, SceneEnvironment, useViewer, Viewer } from '@pascal-app/viewer'
import {
  Box,
  Eye,
  Footprints,
  Layers,
  LayoutGrid,
  Maximize2,
  PanelTop,
  RotateCcw,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { Cadrage, VUES, type Vue } from './cadrage'
import type { Maquette } from './chargement'

type Affichage = 'maison' | 'eclatee' | string // un identifiant de niveau = coupe au-dessus
type Murs = 'up' | 'cutaway' | 'down'

const tactile = typeof window !== 'undefined' && matchMedia('(pointer: coarse)').matches

function Bouton({
  actif,
  onClick,
  children,
  titre,
}: {
  actif?: boolean
  onClick: () => void
  children: React.ReactNode
  titre?: string
}) {
  return (
    <button aria-pressed={actif} className="bouton" onClick={onClick} title={titre} type="button">
      {children}
    </button>
  )
}

export function App({ maquette }: { maquette: Maquette }) {
  const [pret, setPret] = useState(false)
  const [vue, setVue] = useState<Vue>('perspective')
  const [tour, setTour] = useState(0)
  const [affichage, setAffichage] = useState<Affichage>('maison')
  const [murs, setMurs] = useState<Murs>('up')
  const visite = useViewer((s) => s.walkthroughMode)
  const etages = maquette.niveaux.filter((n) => !n.toit)

  // Un niveau isolé se lit murs coupés : murs hauts, on verrait le dessus du plafond.
  const choisirAffichage = (a: Affichage) => {
    setAffichage(a)
    setMurs(a === 'maison' || a === 'eclatee' ? 'up' : 'cutaway')
    setTour((t) => t + 1)
  }

  // La vue éclatée écarte chaque niveau de EXPLODED_GAP : le cadrage recule d'autant.
  const emprise =
    affichage === 'eclatee'
      ? {
          ...maquette.emprise,
          hauteur: maquette.emprise.hauteur + EXPLODED_GAP * (maquette.niveaux.length - 1),
        }
      : maquette.emprise

  useEffect(() => {
    const v = useViewer.getState()
    if (affichage === 'maison' || affichage === 'eclatee') {
      v.setSelection({ buildingId: maquette.batimentId as never })
      useViewer.setState({ hideLevelsAboveSelection: false })
      v.setLevelMode(affichage === 'eclatee' ? 'exploded' : 'stacked')
    } else {
      // Niveau choisi : ceux du dessus (étage, toiture) disparaissent.
      v.setSelection({ buildingId: maquette.batimentId as never, levelId: affichage as never })
      v.setLevelMode('stacked')
      useViewer.setState({ hideLevelsAboveSelection: true })
    }
  }, [affichage, maquette.batimentId])

  useEffect(() => {
    useViewer.getState().setWallMode(murs)
  }, [murs])

  const choisirVue = (id: Vue) => {
    setVue(id)
    setTour((t) => t + 1)
  }

  const entrerVisite = () => {
    flushSync(() => useViewer.getState().setWalkthroughMode(true))
    const canvas = document.querySelector('canvas')
    const r = canvas?.requestPointerLock?.() as Promise<void> | undefined
    r?.catch(() => {})
  }

  return (
    <div className="ecran">
      <Viewer
        defaultRender={{ shading: 'rendered' }}
        onSceneReadyChange={setPret}
        renderContext="viewer"
        selectionManager="custom"
        useBvh={false}
      >
        <SceneEnvironment />
        <Cadrage actif={!visite} emprise={emprise} tour={tour} vue={vue} />
        <LiveWalkthroughController onExit={() => setTour((t) => t + 1)} />
      </Viewer>

      {!visite && (
        <>
          <header className="entete">
            <div className="titre">{maquette.nom}</div>
            <div className="sous-titre">
              {maquette.sousTitre ?? 'Maquette d’avant-projet — document non contractuel'}
            </div>
          </header>

          <nav aria-label="Niveaux" className="panneau niveaux">
            <div className="legende">
              <Layers size={14} /> Niveaux
            </div>
            <Bouton actif={affichage === 'maison'} onClick={() => choisirAffichage('maison')}>
              <Box size={15} /> Toute la maison
            </Bouton>
            {[...etages].reverse().map((n) => (
              <Bouton
                actif={affichage === n.id}
                key={n.id}
                onClick={() => choisirAffichage(n.id)}
                titre="Masque les niveaux du dessus et la toiture"
              >
                <PanelTop size={15} /> {n.nom}
              </Bouton>
            ))}
            <Bouton actif={affichage === 'eclatee'} onClick={() => choisirAffichage('eclatee')}>
              <LayoutGrid size={15} /> Vue éclatée
            </Bouton>
            <div className="legende">
              <Eye size={14} /> Murs
            </div>
            <div className="groupe">
              <Bouton actif={murs === 'up'} onClick={() => setMurs('up')}>
                Hauts
              </Bouton>
              <Bouton actif={murs === 'cutaway'} onClick={() => setMurs('cutaway')}>
                Coupés
              </Bouton>
              <Bouton actif={murs === 'down'} onClick={() => setMurs('down')}>
                Bas
              </Bouton>
            </div>
          </nav>

          <nav aria-label="Vues" className="panneau vues">
            {VUES.map((v) => (
              <Bouton actif={vue === v.id} key={v.id} onClick={() => choisirVue(v.id)}>
                {v.nom}
              </Bouton>
            ))}
            <Bouton onClick={() => choisirVue(vue)} titre="Recadrer">
              <RotateCcw size={15} />
            </Bouton>
            {!tactile && (
              <Bouton onClick={entrerVisite} titre="Se promener à hauteur d’yeux">
                <Footprints size={15} /> Visite
              </Bouton>
            )}
          </nav>

          <div className="aide">
            {tactile
              ? 'Un doigt pour tourner, deux pour zoomer et se déplacer.'
              : 'Clic gauche : tourner · clic droit : se déplacer · molette : zoomer et entrer'}
          </div>
        </>
      )}

      {visite && (
        <div className="visite">
          <Maximize2 size={15} /> Visite : flèches ou ZQSD pour avancer, souris pour regarder, Échap
          pour sortir
        </div>
      )}

      {!pret && <div className="chargement">Construction de la maquette…</div>}
    </div>
  )
}
