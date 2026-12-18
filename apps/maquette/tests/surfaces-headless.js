// Graphes fictifs locaux : tremie-courte, plateformes, plateformes-revision et sous-sol.
// CHROME_PATH=… node apps/maquette/tests/surfaces-headless.js http://127.0.0.1:PORT DOSSIER
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const origine = new URL(process.argv[2])
assert.equal(origine.hostname, '127.0.0.1')
const dossier = process.argv[3]
const erreurs = []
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
    const bouton = (name) => page.getByRole('button', { name, exact: true })
    const pret = async () => {
      await page
        .locator('.ecran[aria-busy=false] canvas, .erreur')
        .first()
        .waitFor({ timeout: 45000 })
      assert.equal(
        await page.locator('.erreur, [role=alert]').count(),
        0,
        await page.locator('body').textContent(),
      )
      await page.evaluate(
        () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok()))),
      )
    }
    const cliquer = async (el) => {
      if (tactile) await el.tap()
      else await el.click()
      await pret()
    }
    for (const [nom, mode, valeur] of [
      ['tremie-courte', 'local', '52,16'],
      ['tremie-courte-public', 'inverse', '52,16'],
      ['tremie-courte-public', 'absent', '50,96'],
      ['tremie-courte-public', 'croise', '50,96'],
      ['tremie-courte-public', 'faux', '50,96'],
      ['plateformes', 'local', '75,41'],
      ['plateformes-public', 'filtre', '75,41'],
      ['plateformes-revision', 'revision', '75,32'],
      ['plateformes-public', 'altitude', '87,36'],
      ['plateformes-public', 'doublon', '87,36'],
      ['plateformes-public', 'incomplet', '87,36'],
      ['plateformes-public', 'faux', '87,36'],
      ['sous-sol-public', 'garage', '81,16'],
    ]) {
      const id = `${nom}-${mode}-${width}`
      const api = new URL(`/api/maquettes/public/${nom}`, origine).href
      await page.route(api, async (route) => {
        const response = await route.fetch()
        const json = await response.json()
        const { nodes } = json.graph ?? json
        const bat = Object.values(nodes).find((n) => n.type === 'building')
        const { niveaux } = bat.metadata.surfacesStudio
        const n = niveaux.at(-1)
        if (mode === 'absent') delete bat.metadata.surfacesStudio
        if (mode === 'inverse') niveaux.reverse()
        if (mode === 'croise') n.pieces[0].zoneId = niveaux[0].pieces[0].zoneId
        if (mode === 'incomplet') n.pieces[0].plateformes.pop()
        if (mode === 'altitude') n.pieces[0].plateformes[0].zMm += 100
        if (mode === 'doublon') n.pieces[0].plateformes[0].id = 'BIB'
        if (mode === 'faux') {
          n.netteMm2 += 1000000
          n.pieces[0].netteMm2 += 1000000
        }
        await route.fulfill({ response, json })
      })
      await page.goto(new URL(`/maquette/${nom}`, origine).href)
      await pret()
      await page.unroute(api)
      if (tactile) await cliquer(page.locator('.bascule'))
      const niveau =
        mode === 'garage' ? 'Sous-sol' : nom.startsWith('tremie') ? 'Étage' : 'Rez-de-chaussée'
      await cliquer(bouton(niveau))
      await cliquer(bouton('Dessus'))
      if (dossier) await page.screenshot({ path: join(dossier, `${id}.png`) })
      assert.deepEqual(
        await page.locator('.piece:visible span').allTextContents(),
        [`${valeur} m²`],
        id,
      )
      const lignes = await page.locator('.plateformes:visible div').allTextContents()
      if (mode === 'garage') {
        assert.equal(await page.locator('.piece:visible strong').textContent(), 'Garage')
        if (tactile) await cliquer(page.locator('.bascule'))
        assert.equal(await bouton('1,20 m').getAttribute('aria-pressed'), 'true')
        await cliquer(bouton('0,30 m'))
        assert.equal(await page.locator('.piece:visible span').textContent(), '81,16 m²')
        if (tactile) await cliquer(page.locator('.bascule'))
        await cliquer(bouton('Rez-de-chaussée'))
        assert.equal(await page.locator('.piece:visible strong').textContent(), 'Séjour')
        assert.equal(await page.locator('.piece:visible span').textContent(), '81,16 m²')
      }
      if (valeur === '75,41' || valeur === '75,32') {
        assert.equal(lignes.length, 2)
        assert.match(
          lignes[0],
          mode === 'revision' ? /MEZ.*\+2,80 m.*12,30 m²/ : /MEZ.*\+2,70 m.*12,30 m²/,
        )
        assert.match(lignes[1], /BIB.*\+0,72 m.*7,36 m²/)
      } else assert.deepEqual(lignes, [], id)
      const visible = await page.locator('.piece, .plateformes').evaluateAll((els) =>
        els.every((el) => {
          const r = el.getBoundingClientRect()
          return (
            r.left >= 0 &&
            r.right <= innerWidth &&
            r.top >= 0 &&
            r.bottom <= innerHeight &&
            el.scrollHeight <= el.clientHeight &&
            el.scrollWidth <= el.clientWidth &&
            ![...document.querySelectorAll('.panneau, .entete, .plateformes')].some((autre) => {
              const b = autre.getBoundingClientRect()
              return (
                autre !== el &&
                r.left < b.right &&
                r.right > b.left &&
                r.top < b.bottom &&
                r.bottom > b.top
              )
            })
          )
        }),
      )
      assert.ok(visible, id)
      if (mode === 'filtre') {
        if (tactile) await cliquer(page.locator('.bascule'))
        await cliquer(bouton('Pièces et surfaces'))
        assert.equal(await page.locator('.piece, .plateformes').count(), 0)
      }
      console.log(id, valeur, lignes)
    }
    await page.goto(new URL('/maquette/ancien', origine).href)
    await pret()
    if (tactile) await cliquer(page.locator('.bascule'))
    await cliquer(bouton('Vide sanitaire'))
    await cliquer(bouton('Dessus'))
    if (tactile) await cliquer(page.locator('.bascule'))
    assert.equal(await bouton('1,20 m').count(), 0)
    assert.equal(await bouton('Pièces et surfaces').count(), 0)
    assert.equal(await page.locator('.piece, .plateformes').count(), 0)
    await page.close()
  }
  assert.deepEqual(erreurs, [])
} finally {
  await navigateur.close()
}
