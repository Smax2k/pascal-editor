import { createRoot } from 'react-dom/client'
import { App } from './app'
import { charger } from './chargement'
import { CaptureStudio } from './studio/capture'
import './style.css'

const racine = createRoot(document.getElementById('root')!)

charger()
  .then((maquette) => {
    if (maquette.studio) {
      racine.render(<CaptureStudio maquette={maquette} vue={maquette.studio} />)
      return
    }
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
