// Deux versions du même témoin synthétique local : /maquette/prive et /maquette/export.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const root = new URL(process.argv[2])
assert.equal(root.hostname, '127.0.0.1')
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
      isMobile: tactile,
      hasTouch: tactile,
      deviceScaleFactor: 1,
    })
    page.on('pageerror', (e) => erreurs.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) {
        erreurs.push(m.text().slice(0, 350))
      }
    })
    page.on('response', (r) => {
      if (r.status() >= 400 && !new URL(r.url()).pathname.startsWith('/material/')) {
        erreurs.push(`${r.status()} ${new URL(r.url()).pathname}`)
      }
    })
    await page.route('**/*', (r) =>
      new URL(r.request().url()).origin === root.origin ? r.continue() : r.abort(),
    )
    const bouton = (name) => page.getByRole('button', { name, exact: true })
    const pret = async () => {
      await page
        .locator('.ecran[aria-busy=false] canvas, .erreur')
        .first()
        .waitFor({ timeout: 50000 })
      assert.equal(
        await page.locator('.erreur, [role=alert]').count(),
        0,
        await page.locator('body').textContent(),
      )
      await page.evaluate(
        () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok()))),
      )
    }
    const photo = async (nom) => {
      await pret()
      if (dossier) await page.screenshot({ path: join(dossier, `${nom}-${width}.png`) })
    }
    const cliquer = async (b) => {
      if (tactile) await b.tap()
      else await b.click()
      await pret()
    }
    const panneau = async (ouvrir) => {
      const b = page.locator('.bascule')
      if ((await b.getAttribute('aria-expanded')) !== `${ouvrir}`) await cliquer(b)
    }
    try {
      const prive = !tactile
      const nom = prive ? 'prive' : 'export'
      const reponse = page.waitForResponse((r) => r.url().endsWith(`/api/maquettes/public/${nom}`))
      await page.goto(new URL(`/maquette/${nom}`, root).href)
      const scene = await (await reponse).text()
      assert.equal(/data:image\/png|"fonds":\[{"png"/.test(scene), prive)
      await photo(nom)
      assert.equal(await bouton('Implantation').getAttribute('aria-pressed'), 'true')
      assert.equal(await page.locator('.boussole').getAttribute('data-nord'), '20')
      if (tactile) {
        await cliquer(bouton('Parcelle'))
        assert.equal(await page.locator('.reperes[data-sol=TF]').count(), 1)
        await cliquer(bouton('Implantation'))
      }
      await panneau(true)
      assert.match(await page.locator('.axes-site').textContent(), /325°/)
      assert.equal(await page.locator('input[type=range]').count(), Number(prive))
      assert.equal(await bouton('Contrôle à plat').count(), Number(prive))
      const points = page.locator('[data-couche=points]')
      assert.equal(await page.locator('.reperes').count(), Number(!tactile))
      await cliquer(points)
      assert.equal(await page.locator('.reperes').count(), Number(tactile))
      await cliquer(points)
      assert.equal(await page.locator('.reperes').count(), Number(!tactile))
      const voisins = page.locator('[data-couche=voisins]')
      await cliquer(voisins)
      assert.equal(await voisins.getAttribute('aria-pressed'), 'false')
      await cliquer(page.locator('[data-couche=vegetation]'))
      await photo('couches')
      await cliquer(bouton('Naturel'))
      assert.equal(await page.locator('.cartouche-sol').getAttribute('data-sol'), 'TN')
      await photo('naturel')
      await panneau(true)
      if (prive) {
        await cliquer(bouton('Contrôle à plat'))
        await photo('plat')
        const calque = await page.locator('canvas').first().screenshot()
        assert.ok(calque.equals(await page.locator('canvas').first().screenshot()), 'Fond instable')
        await page.locator('input[type=range]').press('Home')
        await photo('transparent')
        assert.ok(
          !calque.equals(await page.locator('canvas').first().screenshot()),
          'Opacité sans effet',
        )
        await page.locator('input[type=range]').press('End')
        await cliquer(bouton('Contrôle à plat'))
      }
      await cliquer(bouton('Fini'))
      await panneau(true)
      await cliquer(bouton('Mesurer en plan'))
      const pointer = tactile
        ? page.touchscreen.tap.bind(page.touchscreen)
        : page.mouse.click.bind(page.mouse)
      await pointer(width / 2, height / 2)
      await pointer(width / 2 + 65, height / 2 + 35)
      await page.locator('.mesure-trait').waitFor({ timeout: 5000 })
      assert.match(
        await page.locator('.mesure output').textContent(),
        /Distance horizontale : \d+,\d\d m/,
      )
      await photo('distance')
      await cliquer(bouton('Terminer'))
      await panneau(true)
      await cliquer(bouton('Toute la maison'))
      assert.equal(await bouton('3/4').getAttribute('aria-pressed'), 'true')
      await photo('maison')
      await cliquer(bouton('Nord'))
      await photo('axe')
      await cliquer(bouton('Parcelle'))
      await photo('parcelle')
      if (prive) {
        await cliquer(bouton('3/4'))
        await photo('drape')
      }
      console.log(width, height, 'OK')
    } finally {
      if (erreurs.length) console.log(erreurs.slice(0, 8))
      await page.close()
    }
  }
  assert.deepEqual(erreurs, [])
} finally {
  await navigateur.close()
}
