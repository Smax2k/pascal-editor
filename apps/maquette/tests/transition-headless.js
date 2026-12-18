// Test d'intégration sur le témoin local Érables, servi avec le build à contrôler.
// CHROME_PATH=… node tests/transition-headless.js http://127.0.0.1:PORT/maquette/erables-final
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const url = new URL(process.argv[2])
assert.equal(url.hostname, '127.0.0.1')
url.searchParams.set('perf', '1')
const gpu = process.argv.includes('--gpu')
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  headless: true,
  args: gpu
    ? ['--enable-gpu', '--enable-unsafe-webgpu']
    : ['--disable-webgpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
try {
  const cdp = await browser.newBrowserCDPSession()
  const renderer = (await cdp.send('SystemInfo.getInfo')).gpu.auxAttributes.glRenderer
  console.log(renderer)
  assert.equal(renderer.includes('SwiftShader'), !gpu)
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const erreurs = []
  page.on('pageerror', (e) => erreurs.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') erreurs.push(m.text())
  })
  const bouton = (name) => page.getByRole('button', { name, exact: true })
  const pret = async () => {
    await page.locator('.ecran[aria-busy="false"] canvas').waitFor({ timeout: 45000 })
    assert.equal(await page.locator('.chargement,.erreur,nav[inert]').count(), 0)
  }
  const repos = async () => {
    await page.waitForFunction(() => window.__pascalPerf.frameDemand().resting)
    return page.evaluate(() => window.__pascalPerf.frameDemand().rests)
  }
  const pose = () =>
    page.evaluate(() => {
      const perf = window.__pascalPerf
      return perf.listNodes('wall').map((id) => perf.projectNode(id))
    })
  const choisir = async (nom) => {
    const debut = Date.now()
    await bouton(nom).click()
    await pret()
    console.log(
      nom,
      Date.now() - debut,
      await page.evaluate(() => window.__pascalPerf.frameDemand()),
    )
  }
  await page.goto(url.href)
  await pret()
  assert.equal(
    await page.evaluate(() => !!document.querySelector('canvas').getContext('webgpu')),
    gpu,
  )
  await page.getByRole('button', { name: 'Dock panel to the side' }).click()
  await choisir('Dessus')
  await choisir('Rez-de-chaussée')
  const avant = await repos()
  const plan = await pose()
  await choisir('3/4')
  const arrivee = await pose()
  assert(arrivee.some(Boolean))
  assert.notDeepEqual(arrivee, plan)
  // La caméra doit être au but dès aria-busy=false, avant la mise au repos.
  assert((await repos()) > avant)
  assert.deepEqual(await pose(), arrivee)
  await choisir('Recadrer')
  assert.deepEqual(await pose(), arrivee)
  await choisir('Vue éclatée')
  await choisir('Toute la maison')
  await choisir('Parcelle')
  const masques = await page.evaluateHandle(() => {
    const etats = []
    const ecran = document.querySelector('.ecran')
    new MutationObserver(() => {
      if (ecran.querySelector('.chargement')) etats.push(ecran.ariaBusy)
    }).observe(ecran, { childList: true })
    return etats
  })
  for (const [nom, sol] of [
    ['Naturel', 'TN'],
    ['Fini', 'TF'],
  ]) {
    await repos()
    await choisir(nom)
    const etats = await masques.evaluate((valeurs) => valeurs.splice(0))
    assert(etats.length && etats.every((etat) => etat === 'true'))
    assert.equal(await page.locator('.cartouche-sol').getAttribute('data-sol'), sol)
  }
  await choisir('Dessus')
  await choisir('Rez-de-chaussée')
  for (const nom of ['3/4', 'Nord', 'Dessus', '3/4']) await bouton(nom).click()
  await pret()
  assert.equal(await bouton('3/4').getAttribute('aria-pressed'), 'true')
  assert.deepEqual(await pose(), arrivee)
  console.log('Retours au repos :', await repos())
  assert.deepEqual(erreurs, [])
} catch (error) {
  for (const page of browser.contexts().flatMap((c) => c.pages())) {
    console.error(
      await page.evaluate(() => ({
        busy: document.querySelector('.ecran')?.ariaBusy,
        masque: !!document.querySelector('.chargement'),
        rendu: window.__pascalPerf?.frameDemand(),
      })),
    )
  }
  throw error
} finally {
  await browser.close()
}
