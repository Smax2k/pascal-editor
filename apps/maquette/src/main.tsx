import { createRoot } from 'react-dom/client'
import { App } from './app'
import { charger } from './chargement'
import './style.css'

const racine = createRoot(document.getElementById('root')!)

charger()
  .then((maquette) => {
    document.title = `${maquette.nom} — maquette 3D`
    racine.render(<App maquette={maquette} />)
  })
  .catch((erreur: unknown) => {
    const message = erreur instanceof Error ? erreur.message : String(erreur)
    racine.render(
      <div className="erreur">
        <strong>Maquette indisponible</strong>
        <span>{message}</span>
      </div>,
    )
  })
