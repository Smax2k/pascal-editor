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
- Fonctions : toute la maison, un niveau sans ceux du dessus (murs coupés),
  vue éclatée, murs hauts / coupés / bas, vues 3/4, dessus et façades, visite
  à hauteur d'yeux (ZQSD ou flèches, Échap), zoom pour entrer.

```bash
bun install
bunx turbo build --filter=@pascal-app/viewer... --filter=@pascal-app/nodes...
bun run --cwd apps/maquette build
# puis copier apps/maquette/dist dans villareva-crm/public/maquette-3d/
```

La conversion depuis `maison.json` et la publication sont décrites dans le
skill `plan-maison-3d` (SatVibe).
