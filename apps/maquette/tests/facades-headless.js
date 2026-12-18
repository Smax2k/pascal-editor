// Serveur d'essai local avec graphes synthétiques sous /maquette/<nom>.
// CHROME_PATH=… node apps/maquette/tests/facades-headless.js http://127.0.0.1:PORT DOSSIER
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const origine = new URL(process.argv[2])
assert.equal(origine.hostname, '127.0.0.1')
const dossier = process.argv[3]
const erreurs = []
const cas = {
  aulnes: ['Sud', 'Nord', 'Est', 'Ouest'],
  'aulnes-public': ['Nord', 'Sud'],
  croupette: ['Est', 'Ouest', 'Nord', 'Sud'],
  'deux-pans-detail': ['Sud', 'Est', 'Ouest', 'Nord'],
  'croupette-public': ['Est'],
  'deux-pans-detail-public': ['Sud'],
  'terrasse-pente': ['Sud'],
  monopente: ['Est'],
  croupe: ['Est'],
  'quatre-pans': ['Sud'],
  gerbiere: ['Sud'],
  ancien: ['Sud'],
  'rdc-seul': ['Est'],
  export: ['Est'],
}
const attendues = (nom, vue) => {
  if (nom === 'rdc-seul') return [0]
  if (nom.startsWith('aulnes')) return vue === 'Nord' ? [5.75, 2.75, 0] : [5.75, 4.25, 2.75, 0]
  if (nom === 'ancien' || nom === 'export') return [9.306, 5.85, 3.02, 2.989, 0]
  if (nom.startsWith('deux-pans-detail')) return [6.28, 0]
  return [nom === 'terrasse-pente' ? 3.14 : nom === 'monopente' ? 4.95 : 5.9, 0]
}
const navigateur = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH,
  args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist'],
})
try {
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
    [844, 390],
  ]) {
    const tactile = width < 1000
    const page = await navigateur.newPage({
      viewport: { width, height },
      hasTouch: tactile,
      isMobile: tactile,
      deviceScaleFactor: 1,
    })
    page.on('pageerror', (e) => erreurs.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') erreurs.push(m.text().slice(0, 200))
    })
    page.on('response', (r) => {
      if (r.status() >= 400) erreurs.push(`${r.status()} ${new URL(r.url()).pathname}`)
    })
    await page.route('**/*', (r) =>
      new URL(r.request().url()).origin === origine.origin ? r.continue() : r.abort(),
    )
    // Ancien export sans niveau de toiture ni indications de façade.
    await page.route(new URL('/api/maquettes/public/rdc-seul', origine).href, async (route) => {
      const reponse = await route.fetch({
        url: new URL('/api/maquettes/public/aulnes-public', origine).href,
      })
      const g = await reponse.json()
      const nodes = (g.graph ?? g).nodes
      const toit = Object.values(nodes).find((n) => n.type === 'level' && n.level === 1)
      const bat = nodes[toit.parentId]
      bat.children = bat.children.filter((id) => id !== toit.id)
      const retirer = new Set([toit.id])
      for (const id of retirer) {
        for (const enfant of nodes[id]?.children ?? []) retirer.add(enfant)
        delete nodes[id]
      }
      await route.fulfill({ response: reponse, json: g })
    })
    const bouton = (name) => page.getByRole('button', { name, exact: true })
    const pret = async () => {
      await page
        .locator('.ecran[aria-busy=false] canvas, .erreur')
        .first()
        .waitFor({ timeout: 45000 })
      assert.equal(await page.locator('.erreur, [role=alert]').count(), 0)
      await page.evaluate(
        () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok()))),
      )
    }
    const cliquer = async (el) => {
      if (tactile) await el.tap()
      else await el.click()
      await pret()
    }
    let vues = 0
    for (const [nom, orientations] of Object.entries(cas)) {
      const pageTest =
        nom === 'rdc-seul' ? 'aulnes-public?scene=/api/maquettes/public/rdc-seul' : nom
      await page.goto(new URL(`/maquette/${pageTest}`, origine).href)
      await pret()
      for (const vue of orientations) {
        const id = `${nom}-${vue}-${width}`
        await cliquer(bouton(vue))
        if (vue === orientations[0]) {
          if (dossier && ['croupette', 'deux-pans-detail'].includes(nom))
            await page.screenshot({ path: join(dossier, `sans-cotes-${id}.png`) })
          if (tactile) await cliquer(page.locator('.bascule'))
          assert.equal(await bouton('Cotes de façade').count(), 1, id)
          await cliquer(bouton('Cotes de façade'))
        }
        if (dossier) await page.screenshot({ path: join(dossier, `${id}.png`) })
        const lignes = await page.locator('.cote-facade').evaluateAll((elements) =>
          elements.map((el) => {
            const r = el.getBoundingClientRect()
            const texte = el.querySelector('b').textContent
            const trait = el.querySelector('path').getBoundingClientRect()
            const haut = document.querySelector('.entete').getBoundingClientRect().bottom
            const bas = document.querySelector('.vues').getBoundingClientRect().top
            return {
              valeur: parseFloat(texte.replace('±', '').replace(',', '.')),
              visible:
                getComputedStyle(el).visibility === 'visible' &&
                r.top >= haut &&
                r.bottom <= bas &&
                r.right <= innerWidth &&
                trait.top >= haut &&
                trait.bottom <= bas,
              haut: r.top,
              bas: r.bottom,
            }
          }),
        )
        assert.deepEqual(
          lignes.map((l) => l.valeur),
          attendues(nom, vue),
          id,
        )
        assert.ok(
          lignes.every((l, i) => l.visible && (!i || l.haut >= lignes[i - 1].bas)),
          `${id} ${JSON.stringify(lignes)}`,
        )
        vues++
      }
    }
    console.log(width, height, vues, 'façades vérifiées')
    await page.close()
  }
  assert.deepEqual(erreurs, [])
} finally {
  await navigateur.close()
}
