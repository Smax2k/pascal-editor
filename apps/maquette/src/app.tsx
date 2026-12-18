import { EXPLODED_GAP, useScene } from '@pascal-app/core'
import {
  holdViewerFrames,
  LiveWalkthroughController,
  SceneEnvironment,
  useViewer,
  Viewer,
} from '@pascal-app/viewer'
import { useBelowGrade, useGroundWindowBox } from '@pascal-app/viewer/ui'
import {
  Box,
  Map as Carte,
  ChevronDown,
  Eye,
  Footprints,
  Layers,
  LayoutGrid,
  Mountain,
  PanelTop,
  RotateCcw,
  Ruler,
  Tags,
} from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Cadrage, VUES, type Vue } from './cadrage'
import type { Maquette } from './chargement'
import { Construction } from './construction'
import { Coupe } from './coupe'
import { useEclairage } from './eclairage'
import { Hauteurs, hauteursFacade, PositionHauteurs } from './hauteurs'
import { departVisite, piecesDuNiveau } from './pieces'
import { estFacade, profilSol } from './profil'
import { ProjectionSol } from './projection-sol'
import { PositionReperes, Reperes } from './reperes'
import { PositionSurfaces, Surfaces } from './surfaces'
import { cote, type Sol } from './terrain'
import { Visite } from './visite'

type Affichage = 'maison' | 'eclatee' | string // un identifiant de niveau = coupe au-dessus
type HauteurCoupe = 1.2 | 0.3 | null

const tactile = typeof window !== 'undefined' && matchMedia('(pointer: coarse)').matches
// Téléphone (portrait ou paysage) : panneaux repliés pour laisser voir la maquette.
const REQUETE_COMPACT = '(max-width: 640px), (max-height: 500px)'

function useCompact() {
  const [compact, setCompact] = useState(() => matchMedia(REQUETE_COMPACT).matches)
  useEffect(() => {
    const m = matchMedia(REQUETE_COMPACT)
    const suivre = () => setCompact(m.matches)
    m.addEventListener('change', suivre)
    return () => m.removeEventListener('change', suivre)
  }, [])
  return compact
}

function Bouton({
  actif,
  onClick,
  niveau,
  children,
  titre,
}: {
  actif?: boolean
  onClick: () => void
  niveau?: string
  children: React.ReactNode
  titre?: string
}) {
  return (
    <button
      aria-pressed={actif}
      className="bouton"
      data-niveau={niveau}
      onClick={onClick}
      title={titre}
      type="button"
    >
      {children}
    </button>
  )
}

