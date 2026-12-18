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
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Cadrage, VUES, type Vue } from './cadrage'
import type { Maquette } from './chargement'
import { Construction } from './construction'
import { Coupe } from './coupe'
import { useEclairage } from './eclairage'
import { Hauteurs, hauteursFacade, PositionHauteurs } from './hauteurs'
import { angleTexte, type Point } from './implantation/donnees'
import { Exterieurs } from './implantation/jardin'
import { LectureMesure, OutilMesure } from './implantation/mesure'
import { Boussole, Legende, OutilsSite } from './implantation/panneau'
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
  nom,
}: {
  actif?: boolean
  onClick: () => void
  niveau?: string
  children: React.ReactNode
  titre?: string
  nom?: string
}) {
  return (
    <button
      aria-label={nom}
      aria-description={titre}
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
  const { jardin, implantation, orientation } = maquette
  const [vue, setVue] = useState<Vue>(() => {
    const params = new URLSearchParams(location.search)
    return implantation && jardin && !params.has('camera') && params.get('vue') !== 'maison'
      ? 'implantation'
      : 'perspective'
  })
  const compact = useCompact()
  const [masques, setMasques] = useState(new Set<string>())
  // Sur téléphone, dégager les accès en Implantation. Parcelle garde son
  // relevé par défaut pour les captures. Un choix explicite prime ensuite.
  const [pointsChoisis, setPointsChoisis] = useState(false)
  const couchesMasquees = useMemo(
    () =>
      compact && jardin && vue === 'implantation' && !pointsChoisis
        ? new Set([...masques, 'points'])
        : masques,
    [compact, jardin, vue, pointsChoisis, masques],
  )
  const [opacite, setOpacite] = useState(1)
  const [aPlat, setAPlat] = useState(false)
  const [echecFond, setEchecFond] = useState(false)
  const signalerFond = useCallback(() => setEchecFond(true), [])
  const [mesure, setMesure] = useState(false)
  const [points, setPoints] = useState<Point[]>([])
  const ligne = useRef<HTMLDivElement>(null)
  const [tour, setTour] = useState(0)
  const [tourCadre, setTourCadre] = useState(-1)
  const [affichage, setAffichage] = useState<Affichage>('maison')
  const [coupe, setCoupe] = useState<HauteurCoupe>(1.2)
  const [surfaces, setSurfaces] = useState(true)
  const [cotes, setCotes] = useState(false)
  const { terrain, parcelle, niveaux } = maquette
  const [sol, setSol] = useState<Sol>(
    jardin?.etat === 'avant' && terrain?.double ? 'TN' : (terrain?.initial ?? 'TN'),
  )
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
  const sansTerrain =
    !visite && (sousSol || (affichage === 'eclatee' && niveaux.some((n) => n.index < 0)))
  const planSite = !visite && (vue === 'parcelle' || vue === 'implantation')
  const avant = planSite && !!jardin?.masquerBatiment
  const cleScene = avant ? `avant-${sol}` : sol
  useLayoutEffect(() => maquette.masquerProjet(avant), [maquette, avant])
  const plat = planSite && aPlat && !echecFond
  const voirReperes = planSite && terrain && !sansTerrain
  const pointsVisibles = voirReperes && !couchesMasquees.has('points')
  const nodes = useScene((s) => s.nodes)
  const site = useMemo(() => Object.values(nodes).find((n) => n.type === 'site'), [nodes])
  const eclairage = useEclairage(logiciel, vue, !!niveau, visite)
  const niveauVisite = niveau ?? (visite ? etages.find((n) => n.index === 0) : undefined)
  const pieces = useMemo(
    () => (niveauVisite ? piecesDuNiveau(nodes, niveauVisite) : []),
    [nodes, niveauVisite],
  )
  const depart = useMemo(() => (visite ? departVisite(pieces) : null), [visite, pieces])
  const sectionnable =
    niveau &&
    (!sousSol || pieces.length > 0) &&
    !visite &&
    (vue === 'perspective' || vue === 'dessus')
  const altitude = sectionnable && coupe !== null ? niveau.sol + coupe : null
  const plan = !visite && vue === 'dessus' && pieces.length > 0
  const profil = useMemo(
    () =>
      !visite && !sansTerrain && estFacade(vue) ? profilSol(nodes, vue, maquette.emprise) : null,
    [nodes, visite, sansTerrain, vue, maquette.emprise],
  )
  const intervalle = voirReperes && !masques.has('courbes') ? terrain.intervalle : undefined
  const masquerSol = sansTerrain || profil !== null || plat
  useBelowGrade(!masquerSol)
  useGroundWindowBox(!masquerSol && !!niveau)
  const [panneauOuvert, setPanneauOuvert] = useState(!compact)
  const hauteurs = useMemo(
    () =>
      estFacade(vue) && !visite && affichage === 'maison'
        ? hauteursFacade(nodes, niveaux, vue)
        : [],
    [vue, visite, affichage, nodes, niveaux],
  )
  const voirCotes = cotes && hauteurs.length > 0 && !(compact && panneauOuvert)
  const autreProfil = useMemo(() => {
    const autre = voirCotes && terrain?.autre(sol)
    return autre && estFacade(vue) ? profilSol(nodes, vue, maquette.emprise, autre) : null
  }, [voirCotes, terrain, sol, vue, nodes, maquette.emprise])
  const [aideVue, setAideVue] = useState(vue === 'perspective')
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
    if (planSite) {
      setVue('perspective')
      setMesure(false)
    }
    setCoupe(1.2)
    setTour((t) => t + 1)
  }

  // Les indices négatifs s'écartent sous le RDC. Le plan du niveau seul
  // reste centré sur son volume quand les niveaux supérieurs disparaissent.
  const emprise = useMemo(() => {
    if (vue === 'parcelle' && parcelle) return parcelle
    if (vue === 'implantation' && maquette.implantation) return maquette.implantation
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
    if (id === 'parcelle' || id === 'implantation') setAffichage('maison')
    setMesure(false)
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
    setMesure(false)
    useViewer.getState().setWalkthroughInputMode(tactile ? 'touch' : 'desktop')
    flushSync(() => useViewer.getState().setWalkthroughMode(true))
    if (tactile) return
    const canvas = document.querySelector('canvas')
    const r = canvas?.requestPointerLock?.() as Promise<void> | undefined
    r?.catch(() => {})
  }

  const recadrer = () => setTour((t) => t + 1)
  const choixSol = terrain?.double && !sansTerrain && (
    <div className="groupe">
      <Bouton actif={sol === 'TN'} onClick={() => choisirSol('TN')} titre="Terrain naturel (TN)">
        Naturel
      </Bouton>
      <Bouton actif={sol === 'TF'} onClick={() => choisirSol('TF')} titre="Terrain fini (TF)">
        Fini
      </Bouton>
    </div>
  )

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
        sceneReadyKey={cleScene}
        sceneReadyMaxWaitMs={15_000}
        renderContext="viewer"
        renderMode={visite ? 'continuous' : 'on-demand'}
        selectionManager="custom"
        useBvh={false}
      >
        <Construction key={cleScene} />
        {site && jardin && (
          <Exterieurs
            site={site}
            jardin={jardin}
            sol={sol}
            cache={sansTerrain || profil !== null || (!!niveau && !visite)}
            masques={masques}
            plat={plat}
            alpha={
              !echecFond &&
              (planSite || (vue === 'perspective' && !visite && affichage === 'maison'))
                ? opacite
                : 0
            }
            erreur={signalerFond}
          />
        )}
        {planSite && mesure && <OutilMesure ligne={ligne} points={points} poser={setPoints} />}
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
        {pointsVisibles && <PositionReperes conteneur={reperes} />}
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
          {pointsVisibles && <Reperes conteneur={reperes} terrain={terrain} sol={sol} />}
          {plan && surfaces && <Surfaces conteneur={etiquettes} pieces={pieces} />}
          {planSite && mesure && (
            <LectureMesure ligne={ligne} points={points} fermer={() => setMesure(false)} />
          )}
          {planSite && !(compact && panneauOuvert) && (
            <div className="cartouche-sol" data-sol={sol}>
              <Boussole orientation={orientation} />
              {plat ? (
                <strong>Contrôle à plat</strong>
              ) : (
                voirReperes && (
                  <>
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
                  </>
                )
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
                {planSite ? 'Terrain' : panneauOuvert ? 'Niveaux' : libelleAffichage}
                {!panneauOuvert && altitude != null && (
                  <span className="discret"> · coupe {coupe === 1.2 ? '1,20' : '0,30'} m</span>
                )}
              </span>
              <ChevronDown className="chevron" size={15} />
            </button>
            {panneauOuvert && (
              <div className="contenu">
                <Bouton
                  actif={!planSite && affichage === 'maison'}
                  onClick={() => choisirAffichage('maison')}
                >
                  <Box size={15} /> Toute la maison
                </Bouton>
                {planSite && choixSol}
                {planSite && (
                  <OutilsSite
                    jardin={jardin}
                    terrain={terrain}
                    masques={couchesMasquees}
                    basculer={(id) => {
                      if (id === 'points') setPointsChoisis(true)
                      const suivants = new Set(masques)
                      if (couchesMasquees.has(id)) suivants.delete(id)
                      else suivants.add(id)
                      setMasques(suivants)
                    }}
                    mesures={mesure}
                    mesurer={() => {
                      setMesure(!mesure)
                      setPoints([])
                      if (compact) setPanneauOuvert(false)
                    }}
                    plat={plat}
                    basculerPlat={() => setAPlat(!aPlat)}
                    alpha={opacite}
                    opacite={setOpacite}
                    erreur={echecFond}
                  />
                )}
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
                {hauteurs.length > 0 && (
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
                    {!planSite && choixSol}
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
                            Axe du bâti N → S :{' '}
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
                {(planSite || estFacade(vue)) && <Legende orientation={orientation} />}
              </div>
            )}
          </nav>

          <nav aria-label="Vues" className="panneau vues" inert={!pret}>
            {implantation && (
              <Bouton actif={vue === 'implantation'} onClick={() => choisirVue('implantation')}>
                <Carte size={15} /> Implantation
              </Bouton>
            )}
            {VUES.map((v) => {
              const axe = estFacade(v.id)
                ? orientation.site[{ nord: 0, est: 1, sud: 2, ouest: 3 }[v.id]]
                : null
              const angle =
                axe?.azimut == null
                  ? 'Nord inconnu'
                  : `${orientation.propose ? '≈ ' : ''}${angleTexte(axe.azimut)}`
              return (
                <Bouton
                  actif={vue === v.id}
                  key={v.id}
                  onClick={() => choisirVue(v.id)}
                  nom={v.nom}
                  titre={axe ? `Axe ${axe.axe} du site · ${angle}` : undefined}
                >
                  {axe ? (
                    <span className="axe">
                      {v.nom} site<small>{axe.azimut == null ? 'N ?' : angle}</small>
                    </span>
                  ) : (
                    v.nom
                  )}
                </Bouton>
              )
            })}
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
