import { ArrowUp, Map as Carte, Eye, EyeOff, Ruler } from 'lucide-react'
import type { Maquette } from '../chargement'
import { angleTexte } from './donnees'
import './style.css'

type Orientation = Maquette['orientation']
export function Boussole({ orientation: { nord, propose } }: { orientation: Orientation }) {
  return (
    <div className="boussole" data-nord={nord ?? 'inconnu'}>
      {nord === null ? (
        'Nord inconnu'
      ) : (
        <>
          <ArrowUp size={23} strokeWidth={2.25} style={{ transform: `rotate(${nord}deg)` }} />
          {propose ? 'Nord proposé' : 'Nord réel'} · {angleTexte(nord)}
        </>
      )}
    </div>
  )
}

export function Legende({ orientation: o }: { orientation: Orientation }) {
  return (
    <div className="datum axes-site">
      <b>Site : haut −Z · droite +X</b>
      <div>
        {o.nord === null
          ? 'Nord inconnu'
          : `Nord ${o.propose ? 'proposé' : 'réel'} à ${angleTexte(o.nord)} du haut`}
      </div>
      {o.bati !== null && <div>Haut du bâti : {angleTexte(o.bati)} du haut</div>}
      {o.nord !== null && o.bati !== null && (
        <>
          <b>Azimuts des façades du bâti</b>
          <div className="azimuts">
            {o.facades.map(({ axe, azimut }) => (
              <span key={axe}>
                {axe} · {angleTexte(azimut!)}
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

export function OutilsSite({
  jardin,
  masques,
  basculer,
  mesures,
  mesurer,
  plat,
  basculerPlat,
  alpha,
  opacite,
  erreur,
  terrain,
}: {
  jardin: Maquette['jardin']
  masques: Set<string>
  basculer: (id: string) => void
  mesures: boolean
  mesurer: () => void
  plat: boolean
  basculerPlat: () => void
  alpha: number
  opacite: (n: number) => void
  erreur: boolean
  terrain: Maquette['terrain']
}) {
  const couches = [
    ...(plat ? [] : (jardin?.couches ?? [])),
    ...(terrain?.reperes.length ? [{ id: 'points', libelle: 'Points cotés' }] : []),
    ...(!plat && terrain?.intervalle ? [{ id: 'courbes', libelle: 'Courbes de niveau' }] : []),
  ]
  return (
    <>
      <button type="button" className="bouton" aria-pressed={mesures} onClick={mesurer}>
        <Ruler size={15} /> Mesurer en plan
      </button>
      {jardin && jardin.fonds.length > 0 && (
        <>
          <div className="legende">
            <Carte size={14} /> Fond privé
          </div>
          {erreur ? (
            <div role="alert">Image illisible</div>
          ) : (
            <label className="datum opacite">
              Opacité relative · {Math.round(100 * alpha)} %
              <input
                aria-label="Opacité du fond"
                type="range"
                min="0"
                max="100"
                step="1"
                value={Math.round(100 * alpha)}
                onChange={(e) => opacite(Number(e.target.value) / 100)}
              />
            </label>
          )}
          {terrain && !erreur && (
            <button type="button" className="bouton" aria-pressed={plat} onClick={basculerPlat}>
              Contrôle à plat
            </button>
          )}
        </>
      )}
      {couches.length > 0 && (
        <>
          <div className="legende">
            Couches {jardin && (jardin.etat === 'avant' ? '· Existant' : '· Projet')}
          </div>
          <div className="couches">
            {couches.map(({ id, libelle }) => {
              const Icone = masques.has(id) ? EyeOff : Eye
              return (
                <button
                  type="button"
                  key={id}
                  className="bouton"
                  aria-pressed={!masques.has(id)}
                  data-couche={id}
                  onClick={() => basculer(id)}
                >
                  <Icone size={14} /> {libelle}
                </button>
              )
            })}
          </div>
        </>
      )}
    </>
  )
}