export function App({ maquette }: { maquette: Maquette }) {
  const [pret, setPret] = useState(false)
  const [erreur, setErreur] = useState(false)
  const logiciel = useViewer((s) => s.softwareRenderer)
  const [vue, setVue] = useState<Vue>('perspective')
  const [tour, setTour] = useState(0)
  const [tourCadre, setTourCadre] = useState(-1)
  const [affichage, setAffichage] = useState<Affichage>('maison')
  const [coupe, setCoupe] = useState<HauteurCoupe>(1.2)
  const [surfaces, setSurfaces] = useState(true)
  const [cotes, setCotes] = useState(false)
  const { terrain, parcelle, niveaux } = maquette
  const [sol, setSol] = useState<Sol>(terrain?.initial ?? 'TN')
  const reperes = useRef<HTMLDivElement>(null)
  const etiquettes = useRef<HTMLDivElement>(null)
  const trace = useRef<SVGPathElement>(null)
  const comparaison = useRef<SVGPathElement>(null)
  const reperesHauteurs = useRef<HTMLDivElement>(null)
  const visite = useViewer((s) => s.walkthroughMode)
  const occupe = !pret || (!visite && tourCadre !== tour)
  // En rendu à la demande, une seule trame logicielle peut dépasser la
  // fenêtre de réveil d'invalidate(). Garder le moteur actif jusqu'au dernier
  // cadrage ET à la fin de la construction (chargement ou changement de sol).
  useLayoutEffect(() => {
    if (occupe && !erreur) return holdViewerFrames('maquette')
  }, [occupe, erreur])
  const etages = niveaux.filter((n) => !n.toit)
  const niveau = etages.find((n) => n.id === affichage)
  const sousSol = niveau != null && niveau.index < 0
  const sectionnable = niveau && !sousSol && !visite && (vue === 'perspective' || vue === 'dessus')
  const altitude = sectionnable && coupe !== null ? niveau.sol + coupe : null
  const sansTerrain =
    !visite && (sousSol || (affichage === 'eclatee' && niveaux.some((n) => n.index < 0)))
  const voirReperes = !visite && vue === 'parcelle' && terrain && !sansTerrain
  const nodes = useScene((s) => s.nodes)
  const eclairage = useEclairage(logiciel, vue, !!niveau, visite)
  const niveauVisite = niveau ?? (visite ? etages.find((n) => n.index === 0) : undefined)
  const pieces = useMemo(
    () => (niveauVisite ? piecesDuNiveau(nodes, niveauVisite) : []),
    [nodes, niveauVisite],
  )
  const depart = useMemo(() => (visite ? departVisite(pieces) : null), [visite, pieces])
  const plan = !visite && vue === 'dessus' && pieces.length > 0
  const profil = useMemo(
    () =>
      !visite && !sansTerrain && estFacade(vue) ? profilSol(nodes, vue, maquette.emprise) : null,
    [nodes, visite, sansTerrain, vue, maquette.emprise],
  )
  const intervalle = voirReperes ? terrain.intervalle : undefined
  const masquerSol = sansTerrain || profil !== null
  useBelowGrade(!masquerSol)
  useGroundWindowBox(!masquerSol && !!niveau)
  const compact = useCompact()
  const [panneauOuvert, setPanneauOuvert] = useState(!compact)
  const hauteurs = useMemo(
    () => (profil && affichage === 'maison' ? hauteursFacade(nodes, niveaux) : []),
    [profil, affichage, nodes, niveaux],
  )
  const voirCotes = cotes && hauteurs.length > 1 && !(compact && panneauOuvert)
  const autreProfil = useMemo(() => {
    const autre = voirCotes && terrain?.autre(sol)
    return autre && estFacade(vue) ? profilSol(nodes, vue, maquette.emprise, autre) : null
  }, [voirCotes, terrain, sol, vue, nodes, maquette.emprise])
  const [aideVue, setAideVue] = useState(true)
  useEffect(() => setPanneauOuvert(!compact), [compact])

  const basculerPanneau = () => {
    setPanneauOuvert((ouvert) => !ouvert)
    setTour((t) => t + 1)
  }

  // L'aide s'efface au premier geste sur la maquette.
  useEffect(() => {
    if (!aideVue) return
    const masquer = (e: PointerEvent) => {
      if ((e.target as Element | null)?.tagName === 'CANVAS') setAideVue(false)
    }
    window.addEventListener('pointerdown', masquer)
    return () => window.removeEventListener('pointerdown', masquer)
  }, [aideVue])

  const libelleAffichage =
    affichage === 'maison'
      ? 'Toute la maison'
      : affichage === 'eclatee'
        ? 'Vue éclatée'
        : (etages.find((n) => n.id === affichage)?.nom ?? 'Niveau')

  // La coupe traverse ensemble les murs, menuiseries, meubles et escaliers.
  const choisirAffichage = (a: Affichage) => {
    if (compact) setPanneauOuvert(false)
    setAideVue(false)
    setAffichage(a)
    if (vue === 'parcelle' && a !== 'maison') setVue('perspective')
    setCoupe(1.2)
    setTour((t) => t + 1)
  }

  // Les indices négatifs s'écartent sous le RDC. Le plan du niveau seul
  // reste centré sur son volume quand les niveaux supérieurs disparaissent.
  const emprise = useMemo(() => {
    if (vue === 'parcelle' && parcelle) return parcelle
    const e = maquette.emprise
    if (affichage === 'eclatee' && niveaux.length)
      return {
        ...e,
        bas: Math.min(...niveaux.map((n) => n.bas + EXPLODED_GAP * n.index)),
        haut: Math.max(...niveaux.map((n) => n.haut + EXPLODED_GAP * n.index)),
      }
    if (niveau) return { ...e, bas: sousSol ? niveau.bas : 0, haut: altitude ?? niveau.haut }
    return {
      ...e,
      bas: terrain ? Math.min(0, ...terrain.reperes.flatMap((p) => [p.TN ?? 0, p.TF ?? 0])) : 0,
    }
  }, [maquette, affichage, vue, niveau, niveaux, sousSol, parcelle, terrain, altitude])

  useEffect(() => {
    useViewer.setState({
      groundPresentation: {
        parcel: '#a0af83',
        surroundings: '#c2c6af',
        boundary: '#52614d',
        hidden: masquerSol,
        // Le choix du vide sanitaire masque déjà le sol en entier.
        // La découpe permanente sous la maison reste active.
        excavation: false,
        contours: intervalle ? { interval: intervalle, datum: terrain?.zeroNGF ?? 0 } : undefined,
      },
    })
    return () => {
      useViewer.setState({ groundPresentation: undefined })
    }
  }, [masquerSol, intervalle, terrain?.zeroNGF])

  useEffect(() => {
    const v = useViewer.getState()
    if (visite || affichage === 'maison' || affichage === 'eclatee') {
      v.setSelection({ buildingId: maquette.batimentId as never })
      useViewer.setState({ hideLevelsAboveSelection: false })
      v.setLevelMode(!visite && affichage === 'eclatee' ? 'exploded' : 'stacked')
    } else {
      // Niveau choisi : ceux du dessus (étage, toiture) disparaissent.
      v.setSelection({ buildingId: maquette.batimentId as never, levelId: affichage as never })
      v.setLevelMode('stacked')
      useViewer.setState({ hideLevelsAboveSelection: true })
    }
  }, [affichage, maquette.batimentId, visite])

  useEffect(() => {
    useViewer
      .getState()
      .setCameraMode(visite || vue === 'perspective' ? 'perspective' : 'orthographic')
  }, [vue, visite])

  const choisirVue = (id: Vue) => {
    setAideVue(false)
    if (compact) setPanneauOuvert(false)
    if (id === 'parcelle') setAffichage('maison')
    setVue(id)
    setTour((t) => t + 1)
  }

  const choisirCoupe = (hauteur: HauteurCoupe) => {
    setCoupe(hauteur)
    if (compact) setPanneauOuvert(false)
    setTour((t) => t + 1)
  }

  const basculerSurfaces = () => {
    setSurfaces((s) => !s)
    if (compact && panneauOuvert) basculerPanneau()
  }

  const basculerCotes = () => {
    setCotes((afficher) => !afficher)
    if (compact) setPanneauOuvert(false)
    setTour((t) => t + 1)
  }

  const choisirSol = (s: Sol) => {
    if (terrain?.double && s !== sol) {
      setPret(false)
      terrain.choisir(s)
      setSol(s)
    }
    if (compact && panneauOuvert) basculerPanneau()
  }

  const entrerVisite = () => {
    useViewer.getState().setWalkthroughInputMode(tactile ? 'touch' : 'desktop')
    flushSync(() => useViewer.getState().setWalkthroughMode(true))
    if (tactile) return
    const canvas = document.querySelector('canvas')
    const r = canvas?.requestPointerLock?.() as Promise<void> | undefined
    r?.catch(() => {})
  }

  const recadrer = () => setTour((t) => t + 1)

  if (erreur)
    return (
      <div className="erreur" role="alert">
        <strong>La maquette n’a pas pu être dessinée.</strong>
        <button className="bouton" onClick={() => location.reload()} type="button">
          Réessayer
        </button>
      </div>
    )

  return (
    <div aria-busy={occupe} className="ecran">
      <Viewer
        daylight={false}
        defaultRender={{ shading: 'rendered' }}
        disablePostFx={logiciel}
        stableProjection
        presentation={eclairage}
        onRenderError={() => setErreur(true)}
        onSceneReadyChange={setPret}
        sceneReadyKey={sol}
        sceneReadyMaxWaitMs={15_000}
        renderContext="viewer"
        renderMode={visite ? 'continuous' : 'on-demand'}
        selectionManager="custom"
        useBvh={false}
      >
        <Construction key={sol} />
        {!logiciel && <SceneEnvironment />}
        <Cadrage
          actif={!visite}
          emprise={emprise}
          interieur={!!niveau}
          panneauOuvert={panneauOuvert}
          tour={tour}
          vue={vue}
          onCadre={setTourCadre}
        />
        {niveau && altitude != null && <Coupe niveau={niveau} altitude={altitude} />}
        {profil && <ProjectionSol ligne={profil} trace={trace} />}
        {autreProfil && <ProjectionSol ligne={autreProfil} trace={comparaison} remplir={false} />}
        {voirCotes && (
          <PositionHauteurs
            conteneur={reperesHauteurs}
            hauteurs={hauteurs}
            cadre={maquette.emprise}
          />
        )}
        {voirReperes && <PositionReperes conteneur={reperes} />}
        {plan && surfaces && <PositionSurfaces conteneur={etiquettes} pieces={pieces} />}
        <LiveWalkthroughController startAt={depart} onExit={recadrer} />
      </Viewer>

      {!visite && (
        <>
          {profil && (
            <svg aria-hidden="true" className="profil-sol" data-sol={terrain ? sol : 'plat'}>
              <path ref={trace} />
              {autreProfil && <path className="autre-sol" ref={comparaison} />}
            </svg>
          )}
          {voirCotes && <Hauteurs conteneur={reperesHauteurs} hauteurs={hauteurs} />}
          {voirReperes && <Reperes conteneur={reperes} terrain={terrain} sol={sol} />}
          {plan && surfaces && <Surfaces conteneur={etiquettes} pieces={pieces} />}
          {voirReperes && !(compact && panneauOuvert) && (
            <div className="cartouche-sol" data-sol={sol}>
              <strong>{sol === 'TN' ? 'Sol naturel' : 'Sol fini'}</strong>
              {terrain.zeroNGF == null ? ' · m / RDC' : ' · m NGF'}
              {intervalle && (
                <span>
                  Courbes :{' '}
                  {intervalle < 1
                    ? `${Math.round(intervalle * 100)} cm`
                    : `${intervalle.toLocaleString('fr-FR')} m`}
                </span>
              )}
            </div>
          )}
          {autreProfil && (
            <div className="cartouche-sol comparaison" data-sol={sol}>
              <strong>{sol === 'TF' ? 'Terrain fini' : 'Terrain naturel'}</strong>
              <span>{sol === 'TF' ? 'Terrain naturel' : 'Terrain fini'}</span>
            </div>
          )}
          <header className="entete">
            <div className="titre">{maquette.nom}</div>
            <div className="sous-titre">
              {maquette.sousTitre ?? 'Maquette d’avant-projet — document non contractuel'}
            </div>
          </header>

          <nav
            aria-label="Niveaux"
            className="panneau niveaux"
            data-ouvert={panneauOuvert}
            inert={!pret}
          >
            <button
              aria-expanded={panneauOuvert}
              className="bouton bascule"
              onClick={basculerPanneau}
              type="button"
            >
              <Layers size={15} />
              <span className="bascule-texte">
                {panneauOuvert ? 'Niveaux' : voirReperes ? 'Terrain' : libelleAffichage}
                {!panneauOuvert && altitude != null && (
                  <span className="discret"> · coupe {coupe === 1.2 ? '1,20' : '0,30'} m</span>
                )}
              </span>
              <ChevronDown className="chevron" size={15} />
            </button>
            {panneauOuvert && (
              <div className="contenu">
                <Bouton actif={affichage === 'maison'} onClick={() => choisirAffichage('maison')}>
                  <Box size={15} /> Toute la maison
                </Bouton>
                {[...etages].reverse().map((n) => (
                  <Bouton
                    actif={affichage === n.id}
                    key={n.id}
                    niveau={n.id}
                    onClick={() => choisirAffichage(n.id)}
                    titre="Masque les niveaux du dessus et la toiture"
                  >
                    <PanelTop size={15} /> {n.nom}
                  </Bouton>
                ))}
                <Bouton actif={affichage === 'eclatee'} onClick={() => choisirAffichage('eclatee')}>
                  <LayoutGrid size={15} /> Vue éclatée
                </Bouton>
                {sectionnable && (
                  <>
                    <div className="legende">
                      <Eye size={14} /> Coupe du niveau
                    </div>
                    <div className="groupe">
                      <Bouton actif={coupe === null} onClick={() => choisirCoupe(null)}>
                        Aucune
                      </Bouton>
                      <Bouton actif={coupe === 1.2} onClick={() => choisirCoupe(1.2)}>
                        1,20 m
                      </Bouton>
                      <Bouton actif={coupe === 0.3} onClick={() => choisirCoupe(0.3)}>
                        0,30 m
                      </Bouton>
                    </div>
                  </>
                )}
                {plan && (
                  <Bouton
                    actif={surfaces}
                    onClick={basculerSurfaces}
                    titre="Surfaces nettes au sol, hors murs, escalier et trémie"
                  >
                    <Tags size={15} /> Pièces et surfaces
                  </Bouton>
                )}
                {hauteurs.length > 1 && (
                  <Bouton
                    actif={cotes}
                    onClick={basculerCotes}
                    titre="Hauteurs depuis le sol fini du RDC et comparaison des profils de terrain"
                  >
                    <Ruler size={15} /> Cotes de façade
                  </Bouton>
                )}
                {terrain && !sansTerrain && (
                  <>
                    <div className="legende">
                      <Mountain size={14} /> Terrain
                    </div>
                    {terrain?.double && (
                      <div className="groupe">
                        <Bouton actif={sol === 'TN'} onClick={() => choisirSol('TN')}>
                          Naturel
                        </Bouton>
                        <Bouton actif={sol === 'TF'} onClick={() => choisirSol('TF')}>
                          Fini
                        </Bouton>
                      </div>
                    )}
                    {terrain && (
                      <div className="datum">
                        {sol === 'TN' ? 'Terrain naturel' : 'Terrain fini'}
                        <br />
                        {terrain.zeroNGF == null
                          ? 'Cotes relatives au RDC (m)'
                          : `RDC : ${cote(0, terrain.zeroNGF)} m NGF`}
                        {terrain.pentes[sol] != null && (
                          <>
                            <br />
                            Pente moyenne A-A
                            <br />
                            Nord → sud :{' '}
                            {terrain.pentes[sol]?.toLocaleString('fr-FR', {
                              maximumFractionDigits: 2,
                              signDisplay: 'exceptZero',
                            })}{' '}
                            %
                          </>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </nav>

          <nav aria-label="Vues" className="panneau vues" inert={!pret}>
            {VUES.map((v) => (
              <Bouton actif={vue === v.id} key={v.id} onClick={() => choisirVue(v.id)}>
                {v.nom}
              </Bouton>
            ))}
            {parcelle && (
              <Bouton actif={vue === 'parcelle'} onClick={() => choisirVue('parcelle')}>
                <Carte size={15} /> Parcelle
              </Bouton>
            )}
            <Bouton onClick={() => choisirVue(vue)} titre="Recadrer">
              <RotateCcw aria-label="Recadrer" size={15} />
            </Bouton>
            {!sansTerrain && (
              <Bouton
                onClick={entrerVisite}
                titre={pieces.length ? `Visiter : ${niveau?.nom}` : 'Se promener à hauteur d’yeux'}
              >
                <Footprints size={15} /> Visite
              </Bouton>
            )}
          </nav>

          {aideVue && (
            <div className="aide">
              {tactile
                ? 'Un doigt pour tourner, deux pour zoomer et se déplacer.'
                : 'Clic gauche : tourner · clic droit : se déplacer · molette : zoomer et entrer'}
            </div>
          )}
        </>
      )}

      {visite && <Visite tactile={tactile} onExit={recadrer} />}

      {!pret && (
        <div className="chargement" role="status">
          <span>Construction de la maquette…</span>
        </div>
      )}
    </div>
  )
}
