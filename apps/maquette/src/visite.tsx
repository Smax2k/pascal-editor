import {
  createWalkthroughInput,
  useFirstPersonHud,
  useViewer,
  type WalkthroughInteract,
} from '@pascal-app/viewer'
import { WalkthroughTouchControls } from '@pascal-app/viewer/ui'
import { Footprints, LogOut } from 'lucide-react'
import './visite.css'

const verbes: Record<string, string> = {
  open: 'Ouvrir',
  close: 'Fermer',
  'turn on': 'Allumer',
  'turn off': 'Éteindre',
}

function action(cible: WalkthroughInteract) {
  if (!cible) return ''
  const verbe = verbes[cible.verb] ?? 'Actionner'
  const nom =
    cible.label === 'door' ? 'la porte' : cible.label === 'window' ? 'la fenêtre' : cible.label
  return `${verbe} ${nom}`
}

export function Visite({ tactile, onExit }: { tactile: boolean; onExit: () => void }) {
  const piece = useFirstPersonHud((s) => s.zoneLabel)
  const niveau = useFirstPersonHud((s) => s.floorLabel)
  const cible = useFirstPersonHud((s) => s.interact)
  const auLoin = useFirstPersonHud((s) => s.seenInteract?.label)
  const lieu = [niveau, piece].filter(Boolean).join(' · ')
  const sortir = () => {
    useViewer.getState().setWalkthroughMode(false)
    onExit()
  }
  return (
    <>
      {tactile && (
        <WalkthroughTouchControls className="gestes">
          <button type="button" className="bouton quitter" onClick={sortir}>
            <LogOut size={16} /> Sortir
          </button>
          {cible && (
            <button
              className="bouton action"
              onClick={createWalkthroughInput().requestInteract}
              type="button"
            >
              {action(cible)}
            </button>
          )}
        </WalkthroughTouchControls>
      )}
      {lieu && <div className="lieu">{lieu}</div>}
      <div aria-hidden="true" className="viseur" data-actif={!!cible} />
      {!tactile && cible && <div className="action">Clic ou E · {action(cible)}</div>}
      {!cible && auLoin && <div className="action loin">Approchez-vous · {auLoin}</div>}
      <div className="visite">
        <Footprints size={15} />
        {tactile
          ? 'Glisser à gauche pour marcher, à droite pour regarder.'
          : 'Flèches ou ZQSD : marcher · Souris : regarder · Clic ou E : interagir · Échap : sortir'}
      </div>
    </>
  )
}
