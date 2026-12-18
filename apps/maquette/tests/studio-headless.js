// Serveur d'essai en boucle locale : export (après), avant-public, prive (fond synthétique).
// CHROME_PATH=… node apps/maquette/tests/studio-headless.js http://127.0.0.1:PORT DOSSIER
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import sharp from 'sharp'

const origine = new URL(process.argv[2])
assert.equal(origine.hostname, '127.0.0.1')
const dossier = process.argv[3]
const base = {
  version: 1,
  position: [5, 6, -18],
  cible: [5, 3, 7],
  mode: 'complet',
  ambiance: 'neutre',
  arbres: 'opaques',
  soleil: [0, 0.8, -0.6],
}
const perspective = { ...base, projection: 'perspective', fovDeg: 50 }
const axo = { ...base, projection: 'orthographique', largeurM: 58, position: [30, 30, -30] }
const plan = {
  ...axo,
  largeurM: 28,
  position: [5, 35, 7],
  cible: [5, 0, 7],
  niveau: 0,
  coupeM: 1.2,
}
const prises = {
  batiment: { ...perspective, mode: 'batiment' },
  projet: { ...perspective, mode: 'projet' },
  contexte: { ...perspective, mode: 'contexte' },
  complet: perspective,
  axo,
  plan,
  chaud: { ...perspective, ambiance: 'chaude' },
  doux: { ...perspective, ambiance: 'douce' },
  soleil: { ...perspective, soleil: [0.8, 0.6, 0] },
  arbres: { ...axo, arbres: 'attenues' },
  loin: { ...perspective, position: [5, 1.65, -105], fovDeg: 14, mode: 'batiment' },
  rue: { ...perspective, position: [5, 1.65, -10], cible: [5, 3.437, 7], mode: 'projet' },
}
const navigateur = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH,
  args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'],
})
const erreurs = []
const images = {}
const proche = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≠ ${b}`)
try {
  const page = await navigateur.newPage({
    viewport: { width: 960, height: 600 },
    deviceScaleFactor: 1,
  })
  page.on('pageerror', (e) => erreurs.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') erreurs.push(m.text().slice(0, 300))
  })
  page.on('response', (r) => {
    if (r.status() >= 400) erreurs.push(`${r.status()} ${new URL(r.url()).pathname}`)
  })
  let studio, source
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origine.origin) {
      erreurs.push('Requête hors origine')
      return route.abort()
    }
    if (url.pathname !== '/api/maquettes/public/aps') return route.continue()
    const reponse = await route.fetch({
      url: new URL(`/api/maquettes/public/${source}`, origine).href,
    })
    const g = await reponse.json()
    return route.fulfill({ json: { graph: g.graph ?? g, studio } })
  })
  const charger = async (v, nom) => {
    studio = v
    source = nom ?? (v.mode === 'contexte' ? 'avant-public' : 'export')
    await page.goto(new URL('/maquette/aps?studio=1', origine).href)
    await page
      .locator('.ecran[data-studio="1"][aria-busy=false], .erreur')
      .first()
      .waitFor({ timeout: 30000 })
  }
  for (const [id, v] of Object.entries(prises)) {
    await charger(v)
    assert.equal(
      await page.locator('.erreur, button, header, nav, [role=alert]').count(),
      0,
      await page.locator('body').textContent(),
    )
    const preuve = JSON.parse(await page.locator('.ecran').getAttribute('data-camera'))
    assert.equal(preuve.projection, v.projection)
    for (const k of ['mode', 'ambiance', 'arbres', 'niveau', 'coupeM'])
      assert.equal(preuve[k], v[k])
    for (const k of ['position', 'cible'])
      for (const [i, x] of v[k].entries()) proche(x, preuve[k][i])
    for (const [i, x] of v.soleil.entries()) proche(x, preuve.directionLumiere[i])
    proche(v.fovDeg ?? v.largeurM, preuve.fovDeg ?? preuve.largeurM)
    assert.deepEqual([preuve.largeur, preuve.hauteur], [960, 600])
    assert.equal(preuve.batiments, v.mode === 'contexte' ? 0 : 1)
    assert.equal(
      preuve.nombreArbres,
      v.niveau !== undefined || v.mode === 'batiment' ? 0 : v.mode === 'projet' ? 1 : 2,
    )
    if (id === 'plan') proche(preuve.altitudeCoupeM, 1.2)
    const png = await page.screenshot({ omitBackground: true })
    if (dossier) {
      await writeFile(join(dossier, `${id}.png`), png)
      await writeFile(join(dossier, `${id}.camera.json`), JSON.stringify(preuve))
    }
    const pixels = await sharp(png).ensureAlpha().raw().toBuffer()
    images[id] = pixels
    let vide = 0,
      plein = 0
    for (let i = 3; i < pixels.length; i += 4) {
      if (pixels[i] === 0) vide++
      if (pixels[i] === 255) plein++
    }
    console.log(id, { vide, plein, ombres: preuve.ombres, arbres: preuve.nombreArbres })
    assert.ok(plein > 500, id)
    if (['batiment', 'projet'].includes(v.mode)) assert.ok(vide > 10000, id)
    else assert.equal(vide, 0, id)
  }
  for (const [a, b] of [
    ['chaud', 'complet'],
    ['doux', 'complet'],
    ['soleil', 'complet'],
    ['arbres', 'axo'],
    ['projet', 'batiment'],
  ]) {
    let ecart = 0
    images[a].forEach((c, i) => {
      if (Math.abs(c - images[b][i]) > 5) ecart++
    })
    console.log(a, b, ecart)
    assert.ok(ecart > 100, a)
  }
  for (const [vue, nom] of [
    [{ ...plan, niveau: 88 }],
    [{ ...perspective, fovDeg: 0 }],
    [perspective, 'prive'],
    [prises.contexte, 'export'],
  ]) {
    await charger(vue, nom)
    assert.equal(await page.locator('.erreur').count(), 1)
    assert.equal(await page.locator('[data-camera]').count(), 0)
  }
  assert.deepEqual(erreurs, [])
} finally {
  if (erreurs.length) console.log(erreurs.slice(0, 6))
  await navigateur.close()
}
