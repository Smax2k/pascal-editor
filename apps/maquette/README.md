# Visionneuse de maquette Villarêva

Application Vite autonome, en lecture seule, ajoutée à ce fork de Pascal Editor.
Elle affiche une scène Pascal publiée par le CRM Villarêva sous
`https://crm.villareva.fr/maquette/<jeton>`.

- Code MIT seulement : `@pascal-app/viewer`, `@pascal-app/core`,
  `@pascal-app/nodes/render`. Aucune icône, texture ni modèle du catalogue
  Pascal (licence non accordée, voir `ASSETS.md`) ; icônes Lucide.
- Données : `GET /api/maquettes/public/<jeton>` (`{ nom, sousTitre, graph }`)
  et artefacts `GET /api/maquettes/public/<jeton>/artifacts/<sha256>`, servis
  par le CRM. Essai local : `?scene=<url>&artifacts=<url-prefixe>`.
- La scène et les interactions restent en mémoire. La visionneuse ne modifie
  ni le document Pascal ni ses artefacts.
- La grille spatiale de Pascal doit suivre la scène dès son chargement et
  pendant les bascules de terrain. Sans elle, les murs s'appuient sur le
  niveau brut : une dalle surélevée de 5 cm laisse alors un jour de 5 cm
  sous les appentis des murs de hauteur explicite.
- Compatibilité : dans les premiers exports avec vide sanitaire, les deux
  blocs du RDC (plancher de 20 cm et chape de 7 cm) tenaient déjà compte des
  5 cm de la dalle de marche. `ancien-plancher.ts` corrige leur position
  une fois en mémoire avant le choix TN/TF, seulement si les deux blocs sont
  encore identiques à ceux du convertisseur historique. Toute retouche d'un
  bloc conserve la paire telle quelle. Les nouveaux exports sont inchangés.

## Lire la maquette

- **Niveaux** : toute la maison, niveau choisi sans ceux du dessus, ou vue
  éclatée. Le vide sanitaire, s'il existe, se consulte sans terrain. L'étage
  reste sélectionnable même lorsqu'il porte les appentis du rez-de-chaussée.
- **Vue 3/4 et dessus** : sur un niveau habité, coupe horizontale à 1,20 m ou
  0,30 m du sol fini, ou aucune coupe. En vue de dessus, « Pièces et surfaces »
  affiche les surfaces nettes au sol, hors murs, escalier et trémie. Le mobilier
  guide la position du texte sans modifier les surfaces. Une étiquette reste
  masquée si elle franchirait un mur, un vide, le bord de l'écran, un panneau
  ou une autre étiquette, marge de 1,5 px par côté comprise. Par exemple, pour
  les WC des Érables, le cartouche de 60 px exige 63 px : les 1,60 m de largeur
  représentent 56,7 px à 1180 × 820 et 63,8 px à 1440 × 900. Zoomer le fait
  réapparaître.
- **Façades** : sélectionner toute la maison puis « Cotes de façade ». Le zéro
  est le sol fini du RDC. Sur un deux-pans, le sommet inclut la faîtière visible.
  La cote d'égout est celle de la couverture au débord prévu, au-dessus de la
  gouttière. Les appentis identifiés comme récepteurs d'eau donnent les cotes
  « Égout bas » ; une hauteur commune n'est inscrite qu'une fois. Sur téléphone,
  replier le panneau pour lire les cotes.
- **Parcelle et terrain**, selon le relevé fourni : points cotés, courbes de
  niveau et choix du terrain naturel (TN) ou fini (TF) si les deux existent.
  Le changement recalcule les descentes automatiques. Les façades permettent
  de comparer les profils de sol. Les ombres sont indicatives.
- **Visite** : choisir le niveau puis entrer. Au clavier : flèches ou ZQSD
  pour marcher, souris pour regarder, clic ou E pour interagir, Échap pour
  sortir. Sur écran tactile : glisser à gauche pour marcher, à droite pour
  regarder, puis toucher la commande proposée à proximité d'une ouverture.
  Les mentions de seuil et de volet du plan 2D restent la référence. Sur les
  baies coulissantes, la maquette montre des rails en relief même pour un
  seuil encastré et ne représente pas le volet roulant. Une fenêtre peut
  recevoir un tablier ; la commande radio n'est pas simulée.

## Vérifier et construire

Depuis la racine du dépôt, avec la version de Bun indiquée dans `package.json` :

```bash
bun install
bunx turbo build --filter=@pascal-app/viewer... --filter=@pascal-app/nodes...
bun test apps/maquette/tests
bunx tsc -p apps/maquette/tsconfig.json
bun run --cwd apps/maquette build
# puis copier apps/maquette/dist dans villareva-crm/public/maquette-3d/
```

Les tests couvrent les cotes, le cadrage, les coupes, les surfaces, le départ
de visite et le terrain. Pour une capture de contrôle, le paramètre
`camera=x,y,z,cx,cy,cz` fixe la position initiale et le point visé, en mètres
(Y vertical, nord vers −Z). Contrôler aussi les interactions, le rendu
accéléré et logiciel, sur ordinateur et en formats tactiles.

Pour rejouer le blocage du cadrage sur le témoin Érables, servir le build et
les artefacts sur le même serveur local, puis lancer depuis la racine
`node apps/maquette/tests/transition-headless.js http://127.0.0.1:PORT/maquette/erables-final`
(Chrome de Playwright ou `CHROME_PATH`, SwiftShader par défaut, `--gpu` pour
le matériel). Le test utilise `?perf` pour vérifier la position de la caméra
et le retour au repos. Sur un rendu lent, `invalidate()` peut expirer avant
la trame suivante. `App` maintient la demande de trames tant que le dernier
cadrage ou la construction du terrain est en cours, y compris si plusieurs
vues se succèdent. Le masque et `aria-busy` suivent les signaux de fin du
moteur et du cadrage.

La conversion depuis `maison.json` et la publication sont décrites dans le
skill `plan-maison-3d` (SatVibe).
