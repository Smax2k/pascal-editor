import { describe, expect, test } from 'bun:test'
import { OrthographicCamera, PerspectiveCamera, Vector3 } from 'three'
import { placerEtiquettes } from '../src/etiquettes'
import { poseDe, type Vue, zonesLibres } from '../src/pose'

const vues: Vue[] = ['perspective', 'nord', 'sud', 'est', 'ouest', 'dessus', 'parcelle']

describe('cadrage dans l’espace disponible', () => {
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
    [844, 390],
    [820, 1180],
  ]) {
    test(`les huit coins restent hors des commandes à ${width} × ${height}`, () => {
      const ecran = { width, height }
      const panneau = {
        left: 8,
        right: width >= 800 ? 231 : 180,
        top: 78,
        bottom: Math.min(height - 90, 396),
      }
      const zones = zonesLibres(ecran, 65, height - 79, panneau)
      for (const vue of vues) {
        const maison = { min: [-0.3, -0.5], max: [11.9, 9.1], bas: -1.22, haut: 9.7 } as const
        const min: [number, number] = vue === 'parcelle' ? [-13, -9] : [...maison.min]
        const max: [number, number] = vue === 'parcelle' ? [23, 18] : [...maison.max]
        const pose = poseDe(vue, { ...maison, min, max }, 50, ecran, zones)
        const camera =
          vue === 'perspective'
            ? new PerspectiveCamera(50, width / height, 0.1, 2000)
            : new OrthographicCamera(-width / 2, width / 2, height / 2, -height / 2, 0.1, 2000)
        if (vue !== 'perspective') camera.zoom = height / (2 * pose.demiHauteur)
        camera.position.copy(pose.position)
        camera.lookAt(pose.cible)
        camera.setViewOffset(width, height, pose.x, pose.y, width, height)
        camera.updateMatrixWorld()
        const coins = []
        for (const x of [min[0], max[0]])
          for (const z of [min[1], max[1]]) {
            for (const y of [maison.bas, maison.haut]) {
              const p = new Vector3(x, y, z).project(camera)
              expect(Math.abs(p.z)).toBeLessThan(1)
              coins.push([((1 + p.x) * width) / 2, ((1 - p.y) * height) / 2])
            }
          }
        // La double projection Three peut déplacer un coin au bord de 10⁻¹³ px.
        const epsilon = 1e-8
        const tient = zones.some((zone) =>
          coins.every(
            ([x, y]) =>
              x >= zone.left - epsilon &&
              x <= zone.right + epsilon &&
              y >= zone.top - epsilon &&
              y <= zone.bottom + epsilon,
          ),
        )
        expect(tient).toBe(true)
      }
    })
  }
  test('un champ étroit reçoit un cadrage fini même sous un panneau couvrant tout l’écran', () => {
    const zones = zonesLibres({ width: 280, height: 230 }, 110, 150, {
      left: 4,
      top: 62,
      right: 270,
      bottom: 225,
    })
    expect(zones).toHaveLength(1)
    const pose = poseDe(
      'dessus',
      { min: [0, 0], max: [10, 4], bas: 0, haut: 4 },
      50,
      { width: 280, height: 230 },
      zones,
    )
    expect([pose.x, pose.y, pose.demiHauteur].every(Number.isFinite)).toBe(true)
  })
})

test('les cotes évitent les bords, les repères voisins et les panneaux sans déplacer les points', () => {
  const points = [
    { x: 15, y: 20, w: 70, h: 18 },
    { x: 95, y: 21, w: 61, h: 18 },
    { x: 306, y: 96, w: 74, h: 22 },
    { x: 165, y: 104, w: 60, h: 18 },
  ]
  const original = JSON.stringify(points)
  const obstacles = [{ left: 173, top: 90, right: 244, bottom: 115 }]
  const poses = placerEtiquettes(points, 320, 130, obstacles)
  expect(poses.every(Boolean)).toBe(true)
  expect(JSON.stringify(points)).toBe(original)
  for (const [i, pose] of poses.entries()) {
    const p = points[i]!
    const left = p.x + pose!.x,
      top = p.y + pose!.y
    const right = left + p.w,
      bottom = top + p.h
    expect(left >= 3 && top >= 3 && right <= 317 && bottom <= 127).toBe(true)
    expect(
      obstacles.every(
        (o) => left >= o.right || right <= o.left || top >= o.bottom || bottom <= o.top,
      ),
    ).toBe(true)
    expect(points.every(({ x, y }) => x < left || x > right || y < top || y > bottom)).toBe(true)
    obstacles.push({ left, right, top, bottom })
  }
  expect(placerEtiquettes([points[0]!], 30, 30, [])).toEqual([null])
})
