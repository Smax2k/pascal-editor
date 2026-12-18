# Implantation

L’application lit `site.metadata.planMaison` dans la scène Pascal. Toutes les
commandes ci-dessous agissent en mémoire. La pose, les maillages et les arbres
se corrigent dans la source puis se régénèrent. L’exporteur est responsable
de la détection des conflits et de l’élimination des documents du projet.

- Avec `jardin.version = 1`, l’entrée **Implantation** cadre la parcelle et les
  objets extérieurs des deux états de terrain. **Parcelle** cadre le lot.
  **Toute la maison** ramène à la perspective ; `?vue=maison` ou `?camera=…`
  permettent de démarrer directement sur la maison pour une capture.
- Les caméras visent le bâtiment depuis les axes du site : N = −Z, E = +X.
  Le nord réel est à `northRotation` radians dans le sens horaire depuis −Z.
  Le panneau donne aussi les azimuts du bâti, calculés en retirant l’angle du
  nord à la rotation horaire de la pose (`-ancrage.pose.rotation[1]`). Sans
  statut connu et angle fourni, aucun azimut ne peut être déduit. Les vues de
  façade conservent leurs noms accessibles historiques pour les automatismes.
- **Mesurer en plan** : toucher deux points puis recommencer ou terminer.
  Distance horizontale en mètres, sans accrochage aux sommets. La précision
  dépend du niveau de zoom et du pointage. Terrain naturel (TN) et fini (TF)
  se choisissent s’ils sont fournis. Le panneau défilant donne les calques,
  les niveaux et les azimuts. Sur petit écran, activer **Points cotés** pour
  voir les valeurs sur le jardin. `etat: "avant"` ouvre sur le TN disponible ;
  `masquerBatiment: true` retire la maison projetée et ses découpes du sol
  en vue de site. Les autres vues rétablissent le bâtiment en mémoire.
- Le jardin associe `couches: [{ id, libelle }]` et `objets: [{ id, couche,
  TN, TF }]`. Chaque sol donne les maillages `positions` XYZ en mètres,
  `indices` par triangles, `couleur` hexadécimale et `opacite` de 0 à 1. Les
  arbres utilisent `nodeId` pour suivre les arbres natifs. Le changement de
  terrain ne modifie pas les altitudes fixes des ouvrages.
- Pour un contrôle privé local, `fonds` est une liste ordonnée de PNG intégrés
  (`png`, `coins` haut gauche, haut droit, bas droit, bas gauche en XZ mètres,
  `ordre`, `opacite`). En plan et en perspective, le fond épouse les triangles
  du sol actif. Le débord reprend la cote du bord de grille. Le mode à plat
  conserve la limite, le bâti et les repères pour vérifier le calage. Le curseur
  multiplie l’opacité initiale des fonds. L’export public doit exclure la clé
  `fonds`, les guides, les références et leurs ressources **avant** transfert.
  Le refus d’un PNG sur un hôte distant ne protège pas un fichier déjà transmis.

## Vérification

Depuis la racine du fork avec dépendances et modules compilés :

```sh
bun test apps/maquette/tests
bunx tsc -p apps/maquette/tsconfig.json
bun run --cwd apps/maquette build
```

Le test `node apps/maquette/tests/implantation-headless.js http://127.0.0.1:PORT DOSSIER`
attend un serveur local temporaire : build sous `/maquette-3d/`, index sous
`/maquette/prive` et `/maquette/export`, graphes fictifs et artefacts sous
`/api/maquettes/public/{prive,export}` et `…/artifacts/{sha}`. Utiliser un
témoin avec TN et TF, 20° de nord, 345° de pose, points cotés, voisins,
végétation et un fond privé. `CHROME_PATH` peut désigner Chromium installé.
Les tailles tactiles émulées ne valident pas un appareil physique. En fin
de recette, supprimer les données temporaires. Seul `dist/` est destiné à
l'intégrateur de la visionneuse ; aucun témoin n'accompagne le build.
