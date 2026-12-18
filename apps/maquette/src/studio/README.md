# Capture locale sans interface

Servir le build sous `/maquette-3d/` et son index sur
`http://127.0.0.1:PORT/maquette/aps?studio=1`. Cette route ne prend aucun
autre paramètre. Le serveur local doit fournir sous `/api/maquettes/public/aps`
un objet `{ graph, studio }` et les artefacts du graphe sous `…/artifacts/{sha}`.
Utiliser une copie filtrée contenant un seul site et son bâtiment, sans fond
privé. Le programme qui fournit la scène reste responsable de son filtrage.

`studio` suit `VueStudio` dans `contrat.ts` (version 1). Les positions et la
cible sont en mètres Pascal `[x, hauteur, z]`. En plan, le haut de l’image
est −Z. Fournir l’angle vertical `fovDeg` en perspective ou la largeur de
champ `largeurM` en projection orthographique. `soleil` est la direction
unitaire vers la source lumineuse, calculée en amont. `niveau` sélectionne
un étage sans jardin ; `coupeM` est relative au sol de cet étage.

- `complet` : scène après travaux.
- `contexte` : fournir la scène avant travaux. La visionneuse retire le
  bâtiment et ses découpes, puis sélectionne le terrain naturel disponible.
- `batiment` : bâtiment seul sur fond transparent.
- `projet` : bâtiment et objets créés hors voisins, sur fond transparent.
  Sans terrain, les parties enterrées peuvent être visibles dans les deux
  modes transparents. Vérifier les masques de terrain avant toute insertion.

Fixer la taille de la fenêtre avant le chargement, avec un pixel physique
par pixel CSS. Attendre `.ecran[data-studio="1"][aria-busy=false]` ou
interrompre sur `.erreur` ou dépassement du délai. Lire le JSON de
`data-camera` : `vueProjection` est la matrice projection × vue en ordre
colonne de Three.js. Vérifier le cadrage, `directionLumiere`, `ombres`,
`altitudeCoupeM` et les effectifs de la scène. Capturer le PNG avec
`omitBackground: true` pour conserver le canal alpha.

Pour la recette, `tests/studio-headless.js` attend trois graphes fictifs
sur le serveur local : `export` (après), `avant-public` (avant), chacun
avec deux arbres dont un seul créé après travaux, et `prive` (fond
synthétique à refuser). Le second argument facultatif est un dossier
existant pour les PNG et les relevés de caméra. Garder ces fichiers hors
du dépôt et du build.
